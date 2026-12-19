import { DEFAULT_CONFIG, scoreOffer, type OfferInput, type PricePoint, type ScoreFlag, type ScoreResult } from "./scoring";

export interface ProductForScoring {
  currentPriceCents: number;
  available: boolean;
  ratingAverage: number | null;
  ratingCount: number | null;
  soldCount: number | null;
  imageUrl: string | null;
  title: string;
  hasCategory: boolean;
  categoryPriority: number | null;
}

export interface HistoryRow {
  price_cents: number;
  listed_original_price_cents: number | null;
  observed_at: string;
}

/**
 * Monta a entrada do motor de pontuação. A observação mais recente (a que originou o preço atual) é
 * EXCLUÍDA do histórico, como o motor exige ("observações anteriores, sem a atual").
 * `rows` pode vir em qualquer ordem.
 */
export function buildOfferInput(p: ProductForScoring, rows: HistoryRow[], now: string): OfferInput {
  const sorted = [...rows].sort((a, b) => b.observed_at.localeCompare(a.observed_at));
  const latest = sorted[0];
  const previous = latest && latest.price_cents === p.currentPriceCents ? sorted.slice(1) : sorted;
  const priceHistory: PricePoint[] = previous.map((r) => ({ priceCents: r.price_cents, observedAt: r.observed_at }));
  return {
    now,
    currentPriceCents: p.currentPriceCents,
    listedOriginalPriceCents: latest?.listed_original_price_cents ?? null,
    priceHistory,
    available: p.available,
    ratingAverage: p.ratingAverage,
    ratingCount: p.ratingCount,
    soldCount: p.soldCount,
    commissionRatePct: null, // taxa real só vem do painel do afiliado; desconhecida => sinalizada
    categoryPriority: p.categoryPriority,
    competingOffers: null,
    hasImage: !!p.imageUrl,
    hasTitle: p.title.trim().length > 0,
    hasCategory: p.hasCategory,
  };
}

export function evaluateProduct(p: ProductForScoring, rows: HistoryRow[], now: string = new Date().toISOString()): ScoreResult {
  return scoreOffer(buildOfferInput(p, rows, now), DEFAULT_CONFIG);
}

export const FLAG_LABELS: Record<ScoreFlag, string> = {
  unavailable: "Produto indisponível",
  discount_unverified: "Desconto não comprovado pelo histórico",
  insufficient_price_history: "Histórico de preços ainda insuficiente",
  listed_original_price_unsupported: "Preço “de” da página não é sustentado pelo histórico",
  commission_unknown: "Comissão desconhecida",
  missing_rating: "Sem avaliações informadas",
  missing_popularity: "Sem número de vendas informado",
};

const EXTRA_FLAG_LABELS: Record<string, string> = {
  manual_curation: "Curadoria manual: você enviou à aprovação mesmo abaixo da nota mínima",
};

export function flagLabel(flag: string): string {
  return (FLAG_LABELS as Record<string, string>)[flag] ?? EXTRA_FLAG_LABELS[flag] ?? flag;
}

/** Quanto falta para o histórico poder comprovar um desconto (regras do motor). */
export function evidenceProgress(rows: Array<{ observed_at: string }>, now: string = new Date().toISOString()) {
  const cfg = DEFAULT_CONFIG;
  const t = rows.map((r) => Date.parse(r.observed_at)).filter(Number.isFinite);
  const spanDays = t.length ? (Date.parse(now) - Math.min(...t)) / 86_400_000 : 0;
  return {
    observations: rows.length,
    // o motor exige N observações ANTERIORES à atual
    needObservations: cfg.minHistoryPoints + 1,
    spanDays: Math.floor(spanDays),
    needSpanDays: cfg.minHistorySpanDays,
    ready: rows.length >= cfg.minHistoryPoints + 1 && spanDays >= cfg.minHistorySpanDays,
  };
}
