import { createFileRoute } from "@tanstack/react-router";
import { Card, ErrorBox, Loading, PageHeader } from "@/components/ui";
import { getOverview, type Overview } from "@/lib/data";
import { formatBRL } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/")({ component: OverviewPage });

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </Card>
  );
}

function OverviewPage() {
  const { data, error, loading } = useAsync<Overview>(getOverview);
  const n = (v: number) => v.toLocaleString("pt-BR");

  return (
    <>
      <PageHeader
        title="Visão geral"
        subtitle="Números reais do seu banco de dados. Estimativas nunca entram nos totais de comissão."
      />
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Kpi label="Produtos encontrados" value={n(data.products)} />
            <Kpi label="Ofertas analisadas" value={n(data.offersAnalyzed)} />
            <Kpi label="Ofertas aprovadas" value={n(data.offersApproved)} hint="Aprovadas, na fila ou já publicadas" />
            <Kpi label="Publicações realizadas" value={n(data.publicationsDone)} />
            <Kpi label="Cliques registrados" value={n(data.clicks)} hint="Lançados a partir do painel do afiliado" />
            <Kpi label="Vendas confirmadas" value={n(data.salesConfirmed)} />
            <Kpi label="Comissão pendente" value={formatBRL(data.commissionPendingCents)} hint="Em revisão no programa" />
            <Kpi label="Comissão aprovada" value={formatBRL(data.commissionApprovedCents)} hint="Validada, ainda não paga" />
            <Kpi label="Receita acumulada" value={formatBRL(data.revenuePaidCents)} hint="Somente comissões pagas" />
          </div>
          <Card className="mt-6">
            <h2 className="font-medium text-slate-900">Melhor categoria, canal e produto</h2>
            <p className="mt-1 text-sm text-slate-600">
              Aparecem aqui quando houver vendas confirmadas para comparar (Fase 5). Até lá, não há dados suficientes para
              apontar um melhor.
            </p>
          </Card>
        </>
      ) : null}
    </>
  );
}
