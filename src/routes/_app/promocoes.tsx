import { createFileRoute } from "@tanstack/react-router";
import { Badge, Card, EmptyState, ErrorBox, Loading, PageHeader } from "@/components/ui";
import { listOffers, type OfferRow } from "@/lib/data";
import { flagLabel } from "@/lib/evaluation";
import { formatBRL } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/promocoes")({ component: PromotionsPage });

const STATUS: Record<string, { label: string; tone: "green" | "amber" | "red" | "slate" | "blue" }> = {
  discovered: { label: "Descoberta", tone: "slate" },
  scored: { label: "Pontuada (abaixo do mínimo)", tone: "slate" },
  pending_approval: { label: "Aguardando aprovação", tone: "amber" },
  approved: { label: "Aprovada", tone: "green" },
  rejected: { label: "Rejeitada", tone: "red" },
  queued: { label: "Na fila", tone: "blue" },
  published: { label: "Publicada", tone: "green" },
};

function PromotionsPage() {
  const { data, error, loading } = useAsync<OfferRow[]>(listOffers);
  return (
    <>
      <PageHeader
        title="Promoções"
        subtitle="Ofertas avaliadas. O desconto só aparece como comprovado quando o histórico de preços do próprio Comissio sustenta; o preço “de” da página nunca é aceito sozinho."
      />
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {data && data.length === 0 ? (
        <EmptyState title="Nenhuma oferta avaliada ainda">Cadastre produtos em “Produtos” e use “Avaliar oferta”.</EmptyState>
      ) : null}
      <div className="space-y-3">
        {data?.map((o) => {
          const st = STATUS[o.status] ?? { label: o.status, tone: "slate" as const };
          return (
            <Card key={o.id}>
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">{o.product?.title ?? "Produto não encontrado"}</p>
                  <p className="mt-1 text-sm text-slate-600">
                    {formatBRL(o.price_cents)}
                    {o.verified_discount_pct !== null && o.reference_price_cents !== null
                      ? ` · ${o.verified_discount_pct}% abaixo da mediana histórica (${formatBRL(o.reference_price_cents)})`
                      : " · sem desconto comprovado"}
                  </p>
                  {o.flags.length ? <p className="mt-1 text-xs text-slate-500">{o.flags.map(flagLabel).join(" · ")}</p> : null}
                </div>
                <Badge tone={st.tone}>{st.label}</Badge>
                <Badge tone="blue">{o.latest_score === null ? "—" : `${o.latest_score}/100`}</Badge>
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
