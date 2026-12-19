import { parseCategories, parseHighlights, parseItemsMultiget, parseSearchResults } from "./ml-parse";
import type { CatalogItem, CategoryRef } from "./types";

const BASE = "https://api.mercadolibre.com";
const ITEM_ATTRIBUTES = "id,title,price,original_price,available_quantity,sold_quantity,status,permalink,thumbnail,secure_thumbnail,category_id,seller";

/** Erro HTTP sem nunca incluir segredos (só método, caminho sem query e status). */
export class MlHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly path: string,
  ) {
    super(`Mercado Livre respondeu ${status} em ${path}`);
    this.name = "MlHttpError";
  }
  /** 401/403: sem permissão para este recurso (token inválido ou endpoint restrito para o app). */
  get forbidden(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

export interface MlClientOptions {
  appId: string;
  clientSecret: string;
  fetchFn?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
}

export interface MlClient {
  getItems(ids: string[]): Promise<{ items: CatalogItem[]; failedIds: string[] }>;
  search(args: { categoryId: string; limit?: number; offset?: number }): Promise<CatalogItem[]>;
  highlightIds(categoryId: string): Promise<string[]>;
  categories(): Promise<CategoryRef[]>;
}

export function createMlClient(opts: MlClientOptions): MlClient {
  const f = opts.fetchFn ?? fetch;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxRetries = opts.maxRetries ?? 3;
  let token: { value: string; expiresAt: number } | null = null;

  async function getToken(force = false): Promise<string> {
    if (!force && token && token.expiresAt - 60_000 > now()) return token.value;
    const res = await f(`${BASE}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: opts.appId, client_secret: opts.clientSecret }).toString(),
    });
    if (!res.ok) throw new MlHttpError(res.status, "/oauth/token");
    const j = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!j.access_token) throw new MlHttpError(502, "/oauth/token");
    token = { value: j.access_token, expiresAt: now() + (j.expires_in ?? 3600) * 1000 };
    return token.value;
  }

  async function get(path: string): Promise<unknown> {
    const shown = path.split("?")[0] ?? path;
    let refreshed = false;
    for (let attempt = 0; ; attempt++) {
      const res = await f(`${BASE}${path}`, { headers: { authorization: `Bearer ${await getToken()}`, accept: "application/json" } });
      if (res.ok) return res.json();
      if (res.status === 401 && !refreshed) {
        refreshed = true;
        await getToken(true);
        continue;
      }
      const retriable = res.status === 429 || res.status >= 500;
      if (retriable && attempt < maxRetries) {
        const retryAfter = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt);
        continue;
      }
      throw new MlHttpError(res.status, shown);
    }
  }

  return {
    async getItems(ids) {
      const unique = [...new Set(ids)].filter((i) => /^MLB\d+$/.test(i));
      const out = { items: [] as CatalogItem[], failedIds: [] as string[] };
      for (let i = 0; i < unique.length; i += 20) {
        const chunk = unique.slice(i, i + 20);
        const raw = await get(`/items?ids=${chunk.join(",")}&attributes=${ITEM_ATTRIBUTES}`);
        const p = parseItemsMultiget(raw);
        out.items.push(...p.items);
        out.failedIds.push(...p.failedIds);
      }
      return out;
    },
    async search({ categoryId, limit = 50, offset = 0 }) {
      if (!/^MLB\d+$/.test(categoryId)) throw new Error("categoria inválida");
      return parseSearchResults(await get(`/sites/MLB/search?category=${categoryId}&limit=${Math.min(50, limit)}&offset=${offset}`));
    },
    async highlightIds(categoryId) {
      if (!/^MLB\d+$/.test(categoryId)) throw new Error("categoria inválida");
      return parseHighlights(await get(`/highlights/MLB/category/${categoryId}`));
    },
    async categories() {
      return parseCategories(await get("/sites/MLB/categories"));
    },
  };
}
