import { registerObservation } from "./data";
import type { ParsedProductRow } from "./import-products";
import type { SaleRow } from "./import-sales";
import { getSupabase } from "./supabase";

function check<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data as T;
}

async function currentUserId(): Promise<string> {
  const { data, error } = await getSupabase().auth.getSession();
  if (error) throw error;
  const id = data.session?.user.id;
  if (!id) throw new Error("Sessão expirada. Entre novamente.");
  return id;
}

// ----------------------------- Conta de afiliado ---------------------------

export interface AffiliateAccount {
  id: string;
  affiliate_tag: string;
  status: "active" | "paused" | "revoked";
}

export async function getAffiliateAccount(): Promise<AffiliateAccount | null> {
  const rows = check(
    await getSupabase().from("affiliate_accounts").select("id,affiliate_tag,status").eq("program", "mercadolivre").limit(1),
  ) as AffiliateAccount[];
  return rows[0] ?? null;
}

/** `affiliate_tag` é só a identificação pública (apelido/ID de afiliado). Nenhuma senha ou token entra aqui. */
export async function saveAffiliateAccount(tag: string): Promise<void> {
  const existing = await getAffiliateAccount();
  const sb = getSupabase();
  if (existing) {
    const res = await sb.from("affiliate_accounts").update({ affiliate_tag: tag.trim(), status: "active" }).eq("id", existing.id);
    if (res.error) throw res.error;
    return;
  }
  const res = await sb
    .from("affiliate_accounts")
    .insert({ user_id: await currentUserId(), program: "mercadolivre", affiliate_tag: tag.trim(), status: "active" });
  if (res.error) throw res.error;
}

// ------------------------------ Links de afiliado --------------------------

export interface LinkQueueItem {
  offerId: string;
  productId: string;
  title: string;
  permalink: string | null;
  priceCents: number;
  score: number | null;
  link: { id: string; affiliate_url: string; status: string } | null;
}

/** Ofertas aprovadas (ou na fila) com o link de afiliado já colado, se houver. */
export async function listLinkQueue(): Promise<LinkQueueItem[]> {
  const sb = getSupabase();
  const offers = check(
    await sb
      .from("offers")
      .select("id,product_id,price_cents,latest_score")
      .in("status", ["approved", "queued"])
      .order("latest_score", { ascending: false, nullsFirst: false })
      .limit(200),
  ) as Array<{ id: string; product_id: string; price_cents: number; latest_score: number | null }>;
  if (offers.length === 0) return [];
  const ids = [...new Set(offers.map((o) => o.product_id))];
  const products = check(await sb.from("products").select("id,title,permalink").in("id", ids)) as Array<{
    id: string;
    title: string;
    permalink: string | null;
  }>;
  const links = check(
    await sb
      .from("affiliate_links")
      .select("id,product_id,affiliate_url,status,created_at")
      .in("product_id", ids)
      .neq("status", "invalid")
      .order("created_at", { ascending: false }),
  ) as Array<{ id: string; product_id: string; affiliate_url: string; status: string }>;
  const pById = new Map(products.map((p) => [p.id, p]));
  const lByProduct = new Map<string, { id: string; affiliate_url: string; status: string }>();
  for (const l of links) if (!lByProduct.has(l.product_id)) lByProduct.set(l.product_id, l);
  return offers.map((o) => ({
    offerId: o.id,
    productId: o.product_id,
    title: pById.get(o.product_id)?.title ?? "Produto não encontrado",
    permalink: pById.get(o.product_id)?.permalink ?? null,
    priceCents: o.price_cents,
    score: o.latest_score,
    link: lByProduct.get(o.product_id) ?? null,
  }));
}

export async function addAffiliateLink(args: {
  productId: string;
  accountId: string;
  originalUrl: string | null;
  affiliateUrl: string;
}): Promise<void> {
  const res = await getSupabase().from("affiliate_links").insert({
    user_id: await currentUserId(),
    product_id: args.productId,
    account_id: args.accountId,
    original_url: args.originalUrl ?? args.affiliateUrl,
    affiliate_url: args.affiliateUrl,
    origin: "manual_import",
    status: "active",
  });
  if (res.error) throw res.error;
}

export async function setLinkStatus(id: string, status: "active" | "expired" | "invalid"): Promise<void> {
  const res = await getSupabase().from("affiliate_links").update({ status }).eq("id", id);
  if (res.error) throw res.error;
}

// ---------------------------- Vendas e comissões ---------------------------

export interface SaleListItem {
  id: string;
  external_order_id: string;
  occurred_at: string;
  sale_amount_cents: number;
  status: string;
  commission_cents: number;
  commission_status: string | null;
}

export async function listSales(): Promise<SaleListItem[]> {
  const sb = getSupabase();
  const sales = check(
    await sb
      .from("sales")
      .select("id,external_order_id,occurred_at,sale_amount_cents,status")
      .order("occurred_at", { ascending: false })
      .limit(1000),
  ) as Array<Omit<SaleListItem, "commission_cents" | "commission_status">>;
  if (sales.length === 0) return [];
  const comms: Array<{ sale_id: string; amount_cents: number; status: string }> = [];
  // consulta em blocos para não estourar o tamanho da URL
  for (let i = 0; i < sales.length; i += 100) {
    const chunk = sales.slice(i, i + 100).map((s) => s.id);
    comms.push(...(check(await sb.from("commissions").select("sale_id,amount_cents,status").in("sale_id", chunk)) as typeof comms));
  }
  const bySale = new Map(comms.map((c) => [c.sale_id, c]));
  return sales.map((s) => ({
    ...s,
    commission_cents: bySale.get(s.id)?.amount_cents ?? 0,
    commission_status: bySale.get(s.id)?.status ?? null,
  }));
}

export interface ImportSalesResult {
  inserted: number;
  updated: number;
}

export async function importSales(rows: SaleRow[], filename: string | null, sha256: string | null): Promise<ImportSalesResult> {
  const res = await getSupabase().rpc("import_sales", { p_rows: rows, p_filename: filename, p_file_sha256: sha256 });
  if (res.error) throw res.error;
  return res.data as ImportSalesResult;
}

export interface CommissionSummary {
  pendingCents: number;
  approvedCents: number;
  paidCents: number;
  rejectedOrCancelledCents: number;
  salesConfirmed: number;
  salesPending: number;
}

/** Cada status separado: nunca somamos “em revisão” com “aprovada” ou “paga”. */
export function summarizeSales(sales: SaleListItem[]): CommissionSummary {
  const sum = (st: string) => sales.filter((s) => s.commission_status === st).reduce((a, s) => a + s.commission_cents, 0);
  return {
    pendingCents: sum("pending"),
    approvedCents: sum("approved"),
    paidCents: sum("paid"),
    rejectedOrCancelledCents: sum("rejected") + sum("cancelled"),
    salesConfirmed: sales.filter((s) => s.status === "confirmed").length,
    salesPending: sales.filter((s) => s.status === "pending").length,
  };
}

// ------------------------- Importação de produtos (CSV) --------------------

export interface ProductImportOutcome {
  ok: number;
  failed: Array<{ line: number; message: string }>;
  unknownCategories: string[];
}

export async function importProducts(
  rows: ParsedProductRow[],
  categories: Array<{ id: string; name: string }>,
  onProgress?: (done: number, total: number) => void,
): Promise<ProductImportOutcome> {
  const byName = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c.id]));
  const out: ProductImportOutcome = { ok: 0, failed: [], unknownCategories: [] };
  const unknown = new Set<string>();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] as ParsedProductRow;
    let categoryId: string | null = null;
    if (r.categoryName) {
      categoryId = byName.get(r.categoryName.toLowerCase()) ?? null;
      if (!categoryId) unknown.add(r.categoryName);
    }
    try {
      await registerObservation({
        externalId: r.externalId,
        title: r.title,
        priceCents: r.priceCents,
        available: r.available,
        permalink: r.permalink,
        imageUrl: r.imageUrl,
        categoryId,
        listedOriginalPriceCents: r.listedOriginalPriceCents,
        ratingAverage: r.ratingAverage,
        ratingCount: r.ratingCount,
        soldCount: r.soldCount,
      });
      out.ok += 1;
    } catch (e) {
      out.failed.push({ line: r.line, message: e instanceof Error ? e.message : String((e as { message?: string }).message ?? e) });
    }
    onProgress?.(i + 1, rows.length);
  }
  out.unknownCategories = [...unknown];
  return out;
}
