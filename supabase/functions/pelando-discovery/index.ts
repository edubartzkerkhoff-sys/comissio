// Edge Function do Supabase: lê, algumas vezes por dia, cada página pública de ofertas da Pelando que o
// usuário cadastrou e ligou (pode ser mais de uma categoria), e grava como "candidato para revisão" só as
// que apontam direto para um produto do Mercado Livre. NUNCA publica nada sozinho e NUNCA pula o motor de
// pontuação/aprovação — isso continua exigindo que o usuário abra o produto, capture pelo favorito e
// aprove como sempre.
//
// Por que a Pelando: os Termos de Uso da Pelando não proíbem automação (ao contrário do Promobit, que
// proíbe explicitamente), e o robots.txt deles libera "User-agent: *" para páginas públicas, só bloqueando
// páginas de conta do próprio usuário. Ver CURRENT_STATUS.md para o raciocínio completo.
//
// Respeito ao site: 1 requisição de listagem por fonte habilitada + no máximo
// MAX_DETAIL_FETCHES_PER_RUN páginas de detalhe por fonte por rodada, com pausa entre elas, e um
// User-Agent que se identifica. Chamada pelo Cron do Supabase (sugestão: 3x ao dia). Veja docs/DESCOBERTAS.md.
//
// Segredos (Supabase -> Edge Functions -> Secrets; nunca no repositório, nunca no navegador):
//   DISCOVERY_SECRET   senha longa inventada por você; o Cron manda no cabeçalho x-discovery-secret
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem no ambiente das funções.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { runDiscovery, type DiscoveryDb, type NewLead } from "./logic.ts";

const USER_AGENT = "ComissioBot/1.0 (uso pessoal, baixa frequência, leitura de páginas públicas; contato: https://t.me/radartech_ofertas_1)";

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

  const secret = Deno.env.get("DISCOVERY_SECRET");
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || secret.length < 16) return json({ error: "O segredo DISCOVERY_SECRET não está configurado (mínimo 16 caracteres)." }, 500);
  if (!url || !serviceKey) return json({ error: "Ambiente do Supabase incompleto." }, 500);

  const given = req.headers.get("x-discovery-secret") ?? "";
  if (!safeEqual(given, secret)) return json({ error: "Não autorizado." }, 401);

  const sb = createClient(url, serviceKey, { auth: { persistSession: false } });

  const db: DiscoveryDb = {
    async listEnabledSources() {
      const { data, error } = await sb.from("discovery_sources").select("id,user_id,source,label,listing_url").eq("enabled", true);
      if (error) throw new Error("falha ao ler discovery_sources");
      return (data ?? []).map((r: { id: string; user_id: string; source: string; label: string; listing_url: string }) => ({
        id: r.id,
        userId: r.user_id,
        source: r.source as "pelando",
        label: r.label,
        listingUrl: r.listing_url,
      }));
    },
    async existingSourceRefs(userId, source) {
      const { data, error } = await sb.from("discovery_leads").select("source_ref").eq("user_id", userId).eq("source", source);
      if (error) throw new Error("falha ao ler discovery_leads");
      return new Set((data ?? []).map((r: { source_ref: string }) => r.source_ref));
    },
    async insertLead(lead: NewLead) {
      const { error } = await sb.from("discovery_leads").insert({
        user_id: lead.userId,
        source: lead.source,
        source_ref: lead.sourceRef,
        source_url: lead.sourceUrl,
        title: lead.title,
        ml_url: lead.mlUrl,
        external_id: lead.externalId,
        listed_price_cents: lead.listedPriceCents,
      });
      // 23505 = já existe (corrida com outra rodada, ou duplicado); não é erro de verdade.
      if (error && (error as { code?: string }).code !== "23505") throw new Error(error.message);
    },
  };

  const fetcher = {
    async fetchText(pageUrl: string): Promise<string> {
      const r = await fetch(pageUrl, { headers: { "User-Agent": USER_AGENT, "Accept-Language": "pt-BR,pt;q=0.9" } });
      if (!r.ok) throw new Error(`HTTP ${r.status} ao ler ${new URL(pageUrl).pathname}`);
      return await r.text();
    },
  };

  try {
    const report = await runDiscovery({ db, fetcher });
    return json(report);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "erro inesperado" }, 500);
  }
});
