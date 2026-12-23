import { describe, expect, it } from "vitest";
import { extractOfferDetail, extractOfferLinks } from "../supabase/functions/pelando-discovery/parse";

function b64url(obj: unknown): string {
  const json = JSON.stringify(obj);
  const b64 = typeof Buffer !== "undefined" ? Buffer.from(json, "utf-8").toString("base64") : btoa(json);
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fakeJwt(payload: unknown): string {
  return `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(payload)}.fake-signature`;
}

// Estrutura confirmada em 2026-12-23 contra https://www.pelando.com.br/c/tech-lover (ver aviso no topo de parse.ts):
// link da oferta na listagem é relativo (href="/d/slug-id"), e a página de uma oferta "Vendido por Mercado Livre"
// tem o botão "Ir para loja" apontando para um redirect https://dpl.pelando.com.br/r/<jwt>, cujo payload
// contém (em algum campo) a URL de destino no Mercado Livre.
const LISTING_HTML = `
<a href="/d/regua-5-tomadas-6-usb-c-carregamento-wireless-01b2d33f" class="offer-title">Régua 5 Tomadas 6 USB C Carregamento Wireless</a>
<a href="/d/tag-pagamento-pedagios-e-estacionamentos-f126ffe6" class="offer-title">Tag Pagamento Pedágios e Estacionamentos</a>
<a href="/d/regua-5-tomadas-6-usb-c-carregamento-wireless-01b2d33f" class="offer-title">Régua 5 Tomadas 6 USB C Carregamento Wireless</a>
<a href="/d/x" class="offer-title">ok</a>
`;

describe("extractOfferLinks", () => {
  it("lista ofertas únicas a partir de links RELATIVOS (/d/slug-id), como na página real", () => {
    const links = extractOfferLinks(LISTING_HTML);
    expect(links.map((l) => l.sourceRef)).toEqual(["regua-5-tomadas-6-usb-c-carregamento-wireless-01b2d33f", "tag-pagamento-pedagios-e-estacionamentos-f126ffe6"]);
    expect(links[0]!.sourceUrl).toBe("https://www.pelando.com.br/d/regua-5-tomadas-6-usb-c-carregamento-wireless-01b2d33f");
    expect(links[0]!.title).toBe("Régua 5 Tomadas 6 USB C Carregamento Wireless");
  });

  it("página vazia ou sem ofertas não quebra", () => {
    expect(extractOfferLinks("<html></html>")).toEqual([]);
  });
});

describe("extractOfferDetail", () => {
  it("decodifica o redirect da Pelando (JWT) e acha o link do Mercado Livre dentro do payload", () => {
    const jwt = fakeJwt({ did: "abc", gid: "xyz", url: "https://www.mercadolivre.com.br/regua-de-tomadas/p/MLB123456789" });
    const html = `<p>Vendido por Mercado Livre</p><a href="https://dpl.pelando.com.br/r/${jwt}?did=abc&gid=xyz&affid=pwpp">Ir para loja</a> R$ 46,25`;
    const d = extractOfferDetail(html);
    expect(d.mlUrl).toBe("https://www.mercadolivre.com.br/regua-de-tomadas/p/MLB123456789");
    expect(d.externalId).toBe("MLB123456789");
    expect(d.listedPriceCents).toBe(4625);
  });

  it("acha a url do ML mesmo com nome de campo diferente dentro do JWT (varredura recursiva)", () => {
    const jwt = fakeJwt({ destination: { href: "https://produto.mercadolivre.com.br/MLB-987654321-x" } });
    const html = `<a href="https://dpl.pelando.com.br/r/${jwt}">Ir para loja</a> R$ 1.999,00`;
    const d = extractOfferDetail(html);
    expect(d.mlUrl).toBe("https://produto.mercadolivre.com.br/MLB-987654321-x");
    expect(d.externalId).toBe("MLB987654321");
    expect(d.listedPriceCents).toBe(199900);
  });

  it("redirect cujo destino NÃO é o Mercado Livre não vira candidato de link", () => {
    const jwt = fakeJwt({ url: "https://www.shopee.com.br/produto-123" });
    const html = `<a href="https://dpl.pelando.com.br/r/${jwt}">Ir para loja</a> R$ 283,00`;
    const d = extractOfferDetail(html);
    expect(d.mlUrl).toBeNull();
    expect(d.externalId).toBeNull();
    expect(d.listedPriceCents).toBe(28300);
  });

  it("link direto em texto puro (caminho mais barato) ainda funciona se existir", () => {
    const html = `<p>https://produto.mercadolivre.com.br/MLB-1031720043-roteador-d-link R$ 143,00</p>`;
    const d = extractOfferDetail(html);
    expect(d.mlUrl).toBe("https://produto.mercadolivre.com.br/MLB-1031720043-roteador-d-link");
    expect(d.externalId).toBe("MLB1031720043");
  });

  it("token malformado ou página sem preço/link não quebra", () => {
    expect(extractOfferDetail("<html>nada aqui</html>")).toEqual({ mlUrl: null, externalId: null, listedPriceCents: null });
    expect(extractOfferDetail('<a href="https://dpl.pelando.com.br/r/lixo-nao-jwt">Ir para loja</a>')).toEqual({ mlUrl: null, externalId: null, listedPriceCents: null });
  });
});
