import { describe, expect, it } from "vitest";
import { buildBookmarklet, cleanTitle, readCaptureParams } from "../src/lib/bookmarklet";
import { describeRun } from "../src/lib/worker-status";

describe("bookmarklet", () => {
  it("gera código javascript: com a origem do app, em uma linha e sem requisições", () => {
    const code = buildBookmarklet("http://localhost:3000/");
    expect(code.startsWith("javascript:")).toBe(true);
    expect(code).toContain('"http://localhost:3000"+\'/captura\'');
    expect(code).not.toContain("\n");
    expect(code).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon/);
  });
  it("o código gerado é JavaScript sintaticamente válido", () => {
    const body = buildBookmarklet("https://app.exemplo.com").replace(/^javascript:/, "");
    expect(() => new Function(body)).not.toThrow();
  });
  it("lê parâmetros limitando tamanho e aceitando só https", () => {
    const r = readCaptureParams({ t: "A".repeat(500), p: "1.299,90", l: "javascript:alert(1)", i: "http://x/y.jpg" });
    expect(r.title).toHaveLength(300);
    expect(r.price).toBe("1.299,90");
    expect(r.link).toBe("");
    expect(r.image).toBe("");
    expect(readCaptureParams({ l: "https://produto.mercadolivre.com.br/MLB-1-x" }).link).toContain("MLB-1");
    expect(readCaptureParams({ t: 5 }).title).toBe("");
  });
});

describe("captura ampliada", () => {
  it("lê preço de, nota, avaliações, vendas e disponibilidade", () => {
    const r = readCaptureParams({ t: "X", p: "92,59", o: "145,77", r: "4,8", n: "1725", s: "1000", a: "0" });
    expect(r).toMatchObject({ listedPrice: "145,77", rating: "4,8", reviews: "1725", sold: "1000", available: false });
    expect(readCaptureParams({}).available).toBe(true);
  });
  it("o favorito ampliado continua sem requisições e com sintaxe válida", () => {
    const code = buildBookmarklet("https://app.exemplo.com");
    expect(code).toContain("ld+json");
    expect(code).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon/);
    expect(() => new Function(code.replace(/^javascript:/, ""))).not.toThrow();
  });
});

describe("título", () => {
  it("tira a sobra de variantes do nome do anúncio", () => {
    expect(cleanTitle("Power Bank 10.000mah Cor Laranja Preto - todas as opções de Cor e não inclui variantes duplicadas")).toBe("Power Bank 10.000mah Cor Laranja Preto");
    expect(cleanTitle("Fone - Todas as opcoes")).toBe("Fone");
    expect(cleanTitle("Smartphone Samsung Galaxy A17 4G - Preto - 128 GB 4 GB RAM com variantes de cor e memória")).toBe("Smartphone Samsung Galaxy A17 4G - Preto - 128 GB 4 GB RAM");
    expect(cleanTitle("Mouse Logitech M650 com variantes duplicadas")).toBe("Mouse Logitech M650");
    expect(cleanTitle("Cabo sem variantes")).toBe("Cabo sem variantes");
    expect(cleanTitle("Fone Bluetooth - preto")).toBe("Fone Bluetooth - preto");
  });
});

describe("describeRun", () => {
  it("resume rodada saudável", () => {
    const r = describeRun({ refresh: { ok: true, recorded: 3, unchanged: 1, notFound: 0 }, discover: { ok: true, candidates: 12, methods: { Moda: "unavailable", TI: "search" }, categoriesUnmatched: ["Brinquedos"] }, score: { ok: true, evaluated: 2, skippedNoEvidence: 5 } });
    expect(r.ok).toBe(true);
    expect(r.lines.join(" ")).toMatch(/3 novo\(s\)/);
    expect(r.lines.join(" ")).toMatch(/Sem acesso à busca\/destaques nas categorias: Moda/);
    expect(r.lines.join(" ")).toMatch(/Brinquedos/);
  });
  it("não esconde falhas", () => {
    const r = describeRun({ refresh: { ok: false, error: "Mercado Livre respondeu 403 em /items" }, discover: null, score: { ok: true, evaluated: 0, skippedNoEvidence: 0 } });
    expect(r.ok).toBe(false);
    expect(r.lines[0]).toContain("403");
  });
  it("avisa quando o worker rodou sem credenciais do ML", () => {
    expect(describeRun({ mlCredentials: false, score: { ok: true, evaluated: 0, skippedNoEvidence: 1 } }).lines[0]).toMatch(/Sem credenciais/);
  });
});
