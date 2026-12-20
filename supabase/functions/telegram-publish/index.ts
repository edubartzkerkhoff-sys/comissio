// Edge Function do Supabase: publica UMA oferta aprovada em um canal público do Telegram.
// Segredo necessário (nunca no repositório, nunca no navegador): TELEGRAM_BOT_TOKEN.
//   Supabase -> Edge Functions -> Secrets -> Add new secret   (ou: npx supabase secrets set TELEGRAM_BOT_TOKEN=...)
// SUPABASE_URL e SUPABASE_ANON_KEY já existem no ambiente das funções.
// A função usa o login de quem chamou (RLS valendo): só publica ofertas e canais do próprio usuário.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { publishOffer, type Db } from "./logic.ts";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token) return json({ error: "O segredo TELEGRAM_BOT_TOKEN não está configurado nesta função." }, 500);
  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "Sem login." }, 401);

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: u, error: uerr } = await sb.auth.getUser();
  if (uerr || !u.user) return json({ error: "Login inválido." }, 401);

  let input: { offerId?: string; channelId?: string; content?: string };
  try {
    input = await req.json();
  } catch {
    return json({ error: "Corpo inválido." }, 400);
  }

  const db: Db = {
    async getChannel(id) {
      const { data } = await sb
        .from("channels")
        .select("id,kind,status,publish_mode,is_public,media_approved_at,public_invite_url")
        .eq("id", id)
        .maybeSingle();
      return data;
    },
    async getChannelSettings(channelId) {
      const { data } = await sb.from("channel_settings").select("max_posts_per_day,min_interval_minutes").eq("channel_id", channelId).maybeSingle();
      return data;
    },
    async getOffer(id) {
      const { data } = await sb.from("offers").select("id,status,product_id").eq("id", id).maybeSingle();
      return data;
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
    async recentPublishedAt(channelId, sinceIso) {
      const { data } = await sb.from("publications").select("published_at").eq("channel_id", channelId).eq("status", "published").gte("published_at", sinceIso);
      return (data ?? []).map((r: { published_at: string }) => r.published_at);
    },
    async insertPublishing(row) {
      const { data, error } = await sb
        .from("publications")
        .insert({ ...row, user_id: u.user.id, status: "publishing" })
        .select("id")
        .single();
      if (error) throw error;
      return data;
    },
    async finish(id, patch) {
      await sb
        .from("publications")
        .update({
          status: patch.status,
          external_post_id: patch.external_post_id ?? null,
          last_error: patch.last_error ?? null,
          published_at: patch.status === "published" ? new Date().toISOString() : null,
        })
        .eq("id", id);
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

  const result = await publishOffer({ db, send, now: () => new Date() }, {
    offerId: String(input.offerId ?? ""),
    channelId: String(input.channelId ?? ""),
    content: String(input.content ?? ""),
  });
  return result.ok ? json(result) : json({ error: result.error }, result.status);
});
