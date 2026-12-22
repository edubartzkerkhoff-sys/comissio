/**
 * Agendador de publicações do Telegram. Lógica pura (sem Deno/Supabase) para poder ser testada.
 * O token do bot NUNCA passa por aqui: quem envia é a função injetada `send` (index.ts).
 *
 * A cada chamada (o cron chama de 5 em 5 minutos), para cada canal com a fila ligada:
 *   1. vê se há um horário fixo vencido (dentro da tolerância) ainda não atendido;
 *   2. respeita limite diário e intervalo mínimo;
 *   3. pega o PRÓXIMO item da fila, confere de novo tudo (oferta, link, aviso, PREÇO) e posta UM item;
 *   4. item que ficou velho (preço mudou, oferta saiu da aprovação) é cancelado com o motivo, e o próximo é tentado.
 */
import { DEFAULT_GRACE_MINUTES, dueSlot } from "./schedule.ts";

export const MAX_TELEGRAM_TEXT = 4096;
export const MAX_SEND_ATTEMPTS = 3;
const MAX_CANDIDATES_PER_RUN = 5;

/** https://t.me/NomeDoCanal -> "@NomeDoCanal" (igual a telegram-publish; o teste confere que as duas coincidem). */
export function telegramChatFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /^https:\/\/(?:t\.me|telegram\.me)\/([A-Za-z][A-Za-z0-9_]{3,31})\/?$/.exec(url.trim());
  return m ? `@${m[1]}` : null;
}

export interface QueueChannel {
  id: string;
  user_id: string;
  kind: string;
  status: string;
  publish_mode: string;
  is_public: boolean;
  media_approved_at: string | null;
  public_invite_url: string | null;
  post_times: string[];
  timezone: string;
  max_posts_per_day: number;
  min_interval_minutes: number;
}

export interface Claimed {
  id: string;
  offer_id: string;
  content: string;
  queued_price_cents: number | null;
  send_attempts: number;
}

export interface OfferContext {
  status: string;
  product_id: string;
  current_price_cents: number | null;
  /** disponibilidade da observação de preço mais recente (null = sem observação) */
  latest_available: boolean | null;
}

export type FinishPatch =
  | { status: "published"; external_post_id: string }
  | { status: "cancelled"; last_error: string }
  | { status: "failed"; last_error: string; send_attempts: number }
  | { status: "scheduled"; last_error: string; send_attempts: number };

export interface SchedDb {
  failStuck(): Promise<number>;
  listQueueChannels(): Promise<QueueChannel[]>;
  /** published_at (ISO) das publicações publicadas no canal desde `sinceIso` */
  recentPublishedAt(channelId: string, sinceIso: string): Promise<string[]>;
  /** Pega e trava o próximo item; null se a fila está vazia ou o horário já foi atendido. */
  claimNext(channelId: string, slotStartIso: string): Promise<Claimed | null>;
  getOfferContext(offerId: string): Promise<OfferContext | null>;
  getActiveLink(productId: string): Promise<{ id: string; affiliate_url: string } | null>;
  finish(id: string, patch: FinishPatch): Promise<void>;
}

export type Send = (chat: string, text: string) => Promise<{ ok: true; messageId: string } | { ok: false; error: string }>;

export interface ChannelReport {
  channelId: string;
  outcome: "posted" | "not_due" | "nothing_to_post" | "limit" | "interval" | "blocked" | "send_failed";
  detail?: string;
  /** itens cancelados nesta rodada (com o motivo) */
  cancelled?: Array<{ publicationId: string; reason: string }>;
}

export interface RunReport {
  stuckFailed: number;
  channels: ChannelReport[];
}

const brl = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;

export function channelBlockReason(
  c: Pick<QueueChannel, "kind" | "status" | "publish_mode" | "media_approved_at" | "is_public" | "public_invite_url">,
): string | null {
  if (c.kind !== "telegram") return "o canal não é do Telegram";
  if (c.publish_mode !== "auto") return "o canal está no modo assistido";
  if (c.status !== "active") return "o canal está pausado";
  if (!c.media_approved_at) return "canal sem mídia aprovada";
  if (!c.is_public) return "o canal não é público";
  if (!telegramChatFromUrl(c.public_invite_url)) return "falta o link público https://t.me/NomeDoCanal em Canais";
  return null;
}

/** Por que um item da fila não pode mais sair? null = pode sair. */
export function staleReason(item: Claimed, ctx: OfferContext | null, link: { affiliate_url: string } | null): string | null {
  if (!ctx) return "A oferta não existe mais.";
  if (!["approved", "queued"].includes(ctx.status)) return "A oferta não está mais aprovada.";
  if (!link) return "A oferta não tem mais link de afiliado ativo.";
  if (!item.content.includes(link.affiliate_url)) return "O link de afiliado mudou depois que o texto foi salvo.";
  if (!/publicidade/i.test(item.content)) return "Falta o aviso de publicidade no texto.";
  if (item.content.length > MAX_TELEGRAM_TEXT) return `O texto passa de ${MAX_TELEGRAM_TEXT} caracteres.`;
  if (ctx.latest_available === false) return "O produto ficou indisponível na última conferência de preço.";
  if (item.queued_price_cents === null || ctx.current_price_cents === null) return "Sem preço para conferir: enfileire de novo.";
  if (item.queued_price_cents !== ctx.current_price_cents) {
    return `O preço mudou de ${brl(item.queued_price_cents)} para ${brl(ctx.current_price_cents)} desde que entrou na fila. Revise e enfileire de novo.`;
  }
  return null;
}

export async function runScheduler(deps: { db: SchedDb; send: Send; now: () => Date; graceMinutes?: number }): Promise<RunReport> {
  const { db, send, now } = deps;
  const grace = deps.graceMinutes ?? DEFAULT_GRACE_MINUTES;
  const stuckFailed = await db.failStuck();
  const channels = await db.listQueueChannels();
  const reports: ChannelReport[] = [];

  for (const ch of channels) {
    const report: ChannelReport = { channelId: ch.id, outcome: "nothing_to_post" };
    reports.push(report);

    const blocked = channelBlockReason(ch);
    if (blocked) {
      report.outcome = "blocked";
      report.detail = blocked;
      continue;
    }
    const t = now();
    const slot = dueSlot(t, ch.timezone, ch.post_times, grace);
    if (!slot) {
      report.outcome = "not_due";
      continue;
    }

    const recent = (await db.recentPublishedAt(ch.id, new Date(t.getTime() - 24 * 3600_000).toISOString()))
      .map((s) => Date.parse(s))
      .filter(Number.isFinite)
      .sort((a, b) => b - a);
    if (recent.length >= ch.max_posts_per_day) {
      report.outcome = "limit";
      report.detail = `limite de ${ch.max_posts_per_day} publicações em 24 horas`;
      continue;
    }
    const last = recent[0];
    if (last !== undefined && last + ch.min_interval_minutes * 60_000 > t.getTime()) {
      report.outcome = "interval";
      report.detail = `intervalo mínimo de ${ch.min_interval_minutes} min`;
      continue;
    }

    const chat = telegramChatFromUrl(ch.public_invite_url)!;
    for (let i = 0; i < MAX_CANDIDATES_PER_RUN; i++) {
      const item = await db.claimNext(ch.id, slot.toISOString());
      if (!item) break; // fila vazia ou horário já atendido

      const ctx = await db.getOfferContext(item.offer_id);
      const link = ctx ? await db.getActiveLink(ctx.product_id) : null;
      const stale = staleReason(item, ctx, link);
      if (stale) {
        await db.finish(item.id, { status: "cancelled", last_error: stale });
        (report.cancelled ??= []).push({ publicationId: item.id, reason: stale });
        continue; // tenta o próximo da fila
      }

      const sent = await send(chat, item.content);
      if (sent.ok) {
        await db.finish(item.id, { status: "published", external_post_id: sent.messageId });
        report.outcome = "posted";
        break;
      }
      const attempts = item.send_attempts + 1;
      const error = `O Telegram recusou o envio: ${sent.error}`.slice(0, 300);
      await db.finish(item.id, attempts >= MAX_SEND_ATTEMPTS ? { status: "failed", last_error: error, send_attempts: attempts } : { status: "scheduled", last_error: error, send_attempts: attempts });
      report.outcome = "send_failed";
      report.detail = error;
      break; // não queima a fila se o Telegram está com problema
    }
  }
  return { stuckFailed, channels: reports };
}
