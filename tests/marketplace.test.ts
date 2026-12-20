import { describe, expect, it } from "vitest";
import { checkAffiliateUrl } from "../src/lib/affiliate-url";
import { parseBulkLines } from "../src/lib/bulk-products";
import { extractProductRef, marketplaceOfExternalId, titleFromProductUrl } from "../src/lib/marketplace";

describe("extractProductRef", () => {
  it("Mercado Livre", () => {
    expect(extractProductRef("https://produto.mercadolivre.com.br/MLB-3123456789-fone-_JM")).toEqual({ marketplace: "mercadolivre", externalId: "MLB3123456789" });
  });
  it("Shopee nos dois formatos de endereço", () => {
    expect(extractProductRef("https://shopee.com.br/Fone-Bluetooth-i.123456.7890123456")).toEqual({ marketplace: "shopee", externalId: "SHP-123456-7890123456" });
    expect(extractProductRef("https://shopee.com.br/product/123456/7890123456?sp_atk=x")).toEqual({ marketplace: "shopee", externalId: "SHP-123456-7890123456" });
  });
  it("link sem código de produto não é reconhecido", () => {
    expect(extractProductRef("https://s.shopee.com.br/abc123")).toBeNull();
    expect(extractProductRef("https://meli.la/abc")).toBeNull();
  });
  it("loja pelo código já cadastrado", () => {
    expect(marketplaceOfExternalId("MLB123456")).toBe("mercadolivre");
    expect(marketplaceOfExternalId("SHP-1234-5678")).toBe("shopee");
    expect(marketplaceOfExternalId("manual-fone")).toBeNull();
  });
  it("título pelo endereço da Shopee", () => {
    expect(titleFromProductUrl("https://shopee.com.br/Fone-Bluetooth-Sem-Fio-i.123456.7890123")).toBe("Fone Bluetooth Sem Fio");
  });
});

describe("link de afiliado por loja", () => {
  it("Shopee aceita domínios da Shopee e recusa os do ML e encurtadores externos", () => {
    expect(checkAffiliateUrl("https://s.shopee.com.br/AbCdEf", "shopee").ok).toBe(true);
    expect(checkAffiliateUrl("https://shope.ee/AbCdEf", "shopee").ok).toBe(true);
    expect(checkAffiliateUrl("https://meli.la/abc", "shopee").ok).toBe(false);
    expect(checkAffiliateUrl("https://bit.ly/x", "shopee").ok).toBe(false);
    expect(checkAffiliateUrl("http://s.shopee.com.br/x", "shopee").ok).toBe(false);
  });
  it("Mercado Livre continua igual (padrão) e recusa link da Shopee", () => {
    expect(checkAffiliateUrl("https://meli.la/abc").ok).toBe(true);
    const r = checkAffiliateUrl("https://s.shopee.com.br/AbCdEf");
    expect(r.ok).toBe(false);
  });
  it("o link é guardado exatamente como veio", () => {
    expect(checkAffiliateUrl("  https://s.shopee.com.br/AbCdEf?x=1  ", "shopee")).toEqual({ ok: true, url: "https://s.shopee.com.br/AbCdEf?x=1" });
  });
});

describe("cadastro em lote com Shopee", () => {
  it("aceita linhas das duas lojas na mesma lista", () => {
    const r = parseBulkLines(["https://produto.mercadolivre.com.br/MLB-3123456789-fone-_JM ; 89,90", "https://shopee.com.br/Capa-Celular-i.111222.333444555 ; 19,90"].join("\n"));
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.externalId)).toEqual(["MLB3123456789", "SHP-111222-333444555"]);
    expect(r.rows[1]).toMatchObject({ title: "Capa Celular", titleFromLink: true, priceCents: 1990 });
  });
});
