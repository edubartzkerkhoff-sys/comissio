import { describe, expect, it } from "vitest";
import { buildCopy, listedDiscountPct, validateCopy, type CopyFacts } from "../src/lib/copy";

const facts: CopyFacts = {
  title: "Notebook Lenovo",
  priceCents: 249990,
  verifiedDiscountPct: 18.5,
  referencePriceCents: 306700,
  affiliateUrl: "https://meli.la/2abc",
};

describe("buildCopy", () => {
  it("inclui título, preço, desconto comprovado, link e aviso de publicidade", () => {
    const t = buildCopy(facts);
    expect(t).toContain("Notebook Lenovo");
    expect(t).toContain("2.499,90");
    expect(t).toContain("18,5%");
    expect(t).toContain("https://meli.la/2abc");
    expect(t).toMatch(/Publicidade/);
  });
  it("sem desconto comprovado não cita porcentagem nem preço de referência", () => {
    const t = buildCopy({ ...facts, verifiedDiscountPct: null, referencePriceCents: null });
    expect(t).not.toMatch(/%/);
    expect(t).not.toContain("3.067");
  });
  it("o texto gerado sempre passa na própria validação", () => {
    expect(validateCopy(buildCopy(facts), facts).ok).toBe(true);
    const bare = { ...facts, verifiedDiscountPct: null, referencePriceCents: null };
    expect(validateCopy(buildCopy(bare), bare).ok).toBe(true);
  });
});

describe("validateCopy", () => {
  it("recusa valor inventado", () => {
    const r = validateCopy(buildCopy(facts).replace("2.499,90", "1.999,90"), facts);
    expect(r.ok).toBe(false);
    expect(r.problems.join(" ")).toMatch(/1\.999,90/);
  });
  it("recusa porcentagem diferente da comprovada ou sem comprovação", () => {
    expect(validateCopy(buildCopy(facts).replace("18,5%", "40%"), facts).ok).toBe(false);
    const bare = { ...facts, verifiedDiscountPct: null, referencePriceCents: null };
    expect(validateCopy(buildCopy(bare) + "\n50% OFF!", bare).ok).toBe(false);
  });
  it("exige aviso de publicidade e link exato", () => {
    const noAd = buildCopy(facts).replace(/Publicidade:.*/s, "");
    expect(validateCopy(noAd, facts).ok).toBe(false);
    expect(validateCopy(buildCopy(facts).replace("2abc", "zzz"), facts).problems.join(" ")).toMatch(/link/i);
  });
});

describe("preço “de” informado pelo anúncio", () => {
  const base: CopyFacts = { title: "Power Bank 10.000mah", priceCents: 9259, verifiedDiscountPct: null, referencePriceCents: null, listedPriceCents: 14577, affiliateUrl: "https://meli.la/2abc" };
  it("cita de/por atribuído ao anúncio, com % calculado em código", () => {
    const t = buildCopy(base).replace(/\u00a0/g, " ");
    expect(t).toContain("No anúncio: de R$ 145,77 por R$ 92,59 (36% OFF, informado pelo anúncio)");
    expect(t).not.toMatch(/comprovad|mediana/i);
    expect(validateCopy(t, base).ok).toBe(true);
  });
  it("sem preço “de” maior que o atual não cita nada", () => {
    expect(buildCopy({ ...base, listedPriceCents: null })).not.toMatch(/%|No anúncio/);
    expect(buildCopy({ ...base, listedPriceCents: 9259 })).not.toMatch(/%|No anúncio/);
    expect(listedDiscountPct({ priceCents: 9259, listedPriceCents: 9300 })).toBeNull();
  });
  it("o validador recusa porcentagem ou valor inventado mesmo com preço “de”", () => {
    const t = buildCopy(base).replace("36%", "50%");
    expect(validateCopy(t, base).ok).toBe(false);
    expect(validateCopy(buildCopy(base) + "\nde R$ 199,90", base).ok).toBe(false);
  });
});
