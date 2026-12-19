import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader } from "@/components/ui";
import { listPendingOffers, setOfferStatus, type PendingOffer } from "@/lib/data";
import { flagLabel } from "@/lib/evaluation";
import { friendlyError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/aprovacao")({ component: ApprovalPage });

function scoreTone(score: number | null): "green" | "blue" | "amber" | "slate" {
  if (score === null) return "slate";
  if (score >= 75) return "green";
  if (score >= 60) return "blue";
  if (score >= 40) return "amber";
  return "slate";
}

function ApprovalPage() {
  const { data, error, loading, reload } = useAsync<PendingOffer[]>(listPendingOffers);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function act(id: string, status: "approved" | "rejected" | "discarded") {
    setActionError(null);
    setBusy(true);
    try {
      await setOfferStatus(id, status);
      reload();
    } catch (e) {
      setActionError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Central de aprovação"
        subtitle="Ofertas pontuadas aguardando a sua decisão. Nada é publicado sem a sua aprovação."
      />
      {actionError ? <div className="mb-4"><ErrorBox message={actionError} /></div> : null}
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} /> : null}

      {data && data.length === 0 ? (
        <EmptyState title="Nenhuma oferta aguardando aprovação">
          Cadastre produtos em “Produtos” e use “Avaliar oferta”: as que atingirem a pontuação mínima (60) aparecem aqui. O garimpo automático ainda não está conectado.
        </EmptyState>
      ) : null}

      <div className="space-y-3">
        {data?.map((o) => (
          <Card key={o.id}>
            <div className="flex flex-wrap items-center gap-4">
              {o.product?.image_url ? (
                <img src={o.product.image_url} alt="" className="h-20 w-20 rounded-lg border border-slate-200 object-contain" />
              ) : (
                <div className="h-20 w-20 rounded-lg bg-slate-100" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900">{o.product?.title ?? "Produto não encontrado"}</p>
                <p className="mt-1 text-sm text-slate-600">
                  {formatBRL(o.price_cents)}
                  {o.verified_discount_pct !== null ? ` · desconto comprovado de ${o.verified_discount_pct}%` : " · sem desconto comprovado"}
                </p>
                {o.flags.length ? <p className="mt-1 text-xs text-slate-500">{o.flags.map(flagLabel).join(" · ")}</p> : null}
                <div className="mt-2">
                  <Badge tone={scoreTone(o.latest_score)}>
                    {o.latest_score === null ? "Sem pontuação" : `Pontuação ${o.latest_score}/100`}
                  </Badge>
                </div>
              </div>
              <div className="flex gap-2">
                <Button disabled={busy} onClick={() => act(o.id, "approved")}>
                  Aprovar
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => act(o.id, "rejected")}>
                  Rejeitar
                </Button>
                <Button variant="danger" disabled={busy} onClick={() => act(o.id, "discarded")}>
                  Descartar
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
