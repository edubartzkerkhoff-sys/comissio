import type { CatalogItem } from "../connectors/types";
import type { HistoryRow, ProductForScoring } from "../evaluation";
import type { ScoreResult } from "../scoring";

/** Acesso a dados usado pelo worker. A implementação real usa a chave de serviço do Supabase; nos testes é um objeto em memória. */
export interface AutomationDb {
  listMonitored(): Promise<Array<{ userId: string; productId: string; externalId: string }>>;
  recordObservation(a: { userId: string; productId: string; item: CatalogItem }): Promise<boolean>;
  listCategories(): Promise<Array<{ userId: string; id: string; name: string; priority: number; externalRef: string | null }>>;
  setCategoryRef(categoryId: string, ref: string): Promise<void>;
  upsertCandidate(a: { userId: string; categoryId: string | null; item: CatalogItem }): Promise<string>;
  listScoringCandidates(): Promise<ScoringCandidate[]>;
  submitEvaluation(a: { userId: string; productId: string; result: ScoreResult }): Promise<void>;
  logRun(a: { userId: string | null; action: string; summary: Record<string, unknown> }): Promise<void>;
}

export interface ScoringCandidate {
  userId: string;
  productId: string;
  product: ProductForScoring;
  history: HistoryRow[];
  observations: number;
  firstObservedAt: string | null;
  /** Oferta ainda aberta e não decidida pelo usuário (discovered/scored/pending_approval), se houver. */
  openOffer: { priceCents: number } | null;
  /** Há oferta aprovada/na fila: o worker nunca mexe nela. */
  hasDecidedOffer: boolean;
}

export interface RunSummary {
  ok: boolean;
  [key: string]: unknown;
}
