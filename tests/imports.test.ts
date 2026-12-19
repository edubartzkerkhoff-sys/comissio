import { describe, expect, it } from "vitest";
import { checkAffiliateUrl } from "../src/lib/affiliate-url";
import { parseCsv } from "../src/lib/csv";
import { parseProductRows } from "../src/lib/import-products";
import { buildSaleRows, guessColumns, mapStatus, parseDate } from "../src/lib/import-sales";

describe("parseCsv", () => {
  it("detecta ; e aspas com delimitador e quebra de linha dentro do campo", () => {
    const t = parseCsv('titulo;preco\n"Fone; bluetooth";"199,90"\n"Linha1\nLinha2";10');
    expect(t).toEqual([["titulo", "preco"], ["Fone; bluetooth", "199,90"], ["Linha1\nLinha2", "10"]]);
  });
  it("aceita BOM, CRLF, vírgula e aspas escapadas", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x ""y""",2\r\n')).toEqual([["a", "b"], ['x "y"', "2"]]);
  });
  it("ignora linhas vazias", () => expect(parseCsv("a,b\n\n1,2\n,\n")).toEqual([["a", "b"], ["1", "2"]]));
});

describe("parseProductRows", () => {
  const csv = (s: string) => parseCsv(s);
  it("lê produtos válidos e extrai o MLB do link", () => {
    const r = parseProductRows(csv("Título;Preço;Link;Nota;Vendidos\nNotebook;2.499,90;https://produto.mercadolivre.com.br/MLB-123456789-x;4,7;1.200"));
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({ externalId: "MLB123456789", priceCents: 249990, ratingAverage: 4.7, soldCount: 1200 });
  });
  it("gera id manual estável quando não há link", () => {
    const r = parseProductRows(csv("titulo,preco\nFone de Ouvido,100"));
    expect(r.rows[0]?.externalId).toBe("manual-fone-de-ouvido");
  });
  it("reporta colunas obrigatórias ausentes", () => {
    expect(parseProductRows(csv("nome,cor\nx,y")).missingColumns).toEqual(["preco"]);
  });
  it("reporta linhas ruins sem derrubar as boas", () => {
    const r = parseProductRows(csv("titulo,preco\nA,10\nB,abc\n,5\nA,12"));
    expect(r.rows).toHaveLength(1);
    expect(r.errors.map((e) => e.line)).toEqual([3, 4, 5]);
  });
});

describe("importação de vendas", () => {
  it("mapeia status do painel e recusa texto desconhecido", () => {
    expect(mapStatus("Em revisão")).toEqual({ sale: "pending", commission: "pending" });
    expect(mapStatus("Aprovada")).toEqual({ sale: "confirmed", commission: "approved" });
    expect(mapStatus("Recusada")).toEqual({ sale: "rejected", commission: "rejected" });
    expect(mapStatus("Cancelada")).toEqual({ sale: "cancelled", commission: "cancelled" });
    expect(mapStatus("Paga")).toEqual({ sale: "confirmed", commission: "paid" });
    expect(mapStatus("blablabla")).toBeNull();
    expect(mapStatus("")).toBeNull();
  });
  it("interpreta datas dd/mm/aaaa em Brasília e ISO", () => {
    expect(parseDate("01/12/2026 10:30")).toBe("2026-12-01T13:30:00.000Z");
    expect(parseDate("2026-12-01")).toBe("2026-12-01T03:00:00.000Z");
    expect(parseDate("2026-12-01T10:00:00Z")).toBe("2026-12-01T10:00:00.000Z");
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("ontem")).toBeNull();
  });
  it("monta linhas a partir do CSV e acusa erros por linha", () => {
    const t = parseCsv("Pedido;Data;Valor da venda;Comissão;Status\nA1;01/12/2026;100,00;8,00;Aprovada\nA2;02/12/2026;50,00;;Em revisão\nA3;xx;10;1;Aprovada\nA1;03/12/2026;1;1;Aprovada\nA5;03/12/2026;10;1;???");
    const map = guessColumns(t[0] as string[]);
    expect(map).toMatchObject({ order: 0, date: 1, amount: 2, commission: 3, status: 4 });
    const r = buildSaleRows(t, map);
    expect(r.rows.map((x) => [x.external_order_id, x.sale_amount_cents, x.commission_cents, x.status])).toEqual([
      ["A1", 10000, 800, "confirmed"],
      ["A2", 5000, 0, "pending"],
    ]);
    expect(r.errors.map((e) => e.line)).toEqual([4, 5, 6]);
  });
});

describe("checkAffiliateUrl", () => {
  it("aceita links do ML sem alterá-los", () => {
    const u = " https://meli.la/2abcDEF ";
    expect(checkAffiliateUrl(u)).toEqual({ ok: true, url: "https://meli.la/2abcDEF" });
    expect(checkAffiliateUrl("https://www.mercadolivre.com.br/p/MLB1?matt_tool=1").ok).toBe(true);
  });
  it.each(["https://bit.ly/abc", "http://meli.la/x", "https://evil.com/mercadolivre.com.br", "texto", "https://mercadolivre.com.br.evil.com/x"])(
    "rejeita %s",
    (u) => expect(checkAffiliateUrl(u).ok).toBe(false),
  );
});
