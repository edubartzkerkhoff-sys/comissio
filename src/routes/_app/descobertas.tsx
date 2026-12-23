import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button, Card, EmptyState, ErrorBox, Loading, PageHeader } from "@/components/ui";
import { listDiscoveryLeads, updateDiscoveryLead, type DiscoveryLead } from "@/lib/data-affiliate";
import { formatBRL } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/descobertas")({ component: DiscoveriesPage });

function DiscoveriesPage() {
  const leads = useAsync<DiscoveryLead[]>(listDiscoveryLeads);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function act(id: string, status: "dismissed" | "captured") {
    setBusyId(id);
    try {
      await updateDiscoveryLead(id, status);
      leads.reload();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Descobertas"
        subtitle="Candidatos achados em fontes públicas (hoje: Pelando). São só indicações — nada aqui vira oferta sozinho. Abra o link do Mercado Livre, confira o preço e capture com o favorito, do jeito de sempre."
      />
      {leads.loading ? <Loading /> : null}
      {leads.error ? <ErrorBox message={leads.error} /> : null}
      {leads.data && leads.data.length === 0 ? (
        <EmptyState title="Nenhum candidato novo">Quando a descoberta automática encontrar algo, aparece aqui.</EmptyState>
      ) : null}
      <div className="space-y-3">
        {(leads.data ?? []).map((l) => (
          <Card key={l.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900">{l.title}</p>
                <p className="text-sm text-slate-500">
                  {l.listedPriceCents !== null ? `Preço visto: ${formatBRL(l.listedPriceCents)} (não conferido)` : "Sem preço informado"}
                  {" · "}
                  <a href={l.sourceUrl} target="_blank" rel="noreferrer" className="underline">ver no Pelando</a>
                </p>
              </div>
              <div className="flex gap-2">
                {l.mlUrl ? (
                  <a href={l.mlUrl} target="_blank" rel="noreferrer">
                    <Button disabled={busyId === l.id} onClick={() => act(l.id, "captured")}>Abrir no Mercado Livre</Button>
                  </a>
                ) : (
                  <span className="text-xs text-slate-500">Sem link do Mercado Livre identificado</span>
                )}
                <Button variant="secondary" disabled={busyId === l.id} onClick={() => act(l.id, "dismissed")}>Dispensar</Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
