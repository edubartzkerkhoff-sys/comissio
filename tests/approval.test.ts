import { describe, expect, it } from "vitest";
import { isStaleOffer, median, selectable, sortOffers, sparkline, summarizeSelection, type ApprovalOfferLite } from "../src/lib/approval";

const o = (id: string, p: Partial<ApprovalOfferLite> = {}): ApprovalOfferLite => ({
  id, price_cents: 1000, productPriceCents: 1000, verified_discount_pct: null, latest_score: 70, created_at: "2026-12-01T00:00:00Z", ...p,
});

describe("aprovação", () => {
  it("detecta oferta desatualizada (preço mudou) e a exclui da seleção", () => {
    const stale = o("a", { productPriceCents: 900 });
    expect(isStaleOffer(stale)).toBe(true);
    expect(isStaleOffer(o("b"))).toBe(false);
    expect(isStaleOffer(o("c", { productPriceCents: null }))).toBe(false);
    expect(selectable([stale, o("b")]).map((x) => x.id)).toEqual(["b"]);
  });
  it("ordena por pontuação, desconto ou data", () => {
    const list = [o("a", { latest_score: 60, verified_discount_pct: 30, created_at: "2026-12-03T00:00:00Z" }), o("b", { latest_score: 90, created_at: "2026-12-01T00:00:00Z" }), o("c", { latest_score: 75, verified_discount_pct: 10, created_at: "2026-12-02T00:00:00Z" })];
    expect(sortOffers(list, "score").map((x) => x.id)).toEqual(["b", "c", "a"]);
    expect(sortOffers(list, "discount").map((x) => x.id)).toEqual(["a", "c", "b"]);
    expect(sortOffers(list, "newest").map((x) => x.id)).toEqual(["a", "c", "b"]);
  });
  it("resume a seleção contando ofertas sem desconto comprovado", () => {
    const list = [o("a", { verified_discount_pct: 12 }), o("b"), o("c")];
    expect(summarizeSelection(list, new Set(["a", "b"]))).toEqual({ count: 2, withoutProof: 1 });
  });
  it("mediana", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
  it("sparkline: preço menor fica mais embaixo e mediana aparece", () => {
    const s = sparkline([{ t: 0, p: 100 }, { t: 10, p: 100 }, { t: 20, p: 80 }], 80, 200, 50);
    expect(s.points.split(" ")).toHaveLength(3);
    expect(s.last && s.medianY !== null && s.last.y > s.medianY).toBe(true);
    expect(sparkline([], 100, 200, 50).points).toBe("");
  });
});
