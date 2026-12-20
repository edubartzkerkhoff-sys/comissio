/**
 * Regras da publicação no Telegram, sem nenhuma dependência de Deno/Supabase para poderem ser testadas.
 * O token do bot NUNCA passa por aqui: quem envia é a função injetada `send` (index.ts), que lê o segredo do ambiente.
 */

export const MAX_TELEGRAM_TEXT = 4096;
export const DEFAULT_MAX_POSTS_PER_DAY = 10;
export const DEFAULT_MIN_INTERVAL_MINUTES = 30;

/** https://t.me/NomeDoCanal -> "@NomeDoCanal". Convites privados (t.me/+abc, joinchat) não servem: o canal precisa ser público. */
export function telegramChatFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /^https:\/\/(?:t\.me|telegram\.me)\/([A-Za-z][A-Za-z0-9_]{3,31})\/?$/.exec(url.trim());
  return m ? `@${m[1]}` : null;
}

export interface ChannelRow {
  id: string;
  kind: string;
  status: string;
  publish_mode: string;
  is_public: boolean;
  media_approved_at: string | null;
  public_invite_url: string | null;
}

export interface ChannelSettingsRow {
  max_posts_per_day: number;
  min_interval_minutes: number;
}

export interface Db {
  getChannel(id: string): Promise<ChannelRow | null>;
  getChannelSettings(channelId: string): Promise<ChannelSettingsRow | null>;
  getOffer(id: string): Promise<{ id: string; status: string; product_id: string } | null>;
  getActiveLink(productId: string): Promise<{ id: string; affiliate_url: string } | null>;
  /** published_at (ISO) das publicações publicadas no canal desde `sinceIso` */
  recentPublishedAt(channelId: string, sinceIso: string): Promise<string[]>;
  /** Cria a publicação como "publishing". Pode lançar { code: "23505" } se a oferta já foi publicada no canal. */
  insertPublishing(row: { offer_id: string; channel_id: string; affiliate_link_id: string; content: string }): Promise<{ id: string }>;
  finish(id: string, patch: { status: "published" | "failed"; external_post_id?: string; last_error?: string }): Promise<void>;
}

export interface PublishInput {
  offerId: string;
  channelId: string;
  content: string;
}

export type PublishResult =
  | { ok: true; publicationId: string; messageId: string }
  | { ok: false; error: string; status: number };

const fail = (error: string, status = 400): PublishResult => ({ ok: false, error, status });

export async function publishOffer(
  deps: { db: Db; send: (chat: string, text: string) => Promise<{ ok: true; messageId: string } | { ok: false; error: string }>; now: () => Date },
  input: PublishInput,
): Promise<PublishResult> {
  const { db, send, now } = deps;
  const text = (input.content ?? "").trim();
  if (!input.offerId || !input.channelId || !text) return fail("Dados incompletos.");
  if (text.length > MAX_TELEGRAM_TEXT) return fail(`O texto passa de ${MAX_TELEGRAM_TEXT} caracteres (limite do Telegram).`);

  const channel = await db.getChannel(input.channelId);
  if (!channel) return fail("Canal não encontrado.", 404);
  if (channel.kind !== "telegram") return fail("Este canal não é do Telegram.");
  if (channel.publish_mode !== "auto") return fail("Este canal está no modo assistido. Mude para publicação automática em Canais.");
  if (channel.status !== "active") return fail("O canal está pausado. Ative-o em Canais.");
  if (!channel.media_approved_at) return fail("Canal sem mídia aprovada no programa de afiliados: publicação bloqueada.");
  if (!channel.is_public) return fail("Canal não é público: não elegível para divulgação.");
  const chat = telegramChatFromUrl(channel.public_invite_url);
  if (!chat) return fail("Informe o link público do canal (https://t.me/NomeDoCanal) em Canais.");

  const offer = await db.getOffer(input.offerId);
  if (!offer) return fail("Oferta não encontrada.", 404);
  if (!["approved", "queued"].includes(offer.status)) return fail("A oferta precisa estar aprovada.");
  const link = await db.getActiveLink(offer.product_id);
  if (!link) return fail("A oferta não tem link de afiliado ativo.");
  if (!text.includes(link.affiliate_url)) return fail("O texto precisa conter o link de afiliado exatamente como foi salvo.");
  if (!/publicidade/i.test(text)) return fail("Falta o aviso de publicidade no texto.");

  const settings = await db.getChannelSettings(channel.id);
  const maxPerDay = settings?.max_posts_per_day ?? DEFAULT_MAX_POSTS_PER_DAY;
  const minInterval = settings?.min_interval_minutes ?? DEFAULT_MIN_INTERVAL_MINUTES;
  const t = now();
  const recent = (await db.recentPublishedAt(channel.id, new Date(t.getTime() - 24 * 3600_000).toISOString()))
    .map((s) => Date.parse(s))
    .filter(Number.isFinite)
    .sort((a, b) => b - a);
  if (recent.length >= maxPerDay) return fail(`Limite de ${maxPerDay} publicações em 24 horas atingido neste canal.`, 429);
  const last = recent[0];
  if (last !== undefined) {
    const wait = Math.ceil((last + minInterval * 60_000 - t.getTime()) / 60_000);
    if (wait > 0) return fail(`Espere ${wait} min: o intervalo mínimo entre publicações é de ${minInterval} min.`, 429);
  }

  let pub: { id: string };
  try {
    pub = await db.insertPublishing({ offer_id: offer.id, channel_id: channel.id, affiliate_link_id: link.id, content: text });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "23505") return fail("Esta oferta já foi publicada neste canal.", 409);
    if (code === "23514") return fail((e as { message?: string }).message ?? "O banco recusou a publicação.");
    return fail("Não consegui registrar a publicação.", 500);
  }

  const sent = await send(chat, text);
  if (!sent.ok) {
    await db.finish(pub.id, { status: "failed", last_error: sent.error.slice(0, 300) });
    return fail(`O Telegram recusou o envio: ${sent.error}`, 502);
  }
  await db.finish(pub.id, { status: "published", external_post_id: sent.messageId });
  return { ok: true, publicationId: pub.id, messageId: sent.messageId };
}
