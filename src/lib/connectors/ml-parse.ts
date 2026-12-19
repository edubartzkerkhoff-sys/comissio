import type { CatalogItem, CategoryRef } from "./types";

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

/** Reais (número da API) -> centavos inteiros, sem acumular erro de ponto flutuante. */
export function toCents(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
  const cents = Math.round(Number(v.toFixed(2)) * 100);
  return cents > 0 ? cents : null;
}

/** Converte um item da API do Mercado Livre. Devolve null se faltar o essencial (id, título ou preço). */
export function parseMlItem(raw: unknown): CatalogItem | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id);
  const title = str(raw.title);
  const price = toCents(raw.price);
  if (!id || !title || price === null) return null;
  const qty = int(raw.available_quantity);
  const status = str(raw.status);
  const seller = isObj(raw.seller) ? str(raw.seller.nickname) : null;
  const thumb = str(raw.secure_thumbnail) ?? str(raw.thumbnail);
  const original = toCents(raw.original_price);
  return {
    externalId: id,
    title,
    priceCents: price,
    listedOriginalPriceCents: original !== null && original > price ? original : null,
    available: (status === null || status === "active") && (qty === null || qty > 0),
    permalink: str(raw.permalink),
    imageUrl: thumb ? thumb.replace(/^http:\/\//, "https://") : null,
    sellerName: seller,
    soldCount: int(raw.sold_quantity),
    ratingAverage: null, // a API de itens não traz nota; só viria de outra chamada (não usada ainda)
    ratingCount: null,
    categoryRef: str(raw.category_id),
  };
}

/** Resposta de /items?ids=...: lista de { code, body }. */
export function parseItemsMultiget(raw: unknown): { items: CatalogItem[]; failedIds: string[] } {
  const items: CatalogItem[] = [];
  const failedIds: string[] = [];
  if (!Array.isArray(raw)) return { items, failedIds };
  for (const entry of raw) {
    if (!isObj(entry)) continue;
    const body = entry.body;
    const parsed = entry.code === 200 ? parseMlItem(body) : null;
    if (parsed) items.push(parsed);
    else failedIds.push(isObj(body) ? (str(body.id) ?? "?") : "?");
  }
  return { items, failedIds };
}

export function parseSearchResults(raw: unknown): CatalogItem[] {
  if (!isObj(raw) || !Array.isArray(raw.results)) return [];
  return raw.results.map(parseMlItem).filter((x): x is CatalogItem => x !== null);
}

/** Resposta de /highlights/MLB/category/{id}: ids de itens em destaque, na ordem de posição. */
export function parseHighlights(raw: unknown): string[] {
  if (!isObj(raw) || !Array.isArray(raw.content)) return [];
  return raw.content
    .filter((c): c is Json => isObj(c) && c.type === "ITEM" && typeof c.id === "string")
    .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
    .map((c) => c.id as string);
}

export function parseCategories(raw: unknown): CategoryRef[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObj).map((c) => ({ id: str(c.id) ?? "", name: str(c.name) ?? "" })).filter((c) => c.id && c.name);
}
