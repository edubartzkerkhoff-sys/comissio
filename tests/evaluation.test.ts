import { describe, expect, it } from "vitest";
import { buildOfferInput, evaluateProduct, evidenceProgress, flagLabel, type HistoryRow } from "../src/lib/evaluation";
import { extractMlItemId } from "../src/lib/ml-url";
import { parseBRLToCents } from "../src/lib/money";

const NOW = "2026-12-19T12:00:00.000Z";
const day = (n: number) => new Date(Date.parse(NOW) - n * 86_400_000).toISOString();
const base = {
  currentPriceCents: 80_000,
  available: true,
  ratingAverage: 4.6,
  ratingCount: 300,
  soldCount: 1000,
  imageUrl: "https://x/y.jpg",
  title: "Notebook",
  hasCategory: true,
  categoryPriority: 0.8,
};
const hist = (prices: number[]): HistoryRow[] =>
  prices.map((p, i) => ({ price_cents: p, listed_original_price_cents: null, observed_at: day(prices.length - i) }));

describe("parseBRLToCents", () => {
  it.each([
    ["1.299,90", 129990],
    ["1299,90", 129990],
    ["1299.90", 129990],
    ["R$ 50", 5000],
    ["50,5", 5050],
    ["1.299", 129900],
    ["0,99", 99],
    ["1.234.567,89", 123456789],
  ])("%s -> %d", (input, cents) => expect(parseBRLToCents(input)).toBe(cents));
  it.each(["", "abc", "0", "0,00", "-5", "1,2,3", "12,345"])("rejeita %j", (input) => expect(parseBRLToCents(input)).toBeNull());
});

describe("extractMlItemId", () => {
  it("extrai de URL com hífen", () => expect(extractMlItemId("https://produto.mercadolivre.com.br/MLB-62320878-notebook")).toBe("MLB62320878"));
  it("extrai de /p/MLB…", () => expect(extractMlItemId("https://www.mercadolivre.com.br/x/p/MLB19876543")).toBe("MLB19876543"));
  it("sem id devolve null", () => expect(extractMlItemId("https://exemplo.com/produto")).toBeNull());
});

describe("buildOfferInput", () => {
  it("exclui a observação atual do histórico", () => {
    const rows = hist([100_000, 100_000, 100_000, 100_000, 100_000, 80_000]);
    const input = buildOfferInput(base, rows, NOW);
    expect(input.priceHistory).toHaveLength(5);
    expect(input.priceHistory.every((p) => p.priceCents === 100_000)).toBe(true);
  });
  it("não remove nada se o preço atual não bate com a última observação", () => {
    const rows = hist([100_000, 100_000]);
    expect(buildOfferInput(base, rows, NOW).priceHistory).toHaveLength(2);
  });
  it("comissão é sempre desconhecida (nunca inventada)", () => {
    expect(buildOfferInput(base, [], NOW).commissionRatePct).toBeNull();
  });
});

describe("evaluateProduct (integração com o motor)", () => {
  it("com pouco histórico não comprova desconto e sinaliza", () => {
    const r = evaluateProduct(base, hist([100_000, 80_000]), NOW);
    expect(r.discount.verified).toBe(false);
    expect(r.flags).toContain("insufficient_price_history");
  });
  it("com histórico suficiente e queda real comprova o desconto", () => {
    const prices = [100_000, 101_000, 99_000, 100_500, 100_000, 99_500, 100_000];
    const rows: HistoryRow[] = prices.map((p, i) => ({ price_cents: p, listed_original_price_cents: null, observed_at: day(30 - i * 4) }));
    rows.push({ price_cents: 80_000, listed_original_price_cents: null, observed_at: day(0) });
    const r = evaluateProduct(base, rows, NOW);
    expect(r.discount.verified).toBe(true);
    expect(r.discount.verifiedDiscountPct).toBeGreaterThanOrEqual(15);
  });
  it("produto indisponível tem score 0", () => {
    expect(evaluateProduct({ ...base, available: false }, hist([100_000]), NOW).score).toBe(0);
  });
});

describe("evidenceProgress / flagLabel", () => {
  it("pronto só com 6+ observações em 14+ dias", () => {
    expect(evidenceProgress(hist([1, 1, 1, 1, 1, 1]), NOW).ready).toBe(false); // só 6 dias
    const rows = [30, 25, 20, 15, 10, 0].map((d) => ({ observed_at: day(d) }));
    expect(evidenceProgress(rows, NOW).ready).toBe(true);
  });
  it("traduz flags conhecidas e mantém desconhecidas", () => {
    expect(flagLabel("commission_unknown")).toBe("Comissão desconhecida");
    expect(flagLabel("algo_novo")).toBe("algo_novo");
  });
});
