import type { MlClient } from "../connectors/ml-client";
import { discoverCandidates, type DiscoverSummary } from "./discover";
import { refreshPrices, type RefreshSummary } from "./refresh";
import { scoreDue, type ScoreSummary } from "./score";
import type { AutomationDb } from "./types";

export interface RunReport {
  refresh: RefreshSummary;
  discover: DiscoverSummary | null;
  score: ScoreSummary;
}

/** Uma rodada do worker: preços -> (opcional) descoberta -> avaliação. Cada etapa falha isoladamente. */
export async function runCycle(db: AutomationDb, ml: MlClient, opts: { discover: boolean; now?: string }): Promise<RunReport> {
  const refresh = await refreshPrices(db, ml);
  const discover = opts.discover ? await discoverCandidates(db, ml) : null;
  const score = await scoreDue(db, opts.now);
  const report = { refresh, discover, score };
  await db.logRun({ userId: null, action: "worker.cycle", summary: report as unknown as Record<string, unknown> });
  return report;
}
