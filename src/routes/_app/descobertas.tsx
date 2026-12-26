import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button, Card, EmptyState, ErrorBox, Loading, PageHeader, inputClass } from "@/components/ui";
import {
  addDiscoverySource,
  listDiscoveryLeads,
  listDiscoverySources,
  removeDiscoverySource,
  toggleDiscoverySource,
  updateDiscoveryLead,
  type DiscoveryLead,
  type DiscoverySource,
} from "@/lib/data-affiliate";
import { friendlyError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/descobertas")({ component: DiscoveriesPage });

function DiscoverySourcesCard() {
  const { user } = Route.useRouteContext();
  const sources = useAsync<DiscoverySource[]>(listDiscoverySources);
  const [label, setLabel] = useState("");
  const [listingUrl, setListingUrl] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    if (!label.trim() || !listingUrl.trim()) {
      setError("Preencha um nome (ex.: Casa) e o link da categoria do Pelando.");
      return;
    }
    if (!window.confirm(`Ligar a descoberta automática para "${label}"? O Comissio vai ler, algumas vezes por dia, essa página pública do Pelando e sugerir candidatos cujo link aponte para o Mercado Livre. Nada é publicado sozinho — você sempre revisa antes.`)) {
      return;
    }
    setBusyId("new");
    setError(null);
    try {
      await addDiscoverySource(user.id, { label: label.trim(), listingUrl: listingUrl.trim() });
      setLabel("");
      setListingUrl("");
      sources.reload();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusyId(null);
    }
  }

  async function toggle(s: DiscoverySource) {
    setBusyId(s.id);
    setError(null);
    try {
      await toggleDiscoverySource(s.id, !s.enabled);
      sources.reload();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(s: DiscoverySource) {
    if (!window.confirm(`Remover "${s.label}" da descoberta automática?`)) return;
    setBusyId(s.id);
    setError(null);
    try {
      await removeDiscoverySource(s.id);
      sources.reload();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusyId(null);
    }
  }

  if (sources.loading) return <Loading />;

  return (
    <Card>
      <p className="font-medium text-slate-900">Categorias acompanhadas (Pelando)</p>
      <p className="text-sm text-slate-500">Cada categoria é lida algumas vezes por dia, só páginas públicas. Adicione quantas quiser — tecnologia, casa, moda, brinquedos...</p>
      {sources.data && sources.data.length > 0 ? (
        <div className="mt-3 space-y-2">
          {sources.data.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-2">
              <div className="min-w-0">
                <p className="font-medium text-slate-800">{s.label}</p>
                <p className="truncate text-xs text-slate-500">{s.listingUrl}</p>
              </div>
              <div className="flex gap-2">
                <Button variant={s.enabled ? "secondary" : "primary"} disabled={busyId === s.id} onClick={() => toggle(s)}>
                  {s.enabled ? "Desligar" : "Ligar"}
                </Button>
                <Button variant="secondary" disabled={busyId === s.id} onClick={() => remove(s)}>Remover</Button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-200 pt-3">
        <div>
          <label className="text-sm text-slate-600">Nome</label>
          <input className={inputClass} placeholder="ex.: Casa" value={label} onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div className="flex-1">
          <label className="text-sm text-slate-600">Link da categoria no Pelando (pelando.com.br/c/...)</label>
          <input className={inputClass} placeholder="https://www.pelando.com.br/c/..." value={listingUrl} onChange={(e) => setListingUrl(e.target.value)} />
        </div>
        <Button disabled={busyId === "new"} onClick={add}>Adicionar</Button>
      </div>
      {error ? <ErrorBox message={error} /> : null}
    </Card>
  );
}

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
      <div className="mb-4">
        <DiscoverySourcesCard />
      </div>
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
