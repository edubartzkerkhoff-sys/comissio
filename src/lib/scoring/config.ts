import type { ScoringConfig, ScoringWeights } from "./types";

export const DEFAULT_WEIGHTS: ScoringWeights = {
  discount: 25,
  priceHistory: 15,
  popularity: 15,
  rating: 10,
  commission: 10,
  dataQuality: 10,
  category: 5,
  competition: 5,
  price: 5,
};

export const DEFAULT_CONFIG: ScoringConfig = {
  weights: DEFAULT_WEIGHTS,
  bands: [
    { min: 90, key: "excellent", label: "Oportunidade excelente" },
    { min: 75, key: "very_good", label: "Oportunidade muito boa" },
    { min: 60, key: "interesting", label: "Oportunidade interessante" },
    { min: 40, key: "average", label: "Oportunidade mediana" },
    { min: 0, key: "discard", label: "Descartar ou manter em observação" },
  ],
  minHistoryPoints: 5,
  minHistorySpanDays: 14,
  lookbackDays: 90,
  minDiscountPct: 5,
  fullScoreDiscountPct: 40,
  inflatedOriginalTolerance: 0.1,
  nearLowTolerance: 0.2,
  soldCountFullScore: 10_000,
  commissionFullScorePct: 12,
  unknownCommissionFraction: 0.3,
  priceSweetSpot: { minCents: 3_000, maxCents: 150_000 },
  ratingPrior: { mean: 3.5, weight: 10 },
};

export class ScoringConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScoringConfigError";
  }
}

/** Valida uma configuração (ex.: vinda de system_settings). Lança ScoringConfigError se inválida. */
export function validateConfig(config: ScoringConfig): ScoringConfig {
  const total = Object.values(config.weights).reduce((a, b) => a + b, 0);
  if (Object.values(config.weights).some((w) => w < 0 || !Number.isFinite(w))) {
    throw new ScoringConfigError("Pesos devem ser números não negativos.");
  }
  if (Math.abs(total - 100) > 1e-9) {
    throw new ScoringConfigError(`Os pesos devem somar 100 (soma atual: ${total}).`);
  }
  if (config.bands.length === 0) {
    throw new ScoringConfigError("É necessária ao menos uma faixa de classificação.");
  }
  const mins = config.bands.map((b) => b.min);
  if (!mins.includes(0)) {
    throw new ScoringConfigError("Deve existir uma faixa com min = 0.");
  }
  if (new Set(mins).size !== mins.length) {
    throw new ScoringConfigError("Faixas não podem ter o mesmo valor mínimo.");
  }
  if (mins.some((m) => m < 0 || m > 100)) {
    throw new ScoringConfigError("Mínimos das faixas devem estar entre 0 e 100.");
  }
  if (config.minHistoryPoints < 1 || config.lookbackDays < 1) {
    throw new ScoringConfigError("Parâmetros de histórico inválidos.");
  }
  return config;
}

/** Mescla ajustes parciais sobre o padrão e valida. */
export function buildConfig(overrides: Partial<ScoringConfig> = {}): ScoringConfig {
  return validateConfig({
    ...DEFAULT_CONFIG,
    ...overrides,
    weights: { ...DEFAULT_WEIGHTS, ...(overrides.weights ?? {}) },
  });
}
