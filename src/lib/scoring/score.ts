import { DEFAULT_CONFIG, validateConfig } from "./config";
import { listedOriginalIsUnsupported, verifyDiscount } from "./discount";
import type {
  ComponentScore,
  OfferInput,
  ScoreBand,
  ScoreFlag,
  ScoreResult,
  ScoringConfig,
  ScoringWeights,
} from "./types";

const clamp01 = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
const round2 = (n: number) => Math.round(n * 100) / 100;

function comp(fraction: number, max: number): ComponentScore {
  return { points: round2(clamp01(fraction) * max), max };
}

export function classify(score: number, bands: ScoreBand[]): ScoreBand {
  const sorted = [...bands].sort((a, b) => b.min - a.min);
  return sorted.find((b) => score >= b.min) ?? (sorted[sorted.length - 1] as ScoreBand);
}

function ratingFraction(input: OfferInput, config: ScoringConfig): number | null {
  const avg = input.ratingAverage;
  const n = input.ratingCount;
  if (avg == null || n == null || n <= 0) return null;
  const { mean, weight } = config.ratingPrior;
  const shrunk = (avg * n + mean * weight) / (n + weight);
  // 3.5 -> 0, 5.0 -> 1
  return clamp01((shrunk - 3.5) / 1.5);
}

function popularityFraction(input: OfferInput, config: ScoringConfig): number | null {
  if (input.soldCount == null) return null;
  return clamp01(Math.log10(1 + Math.max(0, input.soldCount)) / Math.log10(1 + config.soldCountFullScore));
}

function priceFraction(priceCents: number, config: ScoringConfig): number {
  const { minCents, maxCents } = config.priceSweetSpot;
  if (priceCents <= 0) return 0;
  if (priceCents < minCents) return priceCents / minCents;
  if (priceCents > maxCents) return maxCents / priceCents;
  return 1;
}

function dataQualityFraction(input: OfferInput, historyVerified: boolean): number {
  const checks = [
    input.hasImage === true,
    input.hasTitle !== false,
    input.hasCategory === true,
    input.ratingAverage != null,
    input.ratingCount != null,
    input.soldCount != null,
    input.commissionRatePct != null,
    historyVerified,
  ];
  return checks.filter(Boolean).length / checks.length;
}

/**
 * Calcula a pontuação de oportunidade (0..100) de forma 100% determinística.
 * Nenhuma chamada de IA participa deste cálculo (requisito da seção 5).
 */
export function scoreOffer(input: OfferInput, config: ScoringConfig = DEFAULT_CONFIG): ScoreResult {
  validateConfig(config);
  const w: ScoringWeights = config.weights;
  const flags: ScoreFlag[] = [];
  const discount = verifyDiscount(input, config);

  if (!input.available) {
    flags.push("unavailable");
    const zero = (max: number): ComponentScore => ({ points: 0, max });
    const band = classify(0, config.bands);
    return {
      score: 0,
      bandKey: band.key,
      bandLabel: band.label,
      components: {
        discount: zero(w.discount),
        priceHistory: zero(w.priceHistory),
        popularity: zero(w.popularity),
        rating: zero(w.rating),
        commission: zero(w.commission),
        category: zero(w.category),
        dataQuality: zero(w.dataQuality),
        competition: zero(w.competition),
        price: zero(w.price),
      },
      discount,
      flags,
    };
  }

  const historyEnough = discount.referencePriceCents !== null;
  if (!discount.verified) flags.push("discount_unverified");
  if (!historyEnough) flags.push("insufficient_price_history");
  if (listedOriginalIsUnsupported(input, config)) flags.push("listed_original_price_unsupported");

  // Desconto: só pontua se comprovado por histórico.
  const discountFrac = discount.verified ? discount.verifiedDiscountPct / config.fullScoreDiscountPct : 0;

  // Proximidade da mínima histórica: só quando há histórico suficiente.
  let historyFrac = 0;
  if (historyEnough) {
    const prices = input.priceHistory.map((p) => p.priceCents).filter((p) => p > 0);
    const min = Math.min(...prices, input.currentPriceCents);
    if (discount.atOrBelowHistoricalLow) historyFrac = 1;
    else historyFrac = 1 - (input.currentPriceCents - min) / min / config.nearLowTolerance;
  }

  const pop = popularityFraction(input, config);
  if (pop === null) flags.push("missing_popularity");
  const rat = ratingFraction(input, config);
  if (rat === null) flags.push("missing_rating");

  let commissionFrac: number;
  if (input.commissionRatePct == null) {
    flags.push("commission_unknown");
    commissionFrac = config.unknownCommissionFraction;
  } else {
    commissionFrac = input.commissionRatePct / config.commissionFullScorePct;
  }

  const competing = Math.max(0, input.competingOffers ?? 0);

  const components: ScoreResult["components"] = {
    discount: comp(discountFrac, w.discount),
    priceHistory: comp(historyFrac, w.priceHistory),
    popularity: comp(pop ?? 0, w.popularity),
    rating: comp(rat ?? 0, w.rating),
    commission: comp(commissionFrac, w.commission),
    category: comp(input.categoryPriority ?? 0.5, w.category),
    dataQuality: comp(dataQualityFraction(input, discount.verified), w.dataQuality),
    competition: comp(1 / (1 + 0.25 * competing), w.competition),
    price: comp(priceFraction(input.currentPriceCents, config), w.price),
  };

  const total = Object.values(components).reduce((sum, c) => sum + c.points, 0);
  const score = Math.min(100, Math.max(0, Math.round(total)));
  const band = classify(score, config.bands);

  return { score, bandKey: band.key, bandLabel: band.label, components, discount, flags };
}
