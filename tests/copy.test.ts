import { describe, expect, it } from "vitest";
import { buildCopy, validateCopy, type CopyFacts } from "../src/lib/copy";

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
