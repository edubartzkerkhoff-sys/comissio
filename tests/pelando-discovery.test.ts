import { describe, expect, it } from "vitest";
import { extractOfferDetail, extractOfferLinks } from "../supabase/functions/pelando-discovery/parse";

// Trechos reduzidos, no mesmo formato visto em buscas reais do Pelando (links /d/<slug>, preço "R$X,XX",
// e a página de uma oferta trazendo o link de saída para o Mercado Livre). NÃO são HTML real capturado —
// ver aviso no topo de parse.ts: falta validar contra uma página de categoria de verdade.
const LISTING_HTML = `
<div class="card"><a href="https://www.pelando.com.br/d/notebook-lenovo-ideapad-330-i7-8550u-8gb-1tb-geforce-mx150-2gb-tela-15-6-r-2-563-13e9">Notebook Lenovo Ideapad 330 i7 8550u 8GB 1TB</a> R$ 2.563,00</div>
<div class="card"><a href="https://www.pelando.com.br/d/roteador-wireless-d-link-dir-859-ac-1750mbps-r-143-f674">Roteador Wireless D-Link DIR-859 AC 1750Mbps</a> R$ 143,00</div>
<div class="ad"><a href="https://www.pelando.com.br/d/notebook-lenovo-ideapad-330-i7-8550u-8gb-1tb-geforce-mx150-2gb-tela-15-6-r-2-563-13e9">Notebook Lenovo Ideapad 330 i7 8550u 8GB 1TB</a> repetido no rodapé</div>
<a href="https://www.pelando.com.br/d/x">ok</a>
`;

const OFFER_HTML_ML = `
<h1>Roteador Wireless D-Link DIR-859 AC 1750Mbps | R$ 143,00</h1>
<p>Link: https://produto.mercadolivre.com.br/MLB-1031720043-roteador-d-link-dir-859-ac-preto-1750mbps-dualband-high-_JM</p>
`;

const OFFER_HTML_OTHER_STORE = `
<h1>Air Fryer Mondial 12L | R$ 399,90</h1>
<p>Vendido por Magalu — https://www.magazineluiza.com.br/produto/123</p>
`;

describe("extractOfferLinks", () => {
  it("lista ofertas únicas de uma página de categoria, sem repetir e sem links curtos demais", () => {
    const links = extractOfferLinks(LISTING_HTML);
    expect(links.map((l) => l.sourceRef)).toEqual(["notebook-lenovo-ideapad-330-i7-8550u-8gb-1tb-geforce-mx150-2gb-tela-15-6-r-2-563-13e9", "roteador-wireless-d-link-dir-859-ac-1750mbps-r-143-f674"]);
    expect(links[0]!.title).toBe("Notebook Lenovo Ideapad 330 i7 8550u 8GB 1TB");
    expect(links[0]!.sourceUrl).toBe("https://www.pelando.com.br/d/notebook-lenovo-ideapad-330-i7-8550u-8gb-1tb-geforce-mx150-2gb-tela-15-6-r-2-563-13e9");
  });

  it("página vazia ou sem ofertas não quebra", () => {
    expect(extractOfferLinks("<html></html>")).toEqual([]);
  });
});

describe("extractOfferDetail", () => {
  it("extrai o link do Mercado Livre, o código MLB e o preço listado", () => {
    const d = extractOfferDetail(OFFER_HTML_ML);
    expect(d.mlUrl).toBe("https://produto.mercadolivre.com.br/MLB-1031720043-roteador-d-link-dir-859-ac-preto-1750mbps-dualband-high-_JM");
    expect(d.externalId).toBe("MLB1031720043");
    expect(d.listedPriceCents).toBe(14300);
  });

  it("oferta de outra loja (sem link do ML) não vira candidato de link, mas o preço ainda é lido", () => {
    const d = extractOfferDetail(OFFER_HTML_OTHER_STORE);
    expect(d.mlUrl).toBeNull();
    expect(d.externalId).toBeNull();
    expect(d.listedPriceCents).toBe(39990);
  });

  it("página sem preço nem link não quebra", () => {
    expect(extractOfferDetail("<html>nada aqui</html>")).toEqual({ mlUrl: null, externalId: null, listedPriceCents: null });
  });
});
