/**
 * Extração de candidatos a partir do HTML público do Pelando (leitura pública, sem login, respeitando
 * o robots.txt deles — confirmado em 2026-12-22: "User-agent: *  Allow: /", só bloqueia páginas de
 * conta do próprio usuário). Nunca publica nada: só gera "leads" para revisão manual.
 *
 * ATENÇÃO: os seletores abaixo foram escritos a partir de trechos de página vistos em buscas, NÃO de uma
 * página de categoria real. Antes de usar em produção, teste com `node --test` contra o HTML salvo de
 * uma categoria de verdade (ex.: Tecnologia/Informática) e ajuste os regex se necessário.
 */
import { extractProductRef } from "../../../src/lib/marketplace.ts";

export interface Lead {
  sourceRef: string; // slug da oferta, ex.: "notebook-lenovo-...-13e9"
  sourceUrl: string; // https://www.pelando.com.br/d/<slug>
  title: string;
  mlUrl: string | null;
  externalId: string | null; // MLB... quando mlUrl aponta para o Mercado Livre
  listedPriceCents: number | null;
}

const OFFER_LINK_RE = /href="(https:\/\/www\.pelando\.com\.br\/d\/([a-z0-9-]+))"[^>]*>([^<]{4,200})</gi;
// Link de saída para o Mercado Livre embutido na página de uma oferta (ex.: produto.mercadolivre.com.br/MLB-123...)
const ML_LINK_RE = /https:\/\/(?:produto\.)?(?:www\.)?mercadolivre\.com\.br\/[^\s"'<>]*MLB-?\d+[^\s"'<>]*/i;
const PRICE_RE = /R\$\s?([\d.]+)(?:,(\d{2}))?/;

function centsFromBr(intPart: string, decPart?: string): number {
  const reais = Number(intPart.replace(/\./g, ""));
  const centavos = decPart ? Number(decPart) : 0;
  return reais * 100 + centavos;
}

/** Lê a página de LISTA de uma categoria (ex.: Tecnologia) e devolve os links de cada oferta encontrada. */
export function extractOfferLinks(listingHtml: string): Array<{ sourceUrl: string; sourceRef: string; title: string }> {
  const seen = new Set<string>();
  const out: Array<{ sourceUrl: string; sourceRef: string; title: string }> = [];
  for (const m of listingHtml.matchAll(OFFER_LINK_RE)) {
    const [, sourceUrl, sourceRef, titleRaw] = m;
    if (!sourceUrl || !sourceRef || seen.has(sourceRef)) continue;
    seen.add(sourceRef);
    const title = titleRaw!.replace(/\s+/g, " ").trim();
    if (title.length < 4) continue;
    out.push({ sourceUrl, sourceRef, title });
  }
  return out;
}

/** Lê a página de UMA oferta (/d/slug) e extrai o link de saída pro ML e o preço mostrado, se houver. */
export function extractOfferDetail(offerHtml: string): { mlUrl: string | null; externalId: string | null; listedPriceCents: number | null } {
  const mlMatch = ML_LINK_RE.exec(offerHtml);
  const mlUrl = mlMatch ? mlMatch[0] : null;
  const ref = mlUrl ? extractProductRef(mlUrl) : null;
  const priceMatch = PRICE_RE.exec(offerHtml);
  const listedPriceCents = priceMatch ? centsFromBr(priceMatch[1]!, priceMatch[2]) : null;
  return { mlUrl, externalId: ref && ref.marketplace === "mercadolivre" ? ref.externalId : null, listedPriceCents };
}
