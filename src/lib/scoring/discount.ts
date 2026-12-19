import type { DiscountVerification, OfferInput, PricePoint, ScoringConfig } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

export function median(values: number[]): number {
  if (values.length === 0) throw new Error("median de lista vazia");
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2 : (sorted[mid] as number);
}

/** Percentual de desconto de `current` em relação a `reference`, com 2 casas. 0 se não houver queda. */
export function discountPct(referenceCents: number, currentCents: number): number {
  if (referenceCents <= 0 || currentCents >= referenceCents) return 0;
  return Math.round(((referenceCents - currentCents) / referenceCents) * 10_000) / 100;
}

function windowedHistory(history: PricePoint[], nowMs: number, lookbackDays: number): PricePoint[] {
  const cutoff = nowMs - lookbackDays * DAY_MS;
  return history.filter((p) => {
    const t = Date.parse(p.observedAt);
    return Number.isFinite(t) && t >= cutoff && t <= nowMs && p.priceCents > 0;
  });
}

/**
 * Verifica se o desconto é real com base no HISTÓRICO de preços observado pelo sistema.
 * O preço "de" exibido pela página nunca é aceito como prova: é apenas informativo.
 */
export function verifyDiscount(input: OfferInput, config: ScoringConfig): DiscountVerification {
  const reasons: string[] = [];
  const nowMs = Date.parse(input.now);
  const current = input.currentPriceCents;

  const claimed =
    input.listedOriginalPriceCents && input.listedOriginalPriceCents > current
      ? discountPct(input.listedOriginalPriceCents, current)
      : null;

  const hist = windowedHistory(input.priceHistory, nowMs, config.lookbackDays);
  const times = hist.map((p) => Date.parse(p.observedAt));
  const spanDays = times.length > 0 ? (Math.max(...times) - Math.min(...times)) / DAY_MS : 0;

  const base: DiscountVerification = {
    verified: false,
    basis: "none",
    verifiedDiscountPct: 0,
    referencePriceCents: null,
    claimedDiscountPct: claimed,
    atOrBelowHistoricalLow: false,
    reasons,
  };

  if (hist.length < config.minHistoryPoints) {
    reasons.push(`Histórico insuficiente: ${hist.length}/${config.minHistoryPoints} observações anteriores (o registro de hoje não conta).`);
    return base;
  }
  if (spanDays < config.minHistorySpanDays) {
    reasons.push(`Histórico cobre ${spanDays.toFixed(1)} dias; mínimo ${config.minHistorySpanDays}.`);
    return base;
  }

  const prices = hist.map((p) => p.priceCents);
  const reference = Math.round(median(prices));
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const pct = discountPct(reference, current);

  const result: DiscountVerification = {
    ...base,
    referencePriceCents: reference,
    atOrBelowHistoricalLow: current <= min,
  };

  if (claimed !== null && (input.listedOriginalPriceCents as number) > max * (1 + config.inflatedOriginalTolerance)) {
    reasons.push("Preço 'de' da página não é sustentado pelo histórico (acima do maior preço já observado).");
  }

  if (pct < config.minDiscountPct) {
    reasons.push(`Queda de ${pct}% sobre a mediana histórica está abaixo do mínimo de ${config.minDiscountPct}%.`);
    return result;
  }

  return { ...result, verified: true, basis: "price_history", verifiedDiscountPct: pct, reasons };
}

/** Indica se o preço "de" da página contradiz o histórico (para flag de alerta). */
export function listedOriginalIsUnsupported(input: OfferInput, config: ScoringConfig): boolean {
  if (!input.listedOriginalPriceCents) return false;
  const nowMs = Date.parse(input.now);
  const hist = windowedHistory(input.priceHistory, nowMs, config.lookbackDays);
  if (hist.length < config.minHistoryPoints) return false;
  const max = Math.max(...hist.map((p) => p.priceCents));
  return input.listedOriginalPriceCents > max * (1 + config.inflatedOriginalTolerance);
}
