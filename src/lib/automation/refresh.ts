import type { MlClient } from "../connectors/ml-client";
import { MlHttpError } from "../connectors/ml-client";
import type { AutomationDb } from "./types";

export interface RefreshSummary {
  ok: boolean;
  monitored: number;
  recorded: number;
  unchanged: number;
  notFound: number;
  error: string | null;
}

/** Consulta o preço atual de todos os produtos com código MLB e grava uma observação nova quando cabe. */
export async function refreshPrices(db: AutomationDb, ml: MlClient): Promise<RefreshSummary> {
  const monitored = await db.listMonitored();
  const s: RefreshSummary = { ok: true, monitored: monitored.length, recorded: 0, unchanged: 0, notFound: 0, error: null };
  if (monitored.length === 0) return s;

  const byExternal = new Map<string, Array<{ userId: string; productId: string }>>();
  for (const m of monitored) {
    const list = byExternal.get(m.externalId) ?? [];
    list.push({ userId: m.userId, productId: m.productId });
    byExternal.set(m.externalId, list);
  }
  try {
    const { items, failedIds } = await ml.getItems([...byExternal.keys()]);
    const seen = new Set<string>();
    for (const item of items) {
      seen.add(item.externalId);
      for (const target of byExternal.get(item.externalId) ?? []) {
        const inserted = await db.recordObservation({ ...target, item });
        if (inserted) s.recorded += 1;
        else s.unchanged += 1;
      }
    }
    s.notFound = [...byExternal.keys()].filter((id) => !seen.has(id)).length;
    void failedIds;
  } catch (e) {
    s.ok = false;
    s.error = e instanceof MlHttpError ? e.message : "falha inesperada ao consultar preços";
  }
  return s;
}
