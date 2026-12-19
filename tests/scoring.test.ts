import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  ScoringConfigError,
  buildConfig,
  classify,
  discountPct,
  median,
  scoreOffer,
  validateConfig,
  verifyDiscount,
  type OfferInput,
  type PricePoint,
} from "../src/lib/scoring";

const NOW = "2026-12-19T09:00:00.000Z";
const DAY = 24 * 60 * 60 * 1000;

/** Gera histórico diário de `days` observações terminando 1 dia antes de NOW. */
function history(prices: number[]): PricePoint[] {
  return prices.map((priceCents, i) => ({
    priceCents,
    observedAt: new Date(Date.parse(NOW) - (prices.length - i) * DAY).toISOString(),
  }));
}

const steady = (cents: number, n = 30) => history(Array.from({ length: n }, () => cents));

function offer(overrides: Partial<OfferInput> = {}): OfferInput {
  return {
    now: NOW,
    currentPriceCents: 80_000,
    listedOriginalPriceCents: 100_000,
    priceHistory: steady(100_000),
    available: true,
    ratingAverage: 4.7,
    ratingCount: 1500,
    soldCount: 5000,
    commissionRatePct: 8,
    categoryPriority: 0.8,
    competingOffers: 0,
    hasImage: true,
    hasTitle: true,
    hasCategory: true,
    ...overrides,
  };
}

describe("helpers", () => {
  it("median de quantidade ímpar e par", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it("discountPct calcula com 2 casas e retorna 0 sem queda", () => {
    expect(discountPct(100_000, 80_000)).toBe(20);
    expect(discountPct(30_000, 20_000)).toBe(33.33);
    expect(discountPct(100_000, 100_000)).toBe(0);
    expect(discountPct(100_000, 120_000)).toBe(0);
    expect(discountPct(0, 100)).toBe(0);
  });
});

describe("verifyDiscount", () => {
  it("comprova desconto quando o histórico sustenta", () => {
    const d = verifyDiscount(offer(), DEFAULT_CONFIG);
    expect(d.verified).toBe(true);
    expect(d.basis).toBe("price_history");
    expect(d.verifiedDiscountPct).toBe(20);
    expect(d.referencePriceCents).toBe(100_000);
  });

  it("NÃO comprova desconto sem histórico, mesmo com preço 'de' na página", () => {
    const d = verifyDiscount(offer({ priceHistory: [] }), DEFAULT_CONFIG);
    expect(d.verified).toBe(false);
    expect(d.verifiedDiscountPct).toBe(0);
    expect(d.claimedDiscountPct).toBe(20);
    expect(d.reasons.join(" ")).toMatch(/insuficiente/i);
  });

  it("exige janela mínima de dias, não só quantidade de pontos", () => {
    // 6 observações no mesmo dia
    const sameDay: PricePoint[] = Array.from({ length: 6 }, () => ({
      priceCents: 100_000,
      observedAt: new Date(Date.parse(NOW) - DAY).toISOString(),
    }));
    const d = verifyDiscount(offer({ priceHistory: sameDay }), DEFAULT_CONFIG);
    expect(d.verified).toBe(false);
    expect(d.reasons.join(" ")).toMatch(/dias/);
  });

  it("detecta preço 'de' inflado (acima de tudo que o histórico já viu)", () => {
    const d = verifyDiscount(
      offer({ listedOriginalPriceCents: 200_000, currentPriceCents: 100_000, priceHistory: steady(100_000) }),
      DEFAULT_CONFIG,
    );
    expect(d.verified).toBe(false); // preço atual = mediana: sem desconto real
    expect(d.claimedDiscountPct).toBe(50);
    expect(d.reasons.join(" ")).toMatch(/não é sustentado/);
  });

  it("ignora observações fora da janela de lookback", () => {
    const old: PricePoint[] = Array.from({ length: 30 }, (_, i) => ({
      priceCents: 100_000,
      observedAt: new Date(Date.parse(NOW) - (200 + i) * DAY).toISOString(),
    }));
    const d = verifyDiscount(offer({ priceHistory: old }), DEFAULT_CONFIG);
    expect(d.verified).toBe(false);
  });

  it("rejeita queda abaixo do mínimo configurado", () => {
    const d = verifyDiscount(offer({ currentPriceCents: 97_000 }), DEFAULT_CONFIG);
    expect(d.verified).toBe(false);
  });

  it("marca preço atual igual/abaixo da mínima histórica", () => {
    // 20 dias de histórico (acima do mínimo de 14), mínima observada = 95.000
    const base = [100_000, 95_000, 98_000, 100_000, 102_000, 99_000, 100_000, 96_000, 100_000, 101_000];
    const prices = [...base, ...base];
    const d = verifyDiscount(offer({ priceHistory: history(prices), currentPriceCents: 90_000 }), DEFAULT_CONFIG);
    expect(d.atOrBelowHistoricalLow).toBe(true);
    const above = verifyDiscount(offer({ priceHistory: history(prices), currentPriceCents: 97_000 }), DEFAULT_CONFIG);
    expect(above.atOrBelowHistoricalLow).toBe(false);
  });
});

describe("scoreOffer", () => {
  it("retorna inteiro entre 0 e 100 e é determinístico", () => {
    const a = scoreOffer(offer());
    const b = scoreOffer(offer());
    expect(a).toEqual(b);
    expect(Number.isInteger(a.score)).toBe(true);
    expect(a.score).toBeGreaterThanOrEqual(0);
    expect(a.score).toBeLessThanOrEqual(100);
  });

  it("oferta com desconto comprovado pontua mais que a mesma oferta sem histórico", () => {
    const verified = scoreOffer(offer());
    const unverified = scoreOffer(offer({ priceHistory: [] }));
    expect(verified.score).toBeGreaterThan(unverified.score);
    expect(unverified.flags).toContain("discount_unverified");
    expect(unverified.flags).toContain("insufficient_price_history");
    expect(unverified.components.discount.points).toBe(0);
  });

  it("produto indisponível recebe 0 e a faixa mais baixa", () => {
    const r = scoreOffer(offer({ available: false }));
    expect(r.score).toBe(0);
    expect(r.bandKey).toBe("discard");
    expect(r.flags).toContain("unavailable");
  });

  it("soma dos componentes nunca excede os pesos e total <= 100", () => {
    const r = scoreOffer(
      offer({ currentPriceCents: 50_000, ratingAverage: 5, ratingCount: 100_000, soldCount: 1_000_000, commissionRatePct: 50 }),
    );
    for (const c of Object.values(r.components)) {
      expect(c.points).toBeLessThanOrEqual(c.max);
      expect(c.points).toBeGreaterThanOrEqual(0);
    }
    expect(r.score).toBeLessThanOrEqual(100);
  });

  it("muitas avaliações altas valem mais que poucas avaliações altas (prior bayesiano)", () => {
    const few = scoreOffer(offer({ ratingAverage: 5, ratingCount: 2 }));
    const many = scoreOffer(offer({ ratingAverage: 5, ratingCount: 2000 }));
    expect(many.components.rating.points).toBeGreaterThan(few.components.rating.points);
  });

  it("concorrência entre ofertas reduz a pontuação", () => {
    const alone = scoreOffer(offer({ competingOffers: 0 }));
    const crowded = scoreOffer(offer({ competingOffers: 8 }));
    expect(alone.components.competition.points).toBeGreaterThan(crowded.components.competition.points);
  });

  it("comissão desconhecida recebe fração neutra e gera flag; nunca é tratada como 0% nem como alta", () => {
    const unknown = scoreOffer(offer({ commissionRatePct: null }));
    const zero = scoreOffer(offer({ commissionRatePct: 0 }));
    const high = scoreOffer(offer({ commissionRatePct: 12 }));
    expect(unknown.flags).toContain("commission_unknown");
    expect(unknown.components.commission.points).toBeGreaterThan(zero.components.commission.points);
    expect(unknown.components.commission.points).toBeLessThan(high.components.commission.points);
  });

  it("dados ausentes geram flags em vez de números inventados", () => {
    const r = scoreOffer(offer({ ratingAverage: null, ratingCount: null, soldCount: null }));
    expect(r.flags).toContain("missing_rating");
    expect(r.flags).toContain("missing_popularity");
    expect(r.components.rating.points).toBe(0);
    expect(r.components.popularity.points).toBe(0);
  });

  it("sinaliza preço 'de' não sustentado pelo histórico", () => {
    const r = scoreOffer(offer({ listedOriginalPriceCents: 300_000 }));
    expect(r.flags).toContain("listed_original_price_unsupported");
  });

  it("oferta forte com histórico completo cai em faixa alta", () => {
    const r = scoreOffer(
      offer({
        currentPriceCents: 60_000,
        priceHistory: steady(100_000),
        ratingAverage: 4.9,
        ratingCount: 8000,
        soldCount: 20_000,
        commissionRatePct: 12,
        categoryPriority: 1,
      }),
    );
    expect(r.score).toBeGreaterThanOrEqual(75);
  });
});

describe("faixas e configuração", () => {
  it("classify respeita os limites padrão", () => {
    const b = DEFAULT_CONFIG.bands;
    expect(classify(100, b).key).toBe("excellent");
    expect(classify(90, b).key).toBe("excellent");
    expect(classify(89, b).key).toBe("very_good");
    expect(classify(75, b).key).toBe("very_good");
    expect(classify(60, b).key).toBe("interesting");
    expect(classify(40, b).key).toBe("average");
    expect(classify(39, b).key).toBe("discard");
    expect(classify(0, b).key).toBe("discard");
  });

  it("faixas são configuráveis e a ordem de entrada não importa", () => {
    const cfg = buildConfig({
      bands: [
        { min: 0, key: "low", label: "Baixa" },
        { min: 50, key: "high", label: "Alta" },
      ],
    });
    expect(classify(49, cfg.bands).key).toBe("low");
    expect(classify(50, cfg.bands).key).toBe("high");
  });

  it("rejeita pesos que não somam 100", () => {
    expect(() => buildConfig({ weights: { ...DEFAULT_CONFIG.weights, discount: 30 } })).toThrow(ScoringConfigError);
  });

  it("rejeita configuração sem faixa em 0", () => {
    expect(() =>
      validateConfig({ ...DEFAULT_CONFIG, bands: [{ min: 10, key: "x", label: "x" }] }),
    ).toThrow(/min = 0/);
  });

  it("rejeita faixas duplicadas", () => {
    expect(() =>
      validateConfig({
        ...DEFAULT_CONFIG,
        bands: [
          { min: 0, key: "a", label: "a" },
          { min: 0, key: "b", label: "b" },
        ],
      }),
    ).toThrow(/mesmo valor/);
  });

  it("pesos padrão somam 100", () => {
    const total = Object.values(DEFAULT_CONFIG.weights).reduce((a, b) => a + b, 0);
    expect(total).toBe(100);
  });
});
