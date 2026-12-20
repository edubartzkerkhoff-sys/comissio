import { findColumn } from "./csv";
import { extractProductRef } from "./marketplace";
import { parseBRLToCents } from "./money";
import { slugify } from "./slug";

export interface ParsedProductRow {
  line: number;
  externalId: string;
  title: string;
  priceCents: number;
  permalink: string | null;
  imageUrl: string | null;
  categoryName: string | null;
  ratingAverage: number | null;
  ratingCount: number | null;
  soldCount: number | null;
  listedOriginalPriceCents: number | null;
  available: boolean;
}

export interface ProductImportResult {
  rows: ParsedProductRow[];
  errors: Array<{ line: number; message: string }>;
  missingColumns: string[];
}

const intOrNull = (s: string): number | null => {
  const t = s.replace(/\./g, "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 0 ? n : NaN;
};

/** Lê a planilha de produtos. Cabeçalhos aceitos (pt/en): titulo, preco, link, categoria, nota, avaliacoes, vendidos, imagem, preco de, disponivel. */
export function parseProductRows(table: string[][]): ProductImportResult {
  const [headers, ...data] = table;
  if (!headers) return { rows: [], errors: [], missingColumns: ["titulo", "preco"] };
  const col = {
    title: findColumn(headers, ["titulo", "title", "nome", "produto"]),
    price: findColumn(headers, ["preco", "price", "valor"]),
    link: findColumn(headers, ["link", "url", "permalink"]),
    category: findColumn(headers, ["categoria", "category"]),
    rating: findColumn(headers, ["nota", "rating", "avaliacao media"]),
    ratingCount: findColumn(headers, ["avaliacoes", "qtd avaliacoes", "reviews", "rating count"]),
    sold: findColumn(headers, ["vendidos", "vendas", "sold"]),
    image: findColumn(headers, ["imagem", "image", "foto"]),
    listed: findColumn(headers, ["preco de", "preco original", "original price"]),
    available: findColumn(headers, ["disponivel", "available", "estoque"]),
  };
  const missingColumns = [col.title < 0 ? "titulo" : "", col.price < 0 ? "preco" : ""].filter(Boolean);
  if (missingColumns.length) return { rows: [], errors: [], missingColumns };

  const rows: ParsedProductRow[] = [];
  const errors: Array<{ line: number; message: string }> = [];
  const seen = new Set<string>();
  data.forEach((r, idx) => {
    const line = idx + 2;
    const cell = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const title = cell(col.title);
    if (!title) return void errors.push({ line, message: "Título vazio." });
    const price = parseBRLToCents(cell(col.price));
    if (price === null) return void errors.push({ line, message: `Preço inválido: “${cell(col.price)}”.` });
    let listed: number | null = null;
    if (cell(col.listed)) {
      listed = parseBRLToCents(cell(col.listed));
      if (listed === null) return void errors.push({ line, message: "Preço “de” inválido." });
    }
    const ratingTxt = cell(col.rating).replace(",", ".");
    const rating = ratingTxt ? Number(ratingTxt) : null;
    if (rating !== null && !(rating >= 0 && rating <= 5)) return void errors.push({ line, message: "Nota fora de 0–5." });
    const ratingCount = intOrNull(cell(col.ratingCount));
    const sold = intOrNull(cell(col.sold));
    if (Number.isNaN(ratingCount) || Number.isNaN(sold)) return void errors.push({ line, message: "Quantidade inválida." });
    const link = cell(col.link);
    const externalId = extractProductRef(link)?.externalId ?? extractProductRef(title)?.externalId ?? `manual-${slugify(title)}`;
    if (seen.has(externalId)) return void errors.push({ line, message: "Produto repetido na planilha (ignorado)." });
    seen.add(externalId);
    const av = cell(col.available).toLowerCase();
    rows.push({
      line,
      externalId,
      title,
      priceCents: price,
      permalink: link || null,
      imageUrl: cell(col.image) || null,
      categoryName: cell(col.category) || null,
      ratingAverage: rating,
      ratingCount,
      soldCount: sold,
      listedOriginalPriceCents: listed,
      available: !["nao", "não", "n", "0", "false", "indisponivel", "indisponível"].includes(av),
    });
  });
  return { rows, errors, missingColumns: [] };
}
