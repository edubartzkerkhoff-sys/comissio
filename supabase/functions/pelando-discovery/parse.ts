/**
 * Extração de candidatos a partir do HTML público do Pelando (leitura pública, sem login, respeitando
 * o robots.txt deles — confirmado em 2026-12-22: "User-agent: *  Allow: /", só bloqueia páginas de
 * conta do próprio usuário). Nunca publica nada: só gera "leads" para revisão manual.
 *
 * Confirmado em 2026-12-23 contra a página real https://www.pelando.com.br/c/tech-lover:
 *   - Link de cada oferta na listagem: href="/d/<slug>-<id-hex>" (relativo), id hex de 4 a 8 caracteres.
 *   - Dentro da página de UMA oferta, o botão "Ir para loja" NÃO é um link direto ao Mercado Livre: é um
 *     redirecionador da própria Pelando (`https://dpl.pelando.com.br/r/<jwt>?...`). O destino real (com o
 *     código MLB) vem dentro do payload do JWT, que é só base64url — não precisa validar assinatura,
 *     só decodificar para ler o campo com a URL de destino. Isso não é "burlar" nada: é ler um dado que o
 *     próprio navegador de qualquer visitante já recebe na página.
 *   - A página também mostra o rótulo "Vendido por <Loja>" (ex.: "Vendido por Mercado Livre") em texto puro,
 *     usado aqui só como pista auxiliar; a confirmação de verdade é o destino decodificado do redirect.
 *
 * ATENÇÃO: a estrutura exata do JSON dentro do JWT (nomes de campo) não foi confirmada ainda — o código
 * abaixo tenta alguns nomes comuns e, se não achar, varre todos os valores-string do objeto decodificado
 * procurando uma URL do Mercado Livre. Ajustar aqui no primeiro teste contra um token real.
 */
import { extractProductRef } from "../../../src/lib/marketplace.ts";

export interface Lead {
  sourceRef: string; // slug+id da oferta, ex.: "regua-5-tomadas-6-usb-c-carregamento-wireless-01b2d33f"
  sourceUrl: string; // https://www.pelando.com.br/d/<sourceRef>
  title: string;
  mlUrl: string | null;
  externalId: string | null; // MLB... quando mlUrl aponta para o Mercado Livre
  listedPriceCents: number | null;
}

const PELANDO_ORIGIN = "https://www.pelando.com.br";
// href="/d/<slug>-<id>" (relativo, como visto na página real) ou, por segurança, a forma absoluta também.
const OFFER_LINK_RE = /href="(?:https:\/\/www\.pelando\.com\.br)?(\/d\/([a-z0-9-]+))"[^>]*>([^<]{4,200})</gi;
// Link direto ao ML em texto puro (raro, mas mantido como caminho mais barato quando existir).
const ML_DIRECT_LINK_RE = /https:\/\/(?:produto\.)?(?:www\.)?mercadolivre\.com\.br\/[^\s"'<>]*MLB-?\d+[^\s"'<>]*/i;
// Redirecionador da própria Pelando: https://dpl.pelando.com.br/r/<jwt>?...
const PELANDO_REDIRECT_RE = /https:\/\/dpl\.pelando\.com\.br\/r\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)[^\s"'<>]*/;
const PRICE_RE = /R\$\s?([\d.]+)(?:,(\d{2}))?/;

function centsFromBr(intPart: string, decPart?: string): number {
  const reais = Number(intPart.replace(/\./g, ""));
  const centavos = decPart ? Number(decPart) : 0;
  return reais * 100 + centavos;
}

function base64UrlDecode(segment: string): string | null {
  try {
    const padded = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(segment.length + ((4 - (segment.length % 4)) % 4), "=");
    return atob(padded);
  } catch {
    return null;
  }
}

/** Lê o payload (2º segmento) de um JWT, sem verificar assinatura — só queremos ler o dado, não confiar nele. */
function decodeJwtPayload(jwt: string): unknown | null {
  const parts = jwt.split(".");
  if (parts.length < 2) return null;
  const json = base64UrlDecode(parts[1]!);
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** Varre um valor desconhecido (objeto decodificado do JWT) procurando a primeira string que pareça URL do ML. */
function findMlUrlInValue(value: unknown, depth = 0): string | null {
  if (depth > 4 || value == null) return null;
  if (typeof value === "string") {
    const m = ML_DIRECT_LINK_RE.exec(value) ?? /https?:\/\/[^\s"'<>]*mercadolivre\.com\.br[^\s"'<>]*/i.exec(value);
    return m ? m[0] : null;
  }
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = findMlUrlInValue(v, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) {
      const found = findMlUrlInValue(v, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/** Lê a página de LISTA de uma categoria (ex.: /c/tech-lover) e devolve os links de cada oferta encontrada. */
export function extractOfferLinks(listingHtml: string): Array<{ sourceUrl: string; sourceRef: string; title: string }> {
  const seen = new Set<string>();
  const out: Array<{ sourceUrl: string; sourceRef: string; title: string }> = [];
  for (const m of listingHtml.matchAll(OFFER_LINK_RE)) {
    const [, path, sourceRef, titleRaw] = m;
    if (!path || !sourceRef || seen.has(sourceRef)) continue;
    seen.add(sourceRef);
    const title = titleRaw!.replace(/\s+/g, " ").trim();
    if (title.length < 4) continue;
    out.push({ sourceUrl: PELANDO_ORIGIN + path, sourceRef, title });
  }
  return out;
}

/**
 * Lê a página de UMA oferta (/d/slug-id) e extrai o link de saída pro ML e o preço mostrado, se houver.
 * Tenta, nesta ordem: (1) link direto em texto puro, (2) redirecionador da Pelando com JWT decodificado.
 */
export function extractOfferDetail(offerHtml: string): { mlUrl: string | null; externalId: string | null; listedPriceCents: number | null } {
  let mlUrl: string | null = null;
  const direct = ML_DIRECT_LINK_RE.exec(offerHtml);
  if (direct) {
    mlUrl = direct[0];
  } else {
    const redirect = PELANDO_REDIRECT_RE.exec(offerHtml);
    if (redirect) {
      const payload = decodeJwtPayload(redirect[1]!);
      mlUrl = payload ? findMlUrlInValue(payload) : null;
    }
  }
  const ref = mlUrl ? extractProductRef(mlUrl) : null;
  const priceMatch = PRICE_RE.exec(offerHtml);
  const listedPriceCents = priceMatch ? centsFromBr(priceMatch[1]!, priceMatch[2]) : null;
  return { mlUrl, externalId: ref && ref.marketplace === "mercadolivre" ? ref.externalId : null, listedPriceCents };
}
