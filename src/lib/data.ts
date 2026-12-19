import type { ChannelKind, PublishMode } from "./channels";
import { DEFAULT_CATEGORIES } from "./default-categories";
import { friendlyError } from "./errors";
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
  verified_discount_pct: number | null;
  latest_score: number | null;
  created_at: string;
  product: { title: string; image_url: string | null; permalink: string | null } | null;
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

export async function listPendingOffers(): Promise<PendingOffer[]> {
  const sb = getSupabase();
  const offers = check(
    await sb
      .from("offers")
      .select("id,product_id,price_cents,verified_discount_pct,latest_score,created_at")
      .eq("status", "pending_approval")
      .order("latest_score", { ascending: false, nullsFirst: false })
      .limit(100),
  ) as Array<{ id: string; product_id: string; price_cents: number; verified_discount_pct: number | null; latest_score: number | null; created_at: string }>;

  if (offers.length === 0) return [];

  const ids = [...new Set(offers.map((o) => o.product_id))];
  const products = check(await sb.from("products").select("id,title,image_url,permalink").in("id", ids)) as Array<{
    id: string;
    title: string;
    image_url: string | null;
    permalink: string | null;
  }>;
  const byId = new Map(products.map((p) => [p.id, p]));

  return offers.map((o) => {
    const p = byId.get(o.product_id);
    return {
      id: o.id,
      price_cents: o.price_cents,
      verified_discount_pct: o.verified_discount_pct,
      latest_score: o.latest_score,
      created_at: o.created_at,
      product: p ? { title: p.title, image_url: p.image_url, permalink: p.permalink } : null,
    };
  });
}

export async function setOfferStatus(id: string, status: "approved" | "rejected" | "discarded"): Promise<void> {
  const patch = status === "approved" ? { status, approved_at: new Date().toISOString() } : { status };
  const res = await getSupabase().from("offers").update(patch).eq("id", id);
  if (res.error) throw res.error;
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
