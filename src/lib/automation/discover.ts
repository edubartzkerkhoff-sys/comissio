import type { MlClient } from "../connectors/ml-client";
import { MlHttpError } from "../connectors/ml-client";
import type { CatalogItem } from "../connectors/types";
import { normalizeHeader } from "../csv";
import type { AutomationDb } from "./types";

/** Casa categorias do usuário com as do Mercado Livre pelo nome (sem acento/caixa; um contém o outro). */
export function matchCategory(userName: string, ml: Array<{ id: string; name: string }>): string | null {
  const u = normalizeHeader(userName);
  if (!u) return null;
  const exact = ml.find((c) => normalizeHeader(c.name) === u);
  if (exact) return exact.id;
  const partial = ml.find((c) => {
    const n = normalizeHeader(c.name);
    return n.includes(u) || u.includes(n);
  });
  return partial?.id ?? null;
}

export interface DiscoverSummary {
  ok: boolean;
  categoriesMatched: number;
  categoriesUnmatched: string[];
  candidates: number;
  /** Como cada categoria foi descoberta: destaques, busca ou indisponível (endpoint restrito). */
  methods: Record<string, "highlights" | "search" | "unavailable">;
  error: string | null;
}

export async function discoverCandidates(db: AutomationDb, ml: MlClient, opts: { perCategory?: number; maxTotal?: number } = {}): Promise<DiscoverSummary> {
  const perCategory = opts.perCategory ?? 20;
  const maxTotal = opts.maxTotal ?? 100;
  const s: DiscoverSummary = { ok: true, categoriesMatched: 0, categoriesUnmatched: [], candidates: 0, methods: {}, error: null };
  try {
    const cats = (await db.listCategories()).sort((a, b) => b.priority - a.priority);
    let mlCats: Array<{ id: string; name: string }> | null = null;
    for (const cat of cats) {
      if (s.candidates >= maxTotal) break;
      let ref = cat.externalRef;
      if (!ref) {
        mlCats ??= await ml.categories();
        ref = matchCategory(cat.name, mlCats);
        if (!ref) {
          s.categoriesUnmatched.push(cat.name);
          continue;
        }
        await db.setCategoryRef(cat.id, ref);
      }
      s.categoriesMatched += 1;

      let items: CatalogItem[] = [];
      let method: DiscoverSummary["methods"][string] = "unavailable";
      try {
        const ids = (await ml.highlightIds(ref)).slice(0, perCategory);
        if (ids.length) {
          items = (await ml.getItems(ids)).items;
          method = "highlights";
        }
      } catch (e) {
        if (!(e instanceof MlHttpError)) throw e;
      }
      if (items.length === 0) {
        try {
          items = (await ml.search({ categoryId: ref, limit: perCategory })).slice(0, perCategory);
          if (items.length) method = "search";
        } catch (e) {
          if (!(e instanceof MlHttpError)) throw e;
        }
      }
      s.methods[cat.name] = method;
      for (const item of items) {
        if (s.candidates >= maxTotal) break;
        if (!item.available) continue;
        await db.upsertCandidate({ userId: cat.userId, categoryId: cat.id, item });
        s.candidates += 1;
      }
    }
  } catch (e) {
    s.ok = false;
    s.error = e instanceof MlHttpError ? e.message : "falha inesperada na descoberta";
  }
  return s;
}
