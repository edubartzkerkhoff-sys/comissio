import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button, Card, EmptyState, ErrorBox, Loading, PageHeader, inputClass } from "@/components/ui";
import {
  getDiscoverySettings,
  listDiscoveryLeads,
  saveDiscoverySettings,
  updateDiscoveryLead,
  type DiscoveryLead,
  type DiscoverySettings,
} from "@/lib/data-affiliate";
import { friendlyError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/descobertas")({ component: DiscoveriesPage });

const DEFAULT_LISTING_URL = "https://www.pelando.com.br/c/tech-lover";

function DiscoverySettingsCard() {
  const { user } = Route.useRouteContext();
  const settings = useAsync<DiscoverySettings | null>(getDiscoverySettings);
  const [enabled, setEnabled] = useState(false);
  const [listingUrl, setListingUrl] = useState(DEFAULT_LISTING_URL);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settings.data) {
      setEnabled(settings.data.enabled);
      setListingUrl(settings.data.listingUrl);
    }
  }, [settings.data]);

  async function toggle(next: boolean) {
    if (next && !window.confirm("Ligar a descoberta automática? O Comissio vai ler, algumas vezes por dia, a página pública do Pelando abaixo e sugerir candidatos cujo link aponte para o Mercado Livre. Nada é publicado sozinho — você sempre revisa antes.")) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await saveDiscoverySettings(user.id, { enabled: next, listingUrl });
      setEnabled(next);
      settings.reload();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveUrl() {
    setBusy(true);
    setError(null);
    try {
      await saveDiscoverySettings(user.id, { enabled, listingUrl });
      settings.reload();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (settings.loading) return <Loading />;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium text-slate-900">Descoberta automática (Pelando)</p>
          <p className="text-sm text-slate-500">{enabled ? "Ligada" : "Desligada"} — lê só páginas públicas, algumas vezes por dia.</p>
        </div>
        <Button variant={enabled ? "secondary" : "primary"} disabled={busy} onClick={() => toggle(!enabled)}>
          {enabled ? "Desligar" : "Ligar"}
        </Button>
      </div>
      <div className="mt-3">
        <label className="text-sm text-slate-600">Página de categoria do Pelando</label>
        <div className="mt-1 flex gap-2">
          <input className={inputClass} value={listingUrl} onChange={(e) => setListingUrl(e.target.value)} />
          <Button variant="secondary" disabled={busy} onClick={saveUrl}>Salvar</Button>
        </div>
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
        <DiscoverySettingsCard />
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
