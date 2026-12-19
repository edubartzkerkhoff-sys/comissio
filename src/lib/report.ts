export interface ReportSale {
  occurred_at: string;
  status: string;
  product_id: string | null;
  commission_cents: number;
  commission_status: string | null;
}
export interface ReportClick {
  stat_date: string; // yyyy-mm-dd
  click_count: number;
  product_id: string | null;
}

export interface ProductLine {
  productId: string | null;
  clicks: number;
  orders: number;
  commissionOpenCents: number; // em revisão + aprovada (ainda não paga)
  commissionPaidCents: number;
}
export interface MonthLine {
  month: string; // yyyy-mm
  clicks: number;
  orders: number;
  commissionPaidCents: number;
  commissionApprovedCents: number;
  commissionPendingCents: number;
}
export interface Report {
  clicks: number;
  orders: number; // pedidos que ainda contam (exclui recusadas, canceladas e devolvidas)
  ordersLost: number;
  /** pedidos / cliques, só quando há cliques registrados. Clique não é venda: é uma taxa aproximada. */
  ordersPerClickPct: number | null;
  pendingCents: number;
  approvedCents: number;
  paidCents: number;
  lostCents: number;
  byProduct: ProductLine[];
  byMonth: MonthLine[];
}

const LOST = new Set(["rejected", "cancelled", "returned"]);

export function periodStart(days: number | null, now: Date = new Date()): string | null {
  return days === null ? null : new Date(now.getTime() - days * 86_400_000).toISOString();
}

/** Consolida vendas e cliques do período. Valores sempre em centavos; cada status de comissão fica separado. */
export function buildReport(sales: ReportSale[], clicks: ReportClick[], sinceIso: string | null): Report {
  const since = sinceIso ? Date.parse(sinceIso) : -Infinity;
  const sinceDay = sinceIso ? sinceIso.slice(0, 10) : "";
  const ss = sales.filter((s) => Date.parse(s.occurred_at) >= since);
  const cs = clicks.filter((c) => !sinceDay || c.stat_date >= sinceDay);

  const r: Report = { clicks: 0, orders: 0, ordersLost: 0, ordersPerClickPct: null, pendingCents: 0, approvedCents: 0, paidCents: 0, lostCents: 0, byProduct: [], byMonth: [] };
  const prod = new Map<string | null, ProductLine>();
  const month = new Map<string, MonthLine>();
  const pl = (id: string | null) => {
    let l = prod.get(id);
    if (!l) prod.set(id, (l = { productId: id, clicks: 0, orders: 0, commissionOpenCents: 0, commissionPaidCents: 0 }));
    return l;
  };
  const ml = (m: string) => {
    let l = month.get(m);
    if (!l) month.set(m, (l = { month: m, clicks: 0, orders: 0, commissionPaidCents: 0, commissionApprovedCents: 0, commissionPendingCents: 0 }));
    return l;
  };

  for (const c of cs) {
    r.clicks += c.click_count;
    pl(c.product_id).clicks += c.click_count;
    ml(c.stat_date.slice(0, 7)).clicks += c.click_count;
  }
  for (const s of ss) {
    const lost = LOST.has(s.status);
    const m = ml(new Date(Date.parse(s.occurred_at) - 3 * 3600_000).toISOString().slice(0, 7)); // mês em Brasília
    const p = pl(s.product_id);
    if (lost) r.ordersLost += 1;
    else {
      r.orders += 1;
      p.orders += 1;
      m.orders += 1;
    }
    const amt = s.commission_cents;
    switch (s.commission_status) {
      case "pending":
        r.pendingCents += amt; p.commissionOpenCents += amt; m.commissionPendingCents += amt; break;
      case "approved":
        r.approvedCents += amt; p.commissionOpenCents += amt; m.commissionApprovedCents += amt; break;
      case "paid":
        r.paidCents += amt; p.commissionPaidCents += amt; m.commissionPaidCents += amt; break;
      case "rejected":
      case "cancelled":
        r.lostCents += amt; break;
      default:
        break;
    }
  }
  r.ordersPerClickPct = r.clicks > 0 ? Math.round((r.orders / r.clicks) * 1000) / 10 : null;
  r.byProduct = [...prod.values()].filter((l) => l.clicks || l.orders).sort((a, b) => b.commissionPaidCents + b.commissionOpenCents - (a.commissionPaidCents + a.commissionOpenCents) || b.orders - a.orders);
  r.byMonth = [...month.values()].sort((a, b) => b.month.localeCompare(a.month));
  return r;
}
