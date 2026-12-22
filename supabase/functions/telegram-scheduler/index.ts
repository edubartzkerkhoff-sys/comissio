// Edge Function do Supabase: posta, nos horários fixos de cada canal, o próximo item da fila de publicação.
// Chamada pelo agendador do Supabase (Cron) de 5 em 5 minutos. Veja docs/FILA.md.
//
// Segredos (Supabase -> Edge Functions -> Secrets; nunca no repositório, nunca no navegador):
//   TELEGRAM_BOT_TOKEN   o mesmo da função telegram-publish
//   SCHEDULER_SECRET     senha longa inventada por você; o Cron manda no cabeçalho x-scheduler-secret
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem no ambiente das funções.
//
// Esta função roda SEM login de usuário (é o relógio que chama), por isso:
//   * deploy com --no-verify-jwt e proteção própria pelo SCHEDULER_SECRET (comparação em tempo constante);
//   * usa a chave service_role, que só existe aqui dentro e nunca vai ao navegador;
//   * só atua em canais com a fila LIGADA, públicos, com mídia aprovada e publicação automática.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { runScheduler, type SchedDb } from "./logic.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const secret = Deno.env.get("SCHEDULER_SECRET");
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || secret.length < 16) return json({ error: "O segredo SCHEDULER_SECRET não está configurado (mínimo 16 caracteres)." }, 500);
  if (!token) return json({ error: "O segredo TELEGRAM_BOT_TOKEN não está configurado." }, 500);
  if (!url || !serviceKey) return json({ error: "Ambiente do Supabase incompleto." }, 500);

  const given = req.headers.get("x-scheduler-secret") ?? "";
  if (!safeEqual(given, secret)) return json({ error: "Não autorizado." }, 401);

  const sb = createClient(url, serviceKey, { auth: { persistSession: false } });

  const db: SchedDb = {
    async failStuck() {
      const { data, error } = await sb.rpc("service_fail_stuck_publications");
      if (error) throw new Error("falha ao limpar itens travados");
      return Number(data ?? 0);
    },
    async listQueueChannels() {
      const { data: settings, error } = await sb
        .from("channel_settings")
        .select("channel_id,user_id,post_times,timezone,max_posts_per_day,min_interval_minutes")
        .eq("queue_enabled", true);
      if (error) throw new Error("falha ao ler os horários dos canais");
      if (!settings || settings.length === 0) return [];
      const { data: chans, error: e2 } = await sb
        .from("channels")
        .select("id,user_id,kind,status,publish_mode,is_public,media_approved_at,public_invite_url")
        .in("id", settings.map((s: { channel_id: string }) => s.channel_id));
      if (e2) throw new Error("falha ao ler os canais");
      const byId = new Map((chans ?? []).map((c: { id: string }) => [c.id, c]));
      return settings.flatMap((s: Record<string, unknown>) => {
        const c = byId.get(s.channel_id as string) as Record<string, unknown> | undefined;
        if (!c || c.user_id !== s.user_id) return [];
        return [{ ...c, post_times: s.post_times, timezone: s.timezone, max_posts_per_day: s.max_posts_per_day, min_interval_minutes: s.min_interval_minutes }];
      }) as never;
    },
    async recentPublishedAt(channelId, sinceIso) {
      const { data } = await sb.from("publications").select("published_at").eq("channel_id", channelId).eq("status", "published").gte("published_at", sinceIso);
      return (data ?? []).map((r: { published_at: string }) => r.published_at);
    },
    async claimNext(channelId, slotStartIso) {
      const { data, error } = await sb.rpc("service_claim_next_publication", { p_channel_id: channelId, p_slot_start: slotStartIso });
      if (error) throw new Error("falha ao pegar o próximo item da fila");
      const row = Array.isArray(data) ? data[0] : data;
      return row ?? null;
    },
    async getOfferContext(offerId) {
      const { data: offer } = await sb.from("offers").select("status,product_id").eq("id", offerId).maybeSingle();
      if (!offer) return null;
      const { data: product } = await sb.from("products").select("current_price_cents").eq("id", offer.product_id).maybeSingle();
      const { data: obs } = await sb.from("price_history").select("available").eq("product_id", offer.product_id).order("observed_at", { ascending: false }).limit(1);
      return {
        status: offer.status,
        product_id: offer.product_id,
        current_price_cents: product?.current_price_cents ?? null,
        latest_available: obs?.[0]?.available ?? null,
      };
    },
    async getActiveLink(productId) {
      const { data } = await sb
        .from("affiliate_links")
        .select("id,affiliate_url")
        .eq("product_id", productId)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1);
      return data?.[0] ?? null;
    },
    async finish(id, patch) {
      const row: Record<string, unknown> = { status: patch.status };
      if (patch.status === "published") {
        row.external_post_id = patch.external_post_id;
        row.published_at = new Date().toISOString();
        row.last_error = null;
      } else {
        row.last_error = patch.last_error;
        if ("send_attempts" in patch) row.send_attempts = patch.send_attempts;
      }
      const { error } = await sb.from("publications").update(row).eq("id", id);
      if (error) throw new Error("falha ao atualizar a publicação");
    },
  };

  // O token só existe aqui dentro. Mensagens de erro nunca incluem a URL da requisição.
  const send = async (chat: string, text: string) => {
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chat, text }),
      });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; description?: string; result?: { message_id?: number } };
      if (!r.ok || !j.ok) return { ok: false as const, error: j.description ?? `HTTP ${r.status}` };
      return { ok: true as const, messageId: String(j.result?.message_id ?? "") };
    } catch {
      return { ok: false as const, error: "falha de rede ao falar com o Telegram" };
    }
  };

  try {
    const report = await runScheduler({ db, send, now: () => new Date() });
    return json(report);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "erro inesperado" }, 500);
  }
});
