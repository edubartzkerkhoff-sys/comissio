export const COMPONENT_LABELS: Record<string, string> = {
  discount: "Desconto comprovado",
  priceHistory: "Histórico de preço",
  popularity: "Popularidade",
  rating: "Avaliações",
  commission: "Comissão",
  category: "Prioridade da categoria",
  dataQuality: "Qualidade dos dados",
  competition: "Concorrência",
  price: "Faixa de preço",
};

export interface ApprovalOfferLite {
  id: string;
  price_cents: number;
  productPriceCents: number | null;
  verified_discount_pct: number | null;
  latest_score: number | null;
  created_at: string;
}

/** O preço do produto mudou depois da avaliação: aprovar agora seria decidir sobre um número velho. */
export const isStaleOffer = (o: Pick<ApprovalOfferLite, "price_cents" | "productPriceCents">): boolean =>
  o.productPriceCents !== null && o.productPriceCents !== o.price_cents;

export type SortKey = "score" | "discount" | "newest";

export function sortOffers<T extends ApprovalOfferLite>(offers: T[], key: SortKey): T[] {
  const by = {
    score: (a: T, b: T) => (b.latest_score ?? -1) - (a.latest_score ?? -1),
    discount: (a: T, b: T) => (b.verified_discount_pct ?? -1) - (a.verified_discount_pct ?? -1) || (b.latest_score ?? -1) - (a.latest_score ?? -1),
    newest: (a: T, b: T) => b.created_at.localeCompare(a.created_at),
  }[key];
  return [...offers].sort(by);
}

export function selectable<T extends ApprovalOfferLite>(offers: T[]): T[] {
  return offers.filter((o) => !isStaleOffer(o));
}

/** Resumo para o aviso antes de aprovar em lote. */
export function summarizeSelection(offers: ApprovalOfferLite[], ids: Set<string>) {
  const chosen = offers.filter((o) => ids.has(o.id));
  return { count: chosen.length, withoutProof: chosen.filter((o) => o.verified_discount_pct === null).length };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

export interface Spark {
  points: string; // "x,y x,y ..."
  medianY: number | null;
  last: { x: number; y: number } | null;
}

/** Converte observações em coordenadas de um gráfico SVG (w × h, com margem). Eixo Y sempre cobre mediana e preço atual. */
export function sparkline(history: Array<{ t: number; p: number }>, currentCents: number, w: number, h: number, pad = 6): Spark {
  if (history.length === 0) return { points: "", medianY: null, last: null };
  const sorted = [...history].sort((a, b) => a.t - b.t);
  const med = median(sorted.map((x) => x.p));
  const prices = [...sorted.map((x) => x.p), currentCents, ...(med === null ? [] : [med])];
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  const t0 = (sorted[0] as { t: number }).t;
  const t1 = (sorted[sorted.length - 1] as { t: number }).t;
  const X = (t: number) => (t1 === t0 ? w / 2 : pad + ((t - t0) / (t1 - t0)) * (w - 2 * pad));
  const Y = (p: number) => (hi === lo ? h / 2 : pad + (1 - (p - lo) / (hi - lo)) * (h - 2 * pad));
  const r = (n: number) => Math.round(n * 10) / 10;
  const pts = sorted.map((x) => `${r(X(x.t))},${r(Y(x.p))}`);
  const lastPt = sorted[sorted.length - 1] as { t: number; p: number };
  return { points: pts.join(" "), medianY: med === null ? null : r(Y(med)), last: { x: r(X(lastPt.t)), y: r(Y(lastPt.p)) } };
}
