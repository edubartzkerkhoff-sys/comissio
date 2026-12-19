import { describe, expect, it } from "vitest";
import { buildReport, periodStart } from "../src/lib/report";

const sale = (o: Partial<Parameters<typeof buildReport>[0][number]> = {}) => ({
  occurred_at: "2026-12-10T15:00:00Z", status: "confirmed", product_id: "p1", commission_cents: 1000, commission_status: "approved", ...o,
});

describe("buildReport", () => {
  it("separa comissões por status e não soma recusadas/canceladas na receita", () => {
    const r = buildReport(
      [sale({ commission_status: "pending" }), sale({ commission_cents: 2000 }), sale({ commission_cents: 3000, commission_status: "paid" }), sale({ status: "rejected", commission_cents: 500, commission_status: "rejected" })],
      [], null);
    expect([r.pendingCents, r.approvedCents, r.paidCents, r.lostCents]).toEqual([1000, 2000, 3000, 500]);
    expect(r.orders).toBe(3);
    expect(r.ordersLost).toBe(1);
  });
  it("taxa pedidos/cliques só existe com cliques", () => {
    expect(buildReport([sale()], [], null).ordersPerClickPct).toBeNull();
    const r = buildReport([sale(), sale()], [{ stat_date: "2026-12-10", click_count: 40, product_id: "p1" }], null);
    expect(r.ordersPerClickPct).toBe(5);
  });
  it("filtra por período", () => {
    const old = sale({ occurred_at: "2026-01-01T00:00:00Z" });
    const since = periodStart(30, new Date("2026-12-19T12:00:00Z"));
    const r = buildReport([old, sale()], [{ stat_date: "2026-01-02", click_count: 99, product_id: null }], since);
    expect(r.orders).toBe(1);
    expect(r.clicks).toBe(0);
  });
  it("agrupa por produto e por mês (Brasília)", () => {
    const r = buildReport(
      [sale(), sale({ product_id: "p2", commission_cents: 5000 }), sale({ occurred_at: "2026-12-01T01:00:00Z" })],
      [], null);
    expect(r.byProduct[0]?.productId).toBe("p2");
    // 01/12 01:00Z = 30/11 22:00 em Brasília
    expect(r.byMonth.map((m) => m.month)).toEqual(["2026-12", "2026-11"]);
  });
});
