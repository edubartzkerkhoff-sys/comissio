import type { ParsedProductRow } from "./import-products";
import { extractMlItemId } from "./ml-url";
import { parseBRLToCents } from "./money";
import { slugify } from "./slug";

export interface BulkRow extends ParsedProductRow {
  /** true quando o título foi tirado do próprio link (confira antes de registrar). */
  titleFromLink: boolean;
}

export interface BulkResult {
  rows: BulkRow[];
  errors: Array<{ line: number; message: string }>;
}

const URL_RE = /https?:\/\/[^\s;|]+/i;
const PRICE_END = /^(.*?)[\s;|]*(?:R\$\s*)?(\d[\d.]*(?:,\d{1,2})?)$/;
const PRICE_START = /^(?:R\$\s*)?(\d[\d.]*(?:,\d{1,2})?)[\s;|]+(.+)$/;

/** Tenta ler um título legível do endereço do anúncio (ex.: …/MLB-123-notebook-lenovo-slim-_JM). */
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
  if (words.length < 3) return null;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Lê várias linhas coladas de uma vez. Cada linha: link do anúncio, preço e (opcional) título,
 * separados por “;”, “|”, tabulação ou espaço. Exemplos:
 *   https://produto.mercadolivre.com.br/MLB-123456789-fone-bluetooth-_JM ; 89,90
 *   Fone Bluetooth X ; 89,90 ; https://produto.mercadolivre.com.br/MLB-123456789-x-_JM
 * Nada é buscado na internet: o preço e o título vêm do que você colou.
 */
export function parseBulkLines(text: string): BulkResult {
  const rows: BulkRow[] = [];
  const errors: BulkResult["errors"] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, idx) => {
    const line = idx + 1;
    const src = raw.trim();
    if (!src) return;
    const urlMatch = URL_RE.exec(src);
    const link = urlMatch ? urlMatch[0].replace(/[),.]+$/, "") : null;
    const rest = (urlMatch ? src.replace(urlMatch[0], " ") : src).trim();

    let title = "";
    let priceTxt = "";
    const fields = rest.split(/[;|\t]/).map((s) => s.trim()).filter(Boolean);
    if (fields.length >= 2) {
      const numeric = fields.filter((f) => parseBRLToCents(f) !== null);
      priceTxt = numeric[numeric.length - 1] ?? "";
      title = fields.filter((f) => f !== priceTxt).sort((a, b) => b.length - a.length)[0] ?? "";
    } else if (fields.length === 1) {
      const f = fields[0] as string;
      const end = PRICE_END.exec(f);
      const start = PRICE_START.exec(f);
      if (parseBRLToCents(f) !== null) priceTxt = f;
      else if (end && end[2]) {
        title = end[1] ?? "";
        priceTxt = end[2];
      } else if (start) {
        priceTxt = start[1] as string;
        title = start[2] as string;
      }
    }
    if (!priceTxt) return void errors.push({ line, message: "Não achei o preço. Escreva o preço atual, por exemplo 89,90." });
    const price = parseBRLToCents(priceTxt);
    if (price === null) return void errors.push({ line, message: `Preço inválido: “${priceTxt}”.` });

    if (link && !extractMlItemId(link)) {
      return void errors.push({ line, message: "Esse link não é de um anúncio (falta o código MLB). Link de afiliado ou encurtado não serve aqui; use o endereço do anúncio." });
    }
    let titleFromLink = false;
    if (!title && link) {
      const t = titleFromMlUrl(link);
      if (t) {
        title = t;
        titleFromLink = true;
      }
    }
    if (!title) return void errors.push({ line, message: "Sem título. Escreva o nome do produto na linha." });

    const externalId = (link && extractMlItemId(link)) || extractMlItemId(title) || `manual-${slugify(title)}`;
    if (seen.has(externalId)) return void errors.push({ line, message: "Produto repetido nesta lista (ignorado)." });
    seen.add(externalId);
    rows.push({
      line,
      externalId,
      title,
      priceCents: price,
      permalink: link,
      imageUrl: null,
      categoryName: null,
      ratingAverage: null,
      ratingCount: null,
      soldCount: null,
      listedOriginalPriceCents: null,
      available: true,
      titleFromLink,
    });
  });
  return { rows, errors };
}
