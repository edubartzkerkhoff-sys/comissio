import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AutomationDb, ScoringCandidate } from "../../src/lib/automation/types";
import type { HistoryRow } from "../../src/lib/evaluation";

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

/**
 * Implementação real do acesso a dados do worker, com a CHAVE DE SERVIÇO (só no servidor).
 * Sistema de um único administrador: `logRun` grava no primeiro usuário encontrado.
 * NÃO VALIDADA contra um Supabase real (meu ambiente não alcança o banco): conferir no primeiro disparo manual.
 */
export function createSupabaseDb(url: string, serviceKey: string): AutomationDb {
  const sb: SupabaseClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  return {
    async listMonitored() {
      const rows = must(await sb.from("products").select("id,user_id,external_id").like("external_id", "MLB%").limit(5000)) as Array<{ id: string; user_id: string; external_id: string }>;
      return rows.filter((r) => /^MLB\d+$/.test(r.external_id)).map((r) => ({ userId: r.user_id, productId: r.id, externalId: r.external_id }));
    },

    async recordObservation({ userId, productId, item }) {
      const res = await sb.rpc("service_record_observation", {
        p_user_id: userId,
        p_product_id: productId,
        p_price_cents: item.priceCents,
        p_available: item.available,
        p_listed_original_price_cents: item.listedOriginalPriceCents,
        p_rating_average: item.ratingAverage,
        p_rating_count: item.ratingCount,
        p_sold_count: item.soldCount,
      });
      return must(res) as boolean;
    },

    async listCategories() {
      const rows = must(await sb.from("product_categories").select("id,user_id,name,priority,external_ref").eq("active", true)) as Array<{
        id: string; user_id: string; name: string; priority: number | string; external_ref: string | null;
      }>;
      return rows.map((r) => ({ userId: r.user_id, id: r.id, name: r.name, priority: Number(r.priority), externalRef: r.external_ref }));
    },

    async setCategoryRef(categoryId, ref) {
      must(await sb.from("product_categories").update({ external_ref: ref }).eq("id", categoryId));
    },

    async upsertCandidate({ userId, categoryId, item }) {
      const res = await sb.rpc("service_upsert_candidate", {
        p_user_id: userId,
        p_external_id: item.externalId,
        p_title: item.title,
        p_price_cents: item.priceCents,
        p_available: item.available,
        p_permalink: item.permalink,
        p_image_url: item.imageUrl,
        p_seller_name: item.sellerName,
        p_category_id: categoryId,
        p_listed_original_price_cents: item.listedOriginalPriceCents,
        p_rating_average: item.ratingAverage,
        p_rating_count: item.ratingCount,
        p_sold_count: item.soldCount,
      });
      return must(res) as string;
    },

    async listScoringCandidates() {
      const products = must(
        await sb
          .from("products")
          .select("id,user_id,title,image_url,category_id,current_price_cents,available,rating_average,rating_count,sold_count")
          .not("current_price_cents", "is", null)
          .limit(2000),
      ) as Array<{
        id: string; user_id: string; title: string; image_url: string | null; category_id: string | null; current_price_cents: number;
        available: boolean; rating_average: number | string | null; rating_count: number | null; sold_count: number | null;
      }>;
      if (products.length === 0) return [];
      const ids = products.map((p) => p.id);

      const history = new Map<string, HistoryRow[]>();
      for (let i = 0; i < ids.length; i += 100) {
        const rows = must(
          await sb.from("price_history").select("product_id,price_cents,listed_original_price_cents,observed_at").in("product_id", ids.slice(i, i + 100)).order("observed_at", { ascending: false }).limit(20000),
        ) as Array<{ product_id: string; price_cents: number; listed_original_price_cents: number | null; observed_at: string }>;
        for (const r of rows) {
          const arr = history.get(r.product_id) ?? [];
          arr.push({ price_cents: r.price_cents, listed_original_price_cents: r.listed_original_price_cents, observed_at: r.observed_at });
          history.set(r.product_id, arr);
        }
      }
      const offers = must(await sb.from("offers").select("product_id,status,price_cents").in("status", ["discovered", "scored", "pending_approval", "approved", "queued"]).limit(5000)) as Array<{
        product_id: string; status: string; price_cents: number;
      }>;
      const cats = must(await sb.from("product_categories").select("id,priority")) as Array<{ id: string; priority: number | string }>;
      const prio = new Map(cats.map((c) => [c.id, Number(c.priority)]));

      const out: ScoringCandidate[] = [];
      for (const p of products) {
        const h = history.get(p.id) ?? [];
        if (h.length < 6) continue; // sem evidência possível: nem carregamos o resto
        const mine = offers.filter((o) => o.product_id === p.id);
        const decided = mine.some((o) => o.status === "approved" || o.status === "queued");
        const open = mine.find((o) => ["discovered", "scored", "pending_approval"].includes(o.status));
        out.push({
          userId: p.user_id,
          productId: p.id,
          product: {
            currentPriceCents: p.current_price_cents,
            available: p.available,
            ratingAverage: p.rating_average === null ? null : Number(p.rating_average),
            ratingCount: p.rating_count,
            soldCount: p.sold_count,
            imageUrl: p.image_url,
            title: p.title,
            hasCategory: p.category_id !== null,
            categoryPriority: p.category_id ? (prio.get(p.category_id) ?? null) : null,
          },
          history: h,
          observations: h.length,
          firstObservedAt: h.length ? (h[h.length - 1] as HistoryRow).observed_at : null,
          openOffer: open ? { priceCents: open.price_cents } : null,
          hasDecidedOffer: decided,
        });
      }
      return out;
    },

    async submitEvaluation({ userId, productId, result }) {
      const res = await sb.rpc("service_submit_offer_evaluation", {
        p_user_id: userId,
        p_product_id: productId,
        p_score: result.score,
        p_band_key: result.bandKey,
        p_components: result.components,
        p_flags: result.flags,
        p_reference_price_cents: result.discount.referencePriceCents,
        p_verified_discount_pct: result.discount.verified ? result.discount.verifiedDiscountPct : null,
        p_commission_rate_pct: null,
        p_config_version: "default",
      });
      must(res);
    },

    async logRun({ userId, action, summary }) {
      let uid = userId;
      if (!uid) {
        const rows = must(await sb.from("products").select("user_id").limit(1)) as Array<{ user_id: string }>;
        uid = rows[0]?.user_id ?? null;
      }
      if (!uid) return;
      must(await sb.from("audit_logs").insert({ user_id: uid, actor: "worker", action, entity: "worker", after: summary }));
    },
  };
}
