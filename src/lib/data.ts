import type { ChannelKind, PublishMode } from "./channels";
import { DEFAULT_CATEGORIES } from "./default-categories";
import { friendlyError } from "./errors";
import { evaluateProduct, type HistoryRow } from "./evaluation";
import type { ScoreResult } from "./scoring";
import { getSupabase } from "./supabase";

export interface Category {
  id: string;
  slug: string;
  name: string;
  priority: number;
  active: boolean;
}

export interface Channel {
  id: string;
  kind: ChannelKind;
  name: string;
  status: "active" | "paused";
  publish_mode: PublishMode;
  is_public: boolean;
  media_approved_at: string | null;
  public_invite_url: string | null;
}

export interface PendingOffer {
  id: string;
  price_cents: number;
  productPriceCents: number | null;
  verified_discount_pct: number | null;
  latest_score: number | null;
  created_at: string;
  flags: string[];
  bandKey: string | null;
  components: Record<string, { points: number; max: number }>;
  history: Array<{ t: number; p: number }>;
  product: { title: string; image_url: string | null; permalink: string | null; external_id: string } | null;
}

export interface Product {
  id: string;
  external_id: string;
  title: string;
  permalink: string | null;
  image_url: string | null;
  seller_name: string | null;
  category_id: string | null;
  current_price_cents: number | null;
  available: boolean;
  rating_average: number | null;
  rating_count: number | null;
  sold_count: number | null;
  last_seen_at: string;
  observations: number;
  first_observed_at: string | null;
}

export interface OfferRow {
  id: string;
  status: string;
  price_cents: number;
  reference_price_cents: number | null;
  verified_discount_pct: number | null;
  latest_score: number | null;
  updated_at: string;
  flags: string[];
  product: { title: string; image_url: string | null; permalink: string | null; external_id: string } | null;
}

export interface Overview {
  products: number;
  offersAnalyzed: number;
  offersApproved: number;
  publicationsDone: number;
  clicks: number;
  salesConfirmed: number;
  commissionPendingCents: number;
  commissionApprovedCents: number;
  revenuePaidCents: number;
}

// Nunca usar select("*") em `channels`: a coluna encrypted_credentials é bloqueada ao cliente.
const CHANNEL_COLUMNS = "id,kind,name,status,publish_mode,is_public,media_approved_at,public_invite_url";
const CATEGORY_COLUMNS = "id,slug,name,priority,active";

function check<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data as T;
}

// ------------------------------- Categorias -------------------------------

export async function listCategories(): Promise<Category[]> {
  const res = await getSupabase().from("product_categories").select(CATEGORY_COLUMNS).order("name");
  return check(res) as Category[];
}

export async function addCategory(userId: string, name: string, slug: string): Promise<void> {
  const res = await getSupabase().from("product_categories").insert({ user_id: userId, name, slug });
  if (res.error) throw res.error;
}

/** Cria as categorias iniciais que ainda não existem (não altera as já criadas). */
export async function addDefaultCategories(userId: string): Promise<void> {
  const rows = DEFAULT_CATEGORIES.map((c) => ({ user_id: userId, name: c.name, slug: c.slug }));
  const res = await getSupabase()
    .from("product_categories")
    .upsert(rows, { onConflict: "user_id,slug", ignoreDuplicates: true });
  if (res.error) throw res.error;
}

export async function updateCategory(id: string, patch: Partial<Pick<Category, "priority" | "active" | "name">>): Promise<void> {
  const res = await getSupabase().from("product_categories").update(patch).eq("id", id);
  if (res.error) throw res.error;
}

export async function deleteCategory(id: string): Promise<void> {
  const res = await getSupabase().from("product_categories").delete().eq("id", id);
  if (res.error) throw res.error;
}

// --------------------------------- Canais ---------------------------------

export async function listChannels(): Promise<Channel[]> {
  const res = await getSupabase().from("channels").select(CHANNEL_COLUMNS).order("created_at");
  return check(res) as Channel[];
}

export interface NewChannel {
  kind: ChannelKind;
  name: string;
  publish_mode: PublishMode;
  is_public: boolean;
  media_approved: boolean;
  public_invite_url: string | null;
}

export async function addChannel(userId: string, c: NewChannel): Promise<void> {
  const res = await getSupabase()
    .from("channels")
    .insert({
      user_id: userId,
      kind: c.kind,
      name: c.name,
      status: "paused", // nasce pausado: o usuário ativa depois de conferir
      publish_mode: c.publish_mode,
      is_public: c.is_public,
      media_approved_at: c.media_approved ? new Date().toISOString() : null,
      public_invite_url: c.public_invite_url,
    });
  if (res.error) throw res.error;
}

export async function updateChannel(
  id: string,
  patch: Partial<{ status: "active" | "paused"; is_public: boolean; media_approved_at: string | null }>,
): Promise<void> {
  const res = await getSupabase().from("channels").update(patch).eq("id", id);
  if (res.error) throw res.error;
}

export async function deleteChannel(id: string): Promise<void> {
  const res = await getSupabase().from("channels").delete().eq("id", id);
  if (res.error) throw res.error;
}

// ------------------------- Central de aprovação ---------------------------

const OFFER_COLUMNS = "id,product_id,status,price_cents,reference_price_cents,verified_discount_pct,latest_score,created_at,updated_at";

async function hydrateOffers(
  offers: Array<{
    id: string;
    product_id: string;
    status: string;
    price_cents: number;
    reference_price_cents: number | null;
    verified_discount_pct: number | null;
    latest_score: number | null;
    created_at: string;
    updated_at: string;
  }>,
): Promise<OfferRow[]> {
  if (offers.length === 0) return [];
  const sb = getSupabase();
  const productIds = [...new Set(offers.map((o) => o.product_id))];
  const products = check(await sb.from("products").select("id,title,image_url,permalink,external_id").in("id", productIds)) as Array<{
    id: string;
    title: string;
    image_url: string | null;
    permalink: string | null;
    external_id: string;
  }>;
  const byId = new Map(products.map((p) => [p.id, p]));
  const scores = check(
    await sb
      .from("offer_scores")
      .select("offer_id,flags,scored_at")
      .in("offer_id", offers.map((o) => o.id))
      .order("scored_at", { ascending: false }),
  ) as Array<{ offer_id: string; flags: string[] }>;
  const flagsByOffer = new Map<string, string[]>();
  for (const sc of scores) if (!flagsByOffer.has(sc.offer_id)) flagsByOffer.set(sc.offer_id, sc.flags ?? []); // mais recente primeiro

  return offers.map((o) => {
    const p = byId.get(o.product_id);
    return {
      id: o.id,
      status: o.status,
      price_cents: o.price_cents,
      reference_price_cents: o.reference_price_cents,
      verified_discount_pct: o.verified_discount_pct,
      latest_score: o.latest_score,
      updated_at: o.updated_at,
      flags: flagsByOffer.get(o.id) ?? [],
      product: p ? { title: p.title, image_url: p.image_url, permalink: p.permalink, external_id: p.external_id } : null,
    };
  });
}

export async function listPendingOffers(): Promise<PendingOffer[]> {
  const sb = getSupabase();
  const offers = check(
    await sb
      .from("offers")
      .select(OFFER_COLUMNS)
      .eq("status", "pending_approval")
      .order("latest_score", { ascending: false, nullsFirst: false })
      .limit(100),
  ) as Parameters<typeof hydrateOffers>[0];
  const rows = await hydrateOffers(offers);
  if (rows.length === 0) return [];

  const productIds = [...new Set(offers.map((o) => o.product_id))];
  const [prices, hist, scores] = await Promise.all([
    sb.from("products").select("id,current_price_cents").in("id", productIds),
    sb.from("price_history").select("product_id,price_cents,observed_at").in("product_id", productIds).order("observed_at", { ascending: true }).limit(5000),
    sb.from("offer_scores").select("offer_id,band_key,components,scored_at").in("offer_id", offers.map((o) => o.id)).order("scored_at", { ascending: false }),
  ]);
  const priceBy = new Map((check(prices) as Array<{ id: string; current_price_cents: number | null }>).map((p) => [p.id, p.current_price_cents]));
  const histBy = new Map<string, Array<{ t: number; p: number }>>();
  for (const h of check(hist) as Array<{ product_id: string; price_cents: number; observed_at: string }>) {
    const arr = histBy.get(h.product_id) ?? [];
    arr.push({ t: Date.parse(h.observed_at), p: h.price_cents });
    histBy.set(h.product_id, arr);
  }
  const scoreBy = new Map<string, { band_key: string; components: PendingOffer["components"] }>();
  for (const sc of check(scores) as Array<{ offer_id: string; band_key: string; components: PendingOffer["components"] }>) {
    if (!scoreBy.has(sc.offer_id)) scoreBy.set(sc.offer_id, sc); // mais recente primeiro
  }
  const meta = new Map(offers.map((o) => [o.id, o]));
  return rows.map((r) => {
    const m = meta.get(r.id);
    return {
      id: r.id,
      price_cents: r.price_cents,
      productPriceCents: m ? (priceBy.get(m.product_id) ?? null) : null,
      verified_discount_pct: r.verified_discount_pct === null ? null : Number(r.verified_discount_pct),
      latest_score: r.latest_score,
      created_at: m?.created_at ?? r.updated_at,
      flags: r.flags,
      bandKey: scoreBy.get(r.id)?.band_key ?? null,
      components: scoreBy.get(r.id)?.components ?? {},
      history: m ? (histBy.get(m.product_id) ?? []) : [],
      product: r.product,
    };
  });
}

/** Ofertas em qualquer etapa (exceto descartadas/expiradas), mais bem pontuadas primeiro. */
export async function listOffers(): Promise<OfferRow[]> {
  const offers = check(
    await getSupabase()
      .from("offers")
      .select(OFFER_COLUMNS)
      .not("status", "in", "(discarded,expired)")
      .order("latest_score", { ascending: false, nullsFirst: false })
      .limit(200),
  ) as Parameters<typeof hydrateOffers>[0];
  return hydrateOffers(offers);
}

// ------------------------------- Produtos ---------------------------------

const PRODUCT_COLUMNS =
  "id,external_id,title,permalink,image_url,seller_name,category_id,current_price_cents,available,rating_average,rating_count,sold_count,last_seen_at";

export async function listProducts(): Promise<Product[]> {
  const sb = getSupabase();
  const rows = check(
    await sb.from("products").select(PRODUCT_COLUMNS).order("last_seen_at", { ascending: false }).limit(200),
  ) as Array<Omit<Product, "observations" | "first_observed_at">>;
  if (rows.length === 0) return [];
  const hist = check(
    await sb
      .from("price_history")
      .select("product_id,observed_at")
      .in("product_id", rows.map((r) => r.id))
      .order("observed_at", { ascending: true })
      .limit(20000),
  ) as Array<{ product_id: string; observed_at: string }>;
  const agg = new Map<string, { n: number; first: string }>();
  for (const h of hist) {
    const a = agg.get(h.product_id);
    if (a) a.n += 1;
    else agg.set(h.product_id, { n: 1, first: h.observed_at });
  }
  return rows.map((r) => ({
    ...r,
    observations: agg.get(r.id)?.n ?? 0,
    first_observed_at: agg.get(r.id)?.first ?? null,
  }));
}

export interface ObservationInput {
  externalId: string;
  title: string;
  priceCents: number;
  available: boolean;
  permalink?: string | null;
  imageUrl?: string | null;
  sellerName?: string | null;
  categoryId?: string | null;
  listedOriginalPriceCents?: number | null;
  ratingAverage?: number | null;
  ratingCount?: number | null;
  soldCount?: number | null;
}

/** Registra produto + UMA observação de preço feita agora (a data é sempre a do servidor). */
export async function registerObservation(i: ObservationInput): Promise<string> {
  const res = await getSupabase().rpc("register_price_observation", {
    p_external_id: i.externalId,
    p_title: i.title,
    p_price_cents: i.priceCents,
    p_available: i.available,
    p_permalink: i.permalink ?? null,
    p_image_url: i.imageUrl ?? null,
    p_seller_name: i.sellerName ?? null,
    p_category_id: i.categoryId ?? null,
    p_listed_original_price_cents: i.listedOriginalPriceCents ?? null,
    p_rating_average: i.ratingAverage ?? null,
    p_rating_count: i.ratingCount ?? null,
    p_sold_count: i.soldCount ?? null,
  });
  if (res.error) throw res.error;
  return res.data as string;
}

export async function deleteProduct(id: string): Promise<void> {
  const res = await getSupabase().from("products").delete().eq("id", id);
  if (res.error) throw res.error;
}

/** Marca de uma oferta enviada à aprovação por decisão do usuário, mesmo abaixo da pontuação mínima. */
export const MANUAL_CURATION_FLAG = "manual_curation";

/**
 * Avalia o produto e cria/atualiza a oferta. Com `manualCuration` o usuário assume a decisão: a oferta vai à
 * aprovação mesmo abaixo da nota mínima (produto disponível). A nota e os sinais reais continuam gravados e o
 * desconto continua só "comprovado" quando o histórico provar.
 */
export async function evaluateAndSubmit(
  productId: string,
  opts: { manualCuration?: boolean } = {},
): Promise<{ result: ScoreResult; offerId: string }> {
  const sb = getSupabase();
  const product = check(await sb.from("products").select(PRODUCT_COLUMNS).eq("id", productId).single()) as Omit<
    Product,
    "observations" | "first_observed_at"
  >;
  if (product.current_price_cents === null) throw new Error("Produto sem preço atual.");
  const rows = check(
    await sb
      .from("price_history")
      .select("price_cents,listed_original_price_cents,observed_at")
      .eq("product_id", productId)
      .order("observed_at", { ascending: false })
      .limit(1000),
  ) as HistoryRow[];
  let priority: number | null = null;
  if (product.category_id) {
    const c = check(await sb.from("product_categories").select("priority").eq("id", product.category_id).single()) as {
      priority: number;
    };
    priority = Number(c.priority);
  }
  const result = evaluateProduct(
    {
      currentPriceCents: product.current_price_cents,
      available: product.available,
      ratingAverage: product.rating_average === null ? null : Number(product.rating_average),
      ratingCount: product.rating_count,
      soldCount: product.sold_count,
      imageUrl: product.image_url,
      title: product.title,
      hasCategory: product.category_id !== null,
      categoryPriority: priority,
    },
    rows,
  );
  const res = await sb.rpc("submit_offer_evaluation", {
    p_product_id: productId,
    p_score: result.score,
    p_band_key: result.bandKey,
    p_components: result.components,
    p_flags: opts.manualCuration ? [...result.flags, MANUAL_CURATION_FLAG] : result.flags,
    p_reference_price_cents: result.discount.referencePriceCents,
    p_verified_discount_pct: result.discount.verified ? result.discount.verifiedDiscountPct : null,
    p_commission_rate_pct: null,
    p_config_version: opts.manualCuration ? "manual_curation" : "default",
    ...(opts.manualCuration ? { p_min_score: 0 } : {}),
  });
  if (res.error) throw res.error;
  return { result, offerId: res.data as string };
}

export async function setOfferStatus(id: string, status: "approved" | "rejected" | "discarded"): Promise<void> {
  await setOffersStatus([id], status);
}

/** Decide várias ofertas de uma vez. Só altera as que ainda estão aguardando aprovação (nunca desfaz decisões antigas). */
export async function setOffersStatus(ids: string[], status: "approved" | "rejected" | "discarded"): Promise<number> {
  if (ids.length === 0) return 0;
  const patch = status === "approved" ? { status, approved_at: new Date().toISOString() } : { status };
  const res = await getSupabase().from("offers").update(patch).in("id", ids).eq("status", "pending_approval").select("id");
  if (res.error) throw res.error;
  return (res.data ?? []).length;
}

// --------------------------- Verificação do banco --------------------------

export interface DbCheck {
  label: string;
  ok: boolean;
  detail: string | null;
}

/** Confirma, com o login do usuário, se as migrations 1 e 2 estão aplicadas neste banco. */
export async function checkDatabase(): Promise<DbCheck[]> {
  const sb = getSupabase();
  const probes: Array<{ label: string; run: () => PromiseLike<{ error: { code?: string; message?: string } | null }> }> = [
    { label: "Migration 1 · categorias", run: () => sb.from("product_categories").select("id").limit(1) },
    { label: "Migration 1 · produtos", run: () => sb.from("products").select("id").limit(1) },
    { label: "Migration 1 · ofertas", run: () => sb.from("offers").select("id").limit(1) },
    { label: "Migration 1 · publicações", run: () => sb.from("publications").select("id").limit(1) },
    { label: "Migration 1 · comissões", run: () => sb.from("commissions").select("id").limit(1) },
    { label: "Migration 2 · canais públicos/aprovados", run: () => sb.from("channels").select("is_public,media_approved_at").limit(1) },
    { label: "Migration 2 · cliques diários", run: () => sb.from("clicks").select("stat_date,click_count").limit(1) },
    { label: "Migration 3 · cadastro manual e avaliação", run: () => sb.rpc("ensure_manual_source") },
    // chamada com lista vazia: não grava nada; só confirma que a função da migration 4 existe
    { label: "Migration 4 · importação de vendas", run: () => sb.rpc("import_sales", { p_rows: [] }) },
    // migration 5: o painel não pode executar as funções do worker; "42501" (sem permissão) prova que elas existem e estão protegidas
    { label: "Migration 5 · funções do worker protegidas", run: () => workerFunctionsProtected(sb) },
  ];
  const out: DbCheck[] = [];
  for (const p of probes) {
    const { error } = await p.run();
    out.push({ label: p.label, ok: !error, detail: error ? friendlyError(error) : null });
  }
  return out;
}

// ------------------------------ Visão geral -------------------------------

async function countRows(table: string, statuses?: string[]): Promise<number> {
  let q = getSupabase().from(table).select("id", { count: "exact", head: true });
  if (statuses) q = q.in("status", statuses);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

export async function getOverview(): Promise<Overview> {
  const sb = getSupabase();
  const [products, offersAnalyzed, offersApproved, publicationsDone, salesConfirmed, clicksRows, commissionRows] =
    await Promise.all([
      countRows("products"),
      countRows("offers"),
      countRows("offers", ["approved", "queued", "published"]),
      countRows("publications", ["published"]),
      countRows("sales", ["confirmed"]),
      sb.from("clicks").select("click_count").limit(50000),
      sb.from("commissions").select("amount_cents,status").limit(50000),
    ]);

  const clicks = (check(clicksRows) as Array<{ click_count: number }>).reduce((s, r) => s + r.click_count, 0);
  const commissions = check(commissionRows) as Array<{ amount_cents: number; status: string }>;
  const sum = (status: string) => commissions.filter((c) => c.status === status).reduce((s, c) => s + c.amount_cents, 0);

  return {
    products,
    offersAnalyzed,
    offersApproved,
    publicationsDone,
    clicks,
    salesConfirmed,
    commissionPendingCents: sum("pending"),
    commissionApprovedCents: sum("approved"),
    revenuePaidCents: sum("paid"),
  };
}

/** Última rodada do worker automático (gravada em audit_logs pelo próprio worker). */
export async function getLastWorkerRun(): Promise<{ created_at: string; after: Record<string, unknown> | null } | null> {
  const rows = check(
    await getSupabase().from("audit_logs").select("created_at,after").eq("action", "worker.cycle").order("created_at", { ascending: false }).limit(1),
  ) as Array<{ created_at: string; after: Record<string, unknown> | null }>;
  return rows[0] ?? null;
}

async function workerFunctionsProtected(sb: ReturnType<typeof getSupabase>): Promise<{ error: { code?: string; message: string } | null }> {
  const res = await sb.rpc("service_record_observation", {
    p_user_id: "00000000-0000-0000-0000-000000000000",
    p_product_id: "00000000-0000-0000-0000-000000000000",
    p_price_cents: 1,
  });
  // existir E recusar o navegador = correto. Se executasse, seria falha de segurança.
  if (res.error && res.error.code === "42501") return { error: null };
  if (!res.error) return { error: { code: "SEC", message: "A função do worker está acessível ao navegador: revise as permissões." } };
  return { error: res.error };
}
