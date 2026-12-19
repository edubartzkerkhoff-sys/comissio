import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Card, EmptyState, ErrorBox, Loading, PageHeader } from "@/components/ui";
import { loadReportData } from "@/lib/data-affiliate";
import { formatBRL } from "@/lib/money";
import { buildReport, periodStart } from "@/lib/report";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/relatorios")({ component: ReportsPage });

const PERIODS: Array<{ label: string; days: number | null }> = [
  { label: "7 dias", days: 7 },
  { label: "30 dias", days: 30 },
  { label: "90 dias", days: 90 },
  { label: "Tudo", days: null },
];

function ReportsPage() {
  const { data, error, loading } = useAsync(loadReportData);
  const [days, setDays] = useState<number | null>(30);
  const report = useMemo(() => (data ? buildReport(data.sales, data.clicks, periodStart(days)) : null), [data, days]);

  return (
    <>
      <PageHeader title="Relatórios" subtitle="Calculados só com o que foi lançado ou importado. Valores em revisão, aprovados e pagos nunca são somados entre si." />
      <div className="mb-4 flex flex-wrap gap-2">
        {PERIODS.map((p) => (
          <button
            key={p.label}
            onClick={() => setDays(p.days)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${days === p.days ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white text-slate-700"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {report && report.orders === 0 && report.clicks === 0 && report.ordersLost === 0 ? (
        <EmptyState title="Sem dados neste período">Lance vendas em “Comissões” e cliques do dia em “Links de afiliados”.</EmptyState>
      ) : null}
      {report && (report.orders > 0 || report.clicks > 0 || report.ordersLost > 0) ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Cliques informados" value={String(report.clicks)} />
            <Stat label="Pedidos (que ainda contam)" value={String(report.orders)} />
            <Stat label="Pedidos / cliques" value={report.ordersPerClickPct === null ? "—" : `${String(report.ordersPerClickPct).replace(".", ",")}%`} hint="Taxa aproximada: clique não é venda." />
            <Stat label="Recusados/cancelados" value={String(report.ordersLost)} />
            <Stat label="Em revisão" value={formatBRL(report.pendingCents)} />
            <Stat label="Aprovada (a receber)" value={formatBRL(report.approvedCents)} />
            <Stat label="Paga (receita realizada)" value={formatBRL(report.paidCents)} />
            <Stat label="Perdida (recusada/cancelada)" value={formatBRL(report.lostCents)} />
          </div>

          <h2 className="mb-2 mt-8 text-sm font-semibold text-slate-900">Por mês</h2>
          <Card className="overflow-x-auto p-0">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <tr><th className="px-4 py-2">Mês</th><th className="px-4 py-2 text-right">Cliques</th><th className="px-4 py-2 text-right">Pedidos</th><th className="px-4 py-2 text-right">Em revisão</th><th className="px-4 py-2 text-right">Aprovada</th><th className="px-4 py-2 text-right">Paga</th></tr>
              </thead>
              <tbody>
                {report.byMonth.map((m) => (
                  <tr key={m.month} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2">{m.month.slice(5)}/{m.month.slice(0, 4)}</td>
                    <td className="px-4 py-2 text-right">{m.clicks}</td>
                    <td className="px-4 py-2 text-right">{m.orders}</td>
                    <td className="px-4 py-2 text-right">{formatBRL(m.commissionPendingCents)}</td>
                    <td className="px-4 py-2 text-right">{formatBRL(m.commissionApprovedCents)}</td>
                    <td className="px-4 py-2 text-right">{formatBRL(m.commissionPaidCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <h2 className="mb-2 mt-8 text-sm font-semibold text-slate-900">Por produto</h2>
          <Card className="overflow-x-auto p-0">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <tr><th className="px-4 py-2">Produto</th><th className="px-4 py-2 text-right">Cliques</th><th className="px-4 py-2 text-right">Pedidos</th><th className="px-4 py-2 text-right">A receber/em revisão</th><th className="px-4 py-2 text-right">Paga</th></tr>
              </thead>
              <tbody>
                {report.byProduct.map((l) => (
                  <tr key={l.productId ?? "sem"} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2">{l.productId ? (data?.productTitles.get(l.productId) ?? "Produto removido") : "Sem produto vinculado"}</td>
                    <td className="px-4 py-2 text-right">{l.clicks}</td>
                    <td className="px-4 py-2 text-right">{l.orders}</td>
                    <td className="px-4 py-2 text-right">{formatBRL(l.commissionOpenCents)}</td>
                    <td className="px-4 py-2 text-right">{formatBRL(l.commissionPaidCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <p className="mt-3 text-xs text-slate-500">Pedidos sem “ID do anúncio” no relatório importado aparecem em “Sem produto vinculado”. Por canal só será possível quando o painel permitir identificar a origem.</p>
        </>
      ) : null}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
      {hint ? <p className="mt-1 text-xs text-slate-400">{hint}</p> : null}
    </div>
  );
}
