import { extractMlItemId } from "./ml-url";

export type Marketplace = "mercadolivre" | "shopee";

export interface MarketplaceInfo {
  label: string;
  /** Valor gravado em affiliate_accounts.program */
  program: Marketplace;
  /** Onde o usuário gera o link de afiliado (sempre manual, no gerador oficial). */
  generator: string;
  /** Exemplo do código que identifica o produto, para mensagens de ajuda. */
  idHint: string;
}

export const MARKETPLACES: Record<Marketplace, MarketplaceInfo> = {
  mercadolivre: {
    label: "Mercado Livre",
    program: "mercadolivre",
    generator: "o gerador oficial de links do Mercado Livre (logado na sua conta de afiliado)",
    idHint: "código MLB…",
  },
  shopee: {
    label: "Shopee",
    program: "shopee",
    generator: "o gerador de links do Programa de Afiliados da Shopee (logado na sua conta de afiliado)",
    idHint: "endereço terminado em -i.NÚMERO.NÚMERO",
  },
};

export const MARKETPLACE_ORDER: Marketplace[] = ["mercadolivre", "shopee"];

export interface ProductRef {
  marketplace: Marketplace;
  externalId: string;
}

// Shopee: https://shopee.com.br/Nome-do-Produto-i.<loja>.<item>   ou   https://shopee.com.br/product/<loja>/<item>
const SHOPEE_I = /-i\.(\d{3,})\.(\d{3,})/;
const SHOPEE_PRODUCT = /\/product\/(\d{3,})\/(\d{3,})/;

/** Identifica marketplace e código do produto a partir de um link (ou texto que contenha o código). */
export function extractProductRef(text: string): ProductRef | null {
  const ml = extractMlItemId(text);
  if (ml) return { marketplace: "mercadolivre", externalId: ml };
  const m = SHOPEE_I.exec(text) ?? SHOPEE_PRODUCT.exec(text);
  if (m) return { marketplace: "shopee", externalId: `SHP-${m[1]}-${m[2]}` };
  return null;
}

/** Marketplace de um produto já cadastrado, pelo código; null para produtos digitados à mão sem código. */
export function marketplaceOfExternalId(id: string): Marketplace | null {
  if (/^MLB\d+$/i.test(id)) return "mercadolivre";
  if (/^SHP-\d+-\d+$/.test(id)) return "shopee";
  return null;
}

const cap = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** Título legível a partir do endereço do anúncio do Mercado Livre (…/MLB-123-nome-do-produto-_JM). */
export function titleFromMlUrl(url: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  let slug: string | null = null;
  const a = /MLB-?\d+-(.+?)-?_JM/i.exec(path);
  if (a) slug = a[1] as string;
  else {
    const b = /^\/([^/]+)\/p\/MLB/i.exec(path);
    if (b) slug = b[1] as string;
  }
  if (!slug) return null;
  const words = slug.replace(/[-_]+/g, " ").trim();
  return words.length < 3 ? null : cap(words);
}

/** Título legível a partir do endereço do anúncio da Shopee (…/Nome-do-Produto-i.123.456). */
export function titleFromShopeeUrl(url: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  const m = /^\/(.+?)-i\.\d+\.\d+/.exec(path);
  if (!m) return null;
  const words = (m[1] as string).replace(/[-_]+/g, " ").trim();
  return words.length < 3 ? null : cap(words);
}

export function titleFromProductUrl(url: string): string | null {
  return titleFromMlUrl(url) ?? titleFromShopeeUrl(url);
}
