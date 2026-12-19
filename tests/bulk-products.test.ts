import { describe, expect, it } from "vitest";
import { parseBulkLines, titleFromMlUrl } from "../src/lib/bulk-products";
import { flagLabel } from "../src/lib/evaluation";
import { buildCopy } from "../src/lib/copy";

const L1 = "https://produto.mercadolivre.com.br/MLB-3123456789-fone-bluetooth-sem-fio-_JM";

describe("titleFromMlUrl", () => {
  it("lê o nome do endereço do anúncio", () => {
    expect(titleFromMlUrl(L1)).toBe("Fone bluetooth sem fio");
    expect(titleFromMlUrl("https://www.mercadolivre.com.br/notebook-lenovo-slim/p/MLB12345678")).toBe("Notebook lenovo slim");
  });
  it("devolve null quando não há nome no endereço", () => {
    expect(titleFromMlUrl("https://meli.la/abc123")).toBeNull();
    expect(titleFromMlUrl("não é url")).toBeNull();
  });
});

describe("parseBulkLines", () => {
  it("aceita link + preço e usa o nome do link", () => {
    const r = parseBulkLines(`${L1} ; 89,90`);
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({ externalId: "MLB3123456789", priceCents: 8990, titleFromLink: true, permalink: L1 });
  });
  it("aceita título, preço e link em qualquer ordem", () => {
    const r = parseBulkLines(`Notebook Lenovo IdeaPad ; 3.879,00 ; ${L1}`);
    expect(r.rows[0]).toMatchObject({ title: "Notebook Lenovo IdeaPad", priceCents: 387900, titleFromLink: false });
  });
  it("aceita preço no fim da linha sem separador", () => {
    const r = parseBulkLines(`Cabo USB-C 2m R$ 29,90 ${L1}`);
    expect(r.rows[0]).toMatchObject({ title: "Cabo USB-C 2m", priceCents: 2990 });
  });
  it("rejeita linha sem preço, link encurtado/afiliado e sem título", () => {
    const r = parseBulkLines([`${L1}`, "https://meli.la/abc ; 10,00", "89,90"].join("\n"));
    expect(r.rows).toHaveLength(0);
    expect(r.errors.map((e) => e.line)).toEqual([1, 2, 3]);
  });
  it("ignora linhas vazias, avisa de repetidos e guarda o número da linha", () => {
    const r = parseBulkLines(`\n${L1} ; 89,90\n\n${L1} ; 90,00`);
    expect(r.rows).toHaveLength(1);
    expect(r.errors).toEqual([{ line: 4, message: expect.stringContaining("repetido") }]);
  });
  it("sem link usa um identificador manual estável", () => {
    const r = parseBulkLines("Garrafa Térmica 1L ; 59,90");
    expect(r.rows[0]?.externalId).toBe("manual-garrafa-termica-1l");
  });
});

describe("curadoria manual", () => {
  it("tem rótulo legível", () => {
    expect(flagLabel("manual_curation")).toMatch(/Curadoria manual/);
  });
  it("o texto nunca alega desconto sem comprovação", () => {
    const t = buildCopy({ title: "Fone", priceCents: 8990, verifiedDiscountPct: null, referencePriceCents: null, affiliateUrl: "https://meli.la/x" });
    expect(t).not.toMatch(/%|abaixo|desconto/i);
    expect(t).toMatch(/Publicidade/);
  });
});
