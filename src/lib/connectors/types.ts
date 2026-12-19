/** Item de catálogo normalizado, independente da fonte. Valores monetários em centavos inteiros. */
export interface CatalogItem {
  externalId: string;
  title: string;
  priceCents: number;
  /** Preço “de” informado pela fonte: só informativo, nunca prova de desconto. */
  listedOriginalPriceCents: number | null;
  available: boolean;
  permalink: string | null;
  imageUrl: string | null;
  sellerName: string | null;
  soldCount: number | null;
  ratingAverage: number | null;
  ratingCount: number | null;
  categoryRef: string | null;
}

export interface CategoryRef {
  id: string;
  name: string;
}
