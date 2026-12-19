import { evaluateProduct, evidenceProgress } from "../evaluation";
import type { AutomationDb } from "./types";

export interface ScoreSummary {
  ok: boolean;
  evaluated: number;
  skippedNoEvidence: number;
  skippedDecided: number;
  error: string | null;
}

/**
 * Avalia produtos com histórico suficiente que ainda não têm oferta, e reavalia ofertas abertas cujo preço
 * mudou. Ofertas já aprovadas/na fila nunca são tocadas. Sem histórico suficiente não se avalia: o sistema
 * não inventa prova de desconto.
 */
export async function scoreDue(db: AutomationDb, now: string = new Date().toISOString()): Promise<ScoreSummary> {
  const s: ScoreSummary = { ok: true, evaluated: 0, skippedNoEvidence: 0, skippedDecided: 0, error: null };
  try {
    for (const c of await db.listScoringCandidates()) {
      if (c.hasDecidedOffer) {
        s.skippedDecided += 1;
        continue;
      }
      const ready = evidenceProgress(c.history, now).ready;
      if (!ready) {
        s.skippedNoEvidence += 1;
        continue;
      }
      const needs = c.openOffer === null || c.openOffer.priceCents !== c.product.currentPriceCents;
      if (!needs) continue;
      const result = evaluateProduct(c.product, c.history, now);
      await db.submitEvaluation({ userId: c.userId, productId: c.productId, result });
      s.evaluated += 1;
    }
  } catch (e) {
    s.ok = false;
    s.error = e instanceof Error ? e.message : "falha ao avaliar";
  }
  return s;
}
