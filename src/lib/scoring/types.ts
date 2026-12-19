/**
 * Tipos do motor de pontuação de ofertas.
 * Todos os valores monetários são inteiros em CENTAVOS (BRL) para evitar erros de ponto flutuante.
 */

export interface PricePoint {
  priceCents: number;
  observedAt: string; // ISO 8601
}

export interface OfferInput {
  /** Momento da avaliação (injetado para tornar o cálculo determinístico/testável). */
  now: string;
  currentPriceCents: number;
  /** Preço "de" exibido pela página. NÃO é prova de desconto; só vira desconto se o histórico sustentar. */
  listedOriginalPriceCents?: number | null;
  /** Observações anteriores coletadas pelo próprio sistema (sem incluir a observação atual). */
  priceHistory: PricePoint[];
  available: boolean;
  ratingAverage?: number | null; // 0..5
  ratingCount?: number | null;
  soldCount?: number | null;
  /** Percentual de comissão (ex.: 8 = 8%), quando conhecido. */
  commissionRatePct?: number | null;
  /** Prioridade da categoria definida pelo usuário, 0..1. */
  categoryPriority?: number | null;
  /** Quantas outras ofertas ativas competem pelo mesmo produto/nicho. */
  competingOffers?: number | null;
  hasImage?: boolean;
  hasTitle?: boolean;
  hasCategory?: boolean;
}

export interface ScoreBand {
  /** Pontuação mínima (inclusive) para esta faixa. */
  min: number;
  key: string;
  label: string;
}

export interface ScoringWeights {
  discount: number;
  priceHistory: number;
  popularity: number;
  rating: number;
  commission: number;
  category: number;
  dataQuality: number;
  competition: number;
  price: number;
}

export interface ScoringConfig {
  weights: ScoringWeights;
  /** Faixas em ordem qualquer; serão ordenadas por `min` desc. Deve haver uma faixa com min = 0. */
  bands: ScoreBand[];
  /** Mínimo de observações no histórico para considerar um desconto comprovado. */
  minHistoryPoints: number;
  /** Janela mínima (dias) coberta pelo histórico. */
  minHistorySpanDays: number;
  /** Só considera observações dentro desta janela (dias) até `now`. */
  lookbackDays: number;
  /** Desconto mínimo (%) para ser tratado como desconto. */
  minDiscountPct: number;
  /** Desconto (%) que rende pontuação máxima no componente de desconto. */
  fullScoreDiscountPct: number;
  /** Tolerância (fração) para o preço "de" exceder o maior preço já observado antes de ser marcado como inflado. */
  inflatedOriginalTolerance: number;
  /** Quão acima da mínima histórica (fração) o preço atual ainda pontua no componente de histórico. */
  nearLowTolerance: number;
  /** Vendas para pontuação máxima de popularidade (escala logarítmica). */
  soldCountFullScore: number;
  /** Comissão (%) para pontuação máxima. */
  commissionFullScorePct: number;
  /** Fração do componente de comissão concedida quando a taxa é desconhecida. */
  unknownCommissionFraction: number;
  /** Faixa de preço "ideal" para divulgação (centavos). */
  priceSweetSpot: { minCents: number; maxCents: number };
  /** Prior bayesiano para avaliações. */
  ratingPrior: { mean: number; weight: number };
}

export type DiscountBasis = "price_history" | "none";

export interface DiscountVerification {
  verified: boolean;
  basis: DiscountBasis;
  /** Desconto comprovado (%) — 0 quando não comprovado. */
  verifiedDiscountPct: number;
  /** Preço de referência (mediana histórica), quando há histórico suficiente. */
  referencePriceCents: number | null;
  /** Desconto alegado pela página (%), apenas informativo. */
  claimedDiscountPct: number | null;
  /** Preço atual é igual ou inferior à mínima histórica. */
  atOrBelowHistoricalLow: boolean;
  reasons: string[];
}

export interface ComponentScore {
  points: number;
  max: number;
}

export type ScoreFlag =
  | "unavailable"
  | "discount_unverified"
  | "insufficient_price_history"
  | "listed_original_price_unsupported"
  | "commission_unknown"
  | "missing_rating"
  | "missing_popularity";

export interface ScoreResult {
  /** Inteiro 0..100. */
  score: number;
  bandKey: string;
  bandLabel: string;
  components: Record<keyof ScoringWeights, ComponentScore>;
  discount: DiscountVerification;
  flags: ScoreFlag[];
}
