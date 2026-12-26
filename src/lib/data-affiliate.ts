import { registerObservation } from "./data";
import type { ParsedProductRow } from "./import-products";
import type { SaleRow } from "./import-sales";
import { marketplaceOfExternalId, type Marketplace } from "./marketplace";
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

export async function getAffiliateAccount(program: Marketplace = "mercadolivre"): Promise<AffiliateAccount | null> {
  const rows = check(
    await getSupabase().from("affiliate_accounts").select("id,affiliate_tag,status").eq("program", program).limit(1),
  ) as AffiliateAccount[];
  return rows[0] ?? null;
}

/** Uma conta de afiliado por marketplace. */
export async function listAffiliateAccounts(): Promise<Record<Marketplace, AffiliateAccount | null>> {
  const rows = check(
    await getSupabase().from("affiliate_accounts").select("id,affiliate_tag,status,program"),
  ) as Array<AffiliateAccount & { program: string }>;
  const by = (p: Marketplace) => rows.find((r) => r.program === p) ?? null;
  return { mercadolivre: by("mercadolivre"), shopee: by("shopee") };
}

/** `affiliate_tag` é só a identificação pública (apelido/ID de afiliado). Nenhuma senha ou token entra aqui. */
export async function saveAffiliateAccount(tag: string, program: Marketplace = "mercadolivre"): Promise<void> {
  const existing = await getAffiliateAccount(program);
  const sb = getSupabase();
  if (existing) {
    const res = await sb.from("affiliate_accounts").update({ affiliate_tag: tag.trim(), status: "active" }).eq("id", existing.id);
    if (res.error) throw res.error;
    return;
  }
  const res = await sb
    .from("affiliate_accounts")
    .insert({ user_id: await currentUserId(), program, affiliate_tag: tag.trim(), status: "active" });
  if (res.error) {
    if (res.error.code === "23514" && program !== "mercadolivre") {
      throw new Error("Falta aplicar a migration 6 (20261220000006_shopee_program.sql) no Supabase para cadastrar a conta da Shopee.");
    }
    throw res.error;
  }
}

// ------------------------------ Links de afiliado --------------------------

export interface LinkQueueItem {
  offerId: string;
  productId: string;
  title: string;
  permalink: string | null;
  /** Loja do produto (pelo código); null quando o produto foi digitado sem código. */
  marketplace: Marketplace | null;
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
  const products = check(await sb.from("products").select("id,title,permalink,external_id").in("id", ids)) as Array<{
    id: string;
    title: string;
    permalink: string | null;
    external_id: string;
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
    marketplace: marketplaceOfExternalId(pById.get(o.product_id)?.external_id ?? ""),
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

// ------------------------------- Publicações -------------------------------

export interface PublishableOffer {
  offerId: string;
  productId: string;
  title: string;
  priceCents: number;
  productPriceCents: number | null;
  verifiedDiscountPct: number | null;
  referencePriceCents: number | null;
  /** Preço “de” da última observação, só se ela for do preço atual (informado pelo anúncio, não comprovado). */
  listedPriceCents: number | null;
  linkId: string;
  affiliateUrl: string;
}

/** Ofertas aprovadas que já têm link ativo (prontas para divulgar). */
export async function listPublishable(): Promise<PublishableOffer[]> {
  const sb = getSupabase();
  const offers = check(
    await sb
      .from("offers")
      .select("id,product_id,price_cents,reference_price_cents,verified_discount_pct")
      .in("status", ["approved", "queued"])
      .order("latest_score", { ascending: false, nullsFirst: false })
      .limit(200),
  ) as Array<{ id: string; product_id: string; price_cents: number; reference_price_cents: number | null; verified_discount_pct: number | null }>;
  if (offers.length === 0) return [];
  const ids = [...new Set(offers.map((o) => o.product_id))];
  const products = check(await sb.from("products").select("id,title,current_price_cents").in("id", ids)) as Array<{
    id: string;
    title: string;
    current_price_cents: number | null;
  }>;
  const links = check(
    await sb
      .from("affiliate_links")
      .select("id,product_id,affiliate_url")
      .in("product_id", ids)
      .eq("status", "active")
      .order("created_at", { ascending: false }),
  ) as Array<{ id: string; product_id: string; affiliate_url: string }>;
  const hist = check(
    await sb
      .from("price_history")
      .select("product_id,price_cents,listed_original_price_cents,observed_at")
      .in("product_id", ids)
      .order("observed_at", { ascending: false })
      .limit(3000),
  ) as Array<{ product_id: string; price_cents: number; listed_original_price_cents: number | null }>;
  const latestObs = new Map<string, { price_cents: number; listed_original_price_cents: number | null }>();
  for (const h of hist) if (!latestObs.has(h.product_id)) latestObs.set(h.product_id, h);
  const pById = new Map(products.map((p) => [p.id, p]));
  const lBy = new Map<string, { id: string; affiliate_url: string }>();
  for (const l of links) if (!lBy.has(l.product_id)) lBy.set(l.product_id, l);
  const out: PublishableOffer[] = [];
  for (const o of offers) {
    const l = lBy.get(o.product_id);
    const p = pById.get(o.product_id);
    if (!l || !p) continue;
    out.push({
      offerId: o.id,
      productId: o.product_id,
      title: p.title,
      priceCents: o.price_cents,
      productPriceCents: p.current_price_cents,
      verifiedDiscountPct: o.verified_discount_pct === null ? null : Number(o.verified_discount_pct),
      referencePriceCents: o.reference_price_cents,
      listedPriceCents: (() => {
        const lo = latestObs.get(o.product_id);
        return lo && lo.price_cents === p.current_price_cents ? lo.listed_original_price_cents : null;
      })(),
      linkId: l.id,
      affiliateUrl: l.affiliate_url,
    });
  }
  return out;
}

export interface PublicationItem {
  id: string;
  title: string;
  channelName: string;
  status: string;
  published_at: string | null;
  created_at: string;
}

export async function listPublications(): Promise<PublicationItem[]> {
  const sb = getSupabase();
  const pubs = check(
    await sb
      .from("publications")
      .select("id,offer_id,channel_id,status,published_at,created_at")
      .order("created_at", { ascending: false })
      .limit(100),
  ) as Array<{ id: string; offer_id: string; channel_id: string; status: string; published_at: string | null; created_at: string }>;
  if (pubs.length === 0) return [];
  const channels = check(await sb.from("channels").select("id,name").in("id", [...new Set(pubs.map((p) => p.channel_id))])) as Array<{ id: string; name: string }>;
  const offers = check(await sb.from("offers").select("id,product_id").in("id", [...new Set(pubs.map((p) => p.offer_id))])) as Array<{ id: string; product_id: string }>;
  const products = check(await sb.from("products").select("id,title").in("id", [...new Set(offers.map((o) => o.product_id))])) as Array<{ id: string; title: string }>;
  const chName = new Map(channels.map((c) => [c.id, c.name]));
  const prodOfOffer = new Map(offers.map((o) => [o.id, o.product_id]));
  const title = new Map(products.map((p) => [p.id, p.title]));
  return pubs.map((p) => ({
    id: p.id,
    title: title.get(prodOfOffer.get(p.offer_id) ?? "") ?? "Produto",
    channelName: chName.get(p.channel_id) ?? "Canal",
    status: p.status,
    published_at: p.published_at,
    created_at: p.created_at,
  }));
}

/**
 * Registra uma divulgação FEITA MANUALMENTE pelo usuário (fluxo assistido). O banco recusa canal
 * não público/sem mídia aprovada e a mesma oferta duas vezes no mesmo canal.
 */
export async function recordManualPublication(args: { offerId: string; channelId: string; linkId: string; content: string }): Promise<void> {
  const res = await getSupabase().from("publications").insert({
    user_id: await currentUserId(),
    offer_id: args.offerId,
    channel_id: args.channelId,
    affiliate_link_id: args.linkId,
    content: args.content,
    status: "published",
    published_at: new Date().toISOString(),
  });
  if (res.error) throw res.error;
}

/**
 * Publica no Telegram pela função segura do Supabase (`telegram-publish`). O token do bot fica só lá.
 * A função confere de novo: canal público e aprovado, oferta aprovada, link e aviso no texto, limites diários.
 */
export async function publishToTelegram(args: { offerId: string; channelId: string; content: string }): Promise<{ messageId: string }> {
  const { data, error } = await getSupabase().functions.invoke("telegram-publish", { body: args });
  if (error) {
    // respostas de erro da função trazem { error: "..." } no corpo
    const ctx = (error as { context?: Response }).context;
    let message = "";
    try {
      if (ctx && typeof ctx.json === "function") message = ((await ctx.json()) as { error?: string }).error ?? "";
    } catch {
      /* corpo ilegível */
    }
    if (/not found|404|failed to send a request/i.test(error.message ?? "") && !message) {
      throw new Error("A função telegram-publish ainda não foi publicada no Supabase (veja docs/TELEGRAM.md).");
    }
    throw new Error(message || "Não foi possível publicar no Telegram.");
  }
  return { messageId: String((data as { messageId?: string })?.messageId ?? "") };
}

// ------------------------------ Cliques e relatórios -----------------------

/** Cliques do dia informados pelo usuário (vêm do painel do afiliado). Um registro por link e dia: reenviar atualiza. */
export async function saveDailyClicks(args: { linkId: string; productId: string; date: string; count: number }): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) throw new Error("Data inválida.");
  if (!Number.isInteger(args.count) || args.count < 0) throw new Error("Quantidade de cliques inválida.");
  const sb = getSupabase();
  const existing = check(
    await sb.from("clicks").select("id").eq("affiliate_link_id", args.linkId).eq("stat_date", args.date).eq("source", "manual").limit(1),
  ) as Array<{ id: number }>;
  if (existing[0]) {
    const res = await sb.from("clicks").update({ click_count: args.count }).eq("id", existing[0].id);
    if (res.error) throw res.error;
    return;
  }
  const res = await sb
    .from("clicks")
    .insert({ user_id: await currentUserId(), affiliate_link_id: args.linkId, stat_date: args.date, click_count: args.count, source: "manual" });
  if (res.error) throw res.error;
  void args.productId;
}

export interface ReportData {
  sales: import("./report").ReportSale[];
  clicks: import("./report").ReportClick[];
  productTitles: Map<string, string>;
}

export async function loadReportData(): Promise<ReportData> {
  const sb = getSupabase();
  const sales = check(
    await sb.from("sales").select("id,occurred_at,status,product_id").order("occurred_at", { ascending: false }).limit(5000),
  ) as Array<{ id: string; occurred_at: string; status: string; product_id: string | null }>;
  const comms: Array<{ sale_id: string; amount_cents: number; status: string }> = [];
  for (let i = 0; i < sales.length; i += 100) {
    const chunk = sales.slice(i, i + 100).map((s) => s.id);
    comms.push(...(check(await sb.from("commissions").select("sale_id,amount_cents,status").in("sale_id", chunk)) as typeof comms));
  }
  const cBy = new Map(comms.map((c) => [c.sale_id, c]));
  const links = check(await sb.from("affiliate_links").select("id,product_id").limit(5000)) as Array<{ id: string; product_id: string }>;
  const prodOfLink = new Map(links.map((l) => [l.id, l.product_id]));
  const rawClicks = check(
    await sb.from("clicks").select("affiliate_link_id,product_id,stat_date,click_count").limit(20000),
  ) as Array<{ affiliate_link_id: string | null; product_id: string | null; stat_date: string; click_count: number }>;
  const products = check(await sb.from("products").select("id,title").limit(5000)) as Array<{ id: string; title: string }>;
  return {
    sales: sales.map((s) => ({
      occurred_at: s.occurred_at,
      status: s.status,
      product_id: s.product_id,
      commission_cents: cBy.get(s.id)?.amount_cents ?? 0,
      commission_status: cBy.get(s.id)?.status ?? null,
    })),
    clicks: rawClicks.map((c) => ({
      stat_date: c.stat_date,
      click_count: c.click_count,
      product_id: c.product_id ?? (c.affiliate_link_id ? (prodOfLink.get(c.affiliate_link_id) ?? null) : null),
    })),
    productTitles: new Map(products.map((p) => [p.id, p.title])),
  };
}

// ------------------------- Fila de publicação (horários fixos) -------------------------

export interface QueueSettings {
  channelId: string;
  queueEnabled: boolean;
  postTimes: string[];
  timezone: string;
}

const DEFAULT_TIMES = ["09:00", "12:30", "15:00", "18:30", "21:00"];

/** Configuração da fila de um canal; sem linha no banco = fila desligada com os horários padrão. */
export async function getQueueSettings(channelId: string): Promise<QueueSettings> {
  const rows = check(
    await getSupabase().from("channel_settings").select("channel_id,queue_enabled,post_times,timezone").eq("channel_id", channelId).limit(1),
  ) as Array<{ channel_id: string; queue_enabled: boolean; post_times: string[]; timezone: string }>;
  const r = rows[0];
  return r
    ? { channelId, queueEnabled: r.queue_enabled, postTimes: r.post_times, timezone: r.timezone }
    : { channelId, queueEnabled: false, postTimes: DEFAULT_TIMES, timezone: "America/Sao_Paulo" };
}

export async function saveQueueSettings(args: { channelId: string; queueEnabled: boolean; postTimes: string[] }): Promise<void> {
  const res = await getSupabase()
    .from("channel_settings")
    .upsert(
      { user_id: await currentUserId(), channel_id: args.channelId, queue_enabled: args.queueEnabled, post_times: args.postTimes },
      { onConflict: "channel_id" },
    );
  if (res.error) throw res.error;
}

/** Coloca uma oferta na fila do canal, com o texto já pronto e o preço do momento (o agendador confere de novo antes de postar). */
export async function enqueuePublication(args: { offerId: string; channelId: string; linkId: string; content: string; priceCents: number }): Promise<void> {
  const res = await getSupabase().from("publications").insert({
    user_id: await currentUserId(),
    offer_id: args.offerId,
    channel_id: args.channelId,
    affiliate_link_id: args.linkId,
    content: args.content,
    status: "scheduled",
    scheduled_for: new Date().toISOString(),
    queued_price_cents: args.priceCents,
  });
  if (res.error) {
    if ((res.error as { code?: string }).code === "23505") throw new Error("Esta oferta já está na fila (ou já foi publicada) neste canal.");
    throw res.error;
  }
}

export interface QueueItem {
  id: string;
  title: string;
  channelId: string;
  status: "scheduled" | "publishing" | "failed" | "cancelled";
  lastError: string | null;
  sendAttempts: number;
  createdAt: string;
}

/** Itens da fila (aguardando, enviando) e os que não saíram (falha ou cancelados pelo agendador). Mais antigos primeiro. */
export async function listQueueItems(): Promise<QueueItem[]> {
  const sb = getSupabase();
  const pubs = check(
    await sb
      .from("publications")
      .select("id,offer_id,channel_id,status,last_error,send_attempts,created_at,scheduled_for")
      .in("status", ["scheduled", "publishing", "failed", "cancelled"])
      .order("scheduled_for", { ascending: true, nullsFirst: false })
      .limit(200),
  ) as Array<{ id: string; offer_id: string; channel_id: string; status: QueueItem["status"]; last_error: string | null; send_attempts: number; created_at: string }>;
  if (pubs.length === 0) return [];
  const offers = check(await sb.from("offers").select("id,product_id").in("id", [...new Set(pubs.map((p) => p.offer_id))])) as Array<{ id: string; product_id: string }>;
  const products = check(await sb.from("products").select("id,title").in("id", [...new Set(offers.map((o) => o.product_id))])) as Array<{ id: string; title: string }>;
  const prodOfOffer = new Map(offers.map((o) => [o.id, o.product_id]));
  const title = new Map(products.map((p) => [p.id, p.title]));
  return pubs.map((p) => ({
    id: p.id,
    title: title.get(prodOfOffer.get(p.offer_id) ?? "") ?? "Produto",
    channelId: p.channel_id,
    status: p.status,
    lastError: p.last_error,
    sendAttempts: p.send_attempts,
    createdAt: p.created_at,
  }));
}

/** Tira da fila um item que ainda não saiu. */
export async function cancelQueued(id: string): Promise<void> {
  const res = await getSupabase().from("publications").update({ status: "cancelled", last_error: "Removida da fila por você." }).eq("id", id).eq("status", "scheduled");
  if (res.error) throw res.error;
}

// ------------------------- Descobertas (candidatos de outras fontes, ex.: Pelando) -------------------------

export interface DiscoveryLead {
  id: string;
  title: string;
  mlUrl: string | null;
  listedPriceCents: number | null;
  sourceUrl: string;
  discoveredAt: string;
}

/** Candidatos novos (ainda não revisados), mais recentes primeiro. Nunca inclui o que já foi dispensado ou usado. */
export async function listDiscoveryLeads(): Promise<DiscoveryLead[]> {
  const rows = check(
    await getSupabase()
      .from("discovery_leads")
      .select("id,title,ml_url,listed_price_cents,source_url,discovered_at")
      .eq("status", "new")
      .order("discovered_at", { ascending: false })
      .limit(100),
  ) as Array<{ id: string; title: string; ml_url: string | null; listed_price_cents: number | null; source_url: string; discovered_at: string }>;
  return rows.map((r) => ({ id: r.id, title: r.title, mlUrl: r.ml_url, listedPriceCents: r.listed_price_cents, sourceUrl: r.source_url, discoveredAt: r.discovered_at }));
}

/** Tira da lista: "dispensar" (não interessa) ou "captured" (você já abriu e capturou pelo favorito). */
export async function updateDiscoveryLead(id: string, status: "dismissed" | "captured"): Promise<void> {
  const res = await getSupabase().from("discovery_leads").update({ status }).eq("id", id);
  if (res.error) throw res.error;
}

export interface DiscoverySource {
  id: string;
  label: string;
  listingUrl: string;
  enabled: boolean;
}

/** Categorias cadastradas pelo usuário (cada uma liga/desliga e some separado). */
export async function listDiscoverySources(): Promise<DiscoverySource[]> {
  const rows = check(
    await getSupabase().from("discovery_sources").select("id,label,listing_url,enabled").order("created_at", { ascending: true }),
  ) as Array<{ id: string; label: string; listing_url: string; enabled: boolean }>;
  return rows.map((r) => ({ id: r.id, label: r.label, listingUrl: r.listing_url, enabled: r.enabled }));
}

export async function addDiscoverySource(userId: string, args: { label: string; listingUrl: string }): Promise<void> {
  const res = await getSupabase().from("discovery_sources").insert({ user_id: userId, source: "pelando", label: args.label, listing_url: args.listingUrl, enabled: true });
  if (res.error) throw res.error;
}

export async function toggleDiscoverySource(id: string, enabled: boolean): Promise<void> {
  const res = await getSupabase().from("discovery_sources").update({ enabled }).eq("id", id);
  if (res.error) throw res.error;
}

export async function removeDiscoverySource(id: string): Promise<void> {
  const res = await getSupabase().from("discovery_sources").delete().eq("id", id);
  if (res.error) throw res.error;
}
