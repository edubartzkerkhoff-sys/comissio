import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader, inputClass } from "@/components/ui";
import { checkAffiliateUrl } from "@/lib/affiliate-url";
import { MARKETPLACES, MARKETPLACE_ORDER, type Marketplace } from "@/lib/marketplace";
import { MarketplaceBadge } from "@/components/marketplace-badge";
import {
  addAffiliateLink,
  listAffiliateAccounts,
  listLinkQueue,
  saveAffiliateAccount,
  saveDailyClicks,
  setLinkStatus,
  type AffiliateAccount,
  type LinkQueueItem,
} from "@/lib/data-affiliate";
import { friendlyError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/links")({ component: LinksPage });

function LinksPage() {
  const accounts = useAsync<Record<Marketplace, AffiliateAccount | null>>(listAffiliateAccounts);
  const queue = useAsync<LinkQueueItem[]>(listLinkQueue);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <PageHeader
        title="Links de afiliados"
        subtitle="Ofertas aprovadas que precisam do seu link. Gere o link no gerador oficial da loja do produto (logado na sua conta de afiliado) e cole aqui, sem alterar."
      />
      {error ? <div className="mb-4"><ErrorBox message={error} /></div> : null}
      <div className="space-y-3">
        {MARKETPLACE_ORDER.map((m) => (
          <AccountCard key={m} marketplace={m} account={accounts.data?.[m] ?? null} loading={accounts.loading} onSaved={accounts.reload} onError={setError} />
        ))}
      </div>
      <div className="mt-6">
        {queue.loading ? <Loading /> : null}
        {queue.error ? <ErrorBox message={queue.error} /> : null}
        {queue.data && queue.data.length === 0 ? (
          <EmptyState title="Nenhuma oferta aprovada ainda">Aprove ofertas na Central de aprovação; elas aparecem aqui para receber o link.</EmptyState>
        ) : null}
        <div className="space-y-3">
          {queue.data?.map((item) => (
            <LinkRow key={item.offerId} item={item} account={accounts.data?.[item.marketplace ?? "mercadolivre"] ?? null} onChanged={queue.reload} onError={setError} />
          ))}
        </div>
      </div>
    </>
  );
}

function AccountCard({
  marketplace,
  account,
  loading,
  onSaved,
  onError,
}: {
  marketplace: Marketplace;
  account: AffiliateAccount | null;
  loading: boolean;
  onSaved: () => void;
  onError: (m: string | null) => void;
}) {
  const [tag, setTag] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  if (loading) return null;

  async function save() {
    if (!tag.trim()) return onError("Informe o seu apelido/identificação de afiliado.");
    setBusy(true);
    onError(null);
    try {
      await saveAffiliateAccount(tag, marketplace);
      setEditing(false);
      setTag("");
      onSaved();
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (account && !editing) {
    return (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span>Conta de afiliado {MARKETPLACES[marketplace].label}: <strong>{account.affiliate_tag}</strong> <Badge tone="green">ativa</Badge></span>
          <Button variant="secondary" onClick={() => setEditing(true)}>Alterar</Button>
        </div>
      </Card>
    );
  }
  return (
    <Card>
      <p className="text-sm font-medium text-slate-900">Sua conta de afiliado {MARKETPLACES[marketplace].label}</p>
      <p className="mt-1 text-sm text-slate-600">Informe só a identificação pública (apelido). Nunca digite senha ou token aqui.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <input className={`${inputClass} max-w-xs`} value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Seu apelido de afiliado" />
        <Button disabled={busy} onClick={save}>Salvar</Button>
        {account ? <Button variant="secondary" onClick={() => setEditing(false)}>Cancelar</Button> : null}
      </div>
    </Card>
  );
}

function ClicksInput({ linkId, productId, onError }: { linkId: string; productId: string; onError: (m: string | null) => void }) {
  const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); // dia em Brasília
  const [date, setDate] = useState(today);
  const [count, setCount] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  async function save() {
    const n = Number(count);
    if (!Number.isInteger(n) || n < 0) return onError("Informe a quantidade de cliques (número inteiro).");
    setBusy(true);
    onError(null);
    try {
      await saveDailyClicks({ linkId, productId, date, count: n });
      setSaved(true);
      setCount("");
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-slate-600">Cliques do painel:</span>
      <input type="date" className={`${inputClass} w-40`} value={date} onChange={(e) => { setDate(e.target.value); setSaved(false); }} />
      <input className={`${inputClass} w-24`} value={count} onChange={(e) => { setCount(e.target.value); setSaved(false); }} inputMode="numeric" placeholder="Qtd." />
      <Button variant="secondary" disabled={busy || !count.trim()} onClick={save}>Salvar cliques</Button>
      {saved ? <span className="text-emerald-700">Salvo.</span> : null}
    </div>
  );
}

function LinkRow({
  item,
  account,
  onChanged,
  onError,
}: {
  item: LinkQueueItem;
  account: AffiliateAccount | null;
  onChanged: () => void;
  onError: (m: string | null) => void;
}) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    onError(null);
    if (!account) return onError(`Cadastre primeiro a sua conta de afiliado ${MARKETPLACES[item.marketplace ?? "mercadolivre"].label} (acima).`);
    const check = checkAffiliateUrl(url, item.marketplace ?? "mercadolivre");
    if (!check.ok) return onError(check.message);
    setBusy(true);
    try {
      await addAffiliateLink({ productId: item.productId, accountId: account.id, originalUrl: item.permalink, affiliateUrl: check.url });
      setUrl("");
      onChanged();
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function mark(status: "expired" | "invalid") {
    if (!item.link) return;
    setBusy(true);
    try {
      await setLinkStatus(item.link.id, status);
      onChanged();
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-slate-900">{item.title} {item.marketplace ? <MarketplaceBadge marketplace={item.marketplace} /> : null}</p>
          <p className="mt-1 text-sm text-slate-600">
            {formatBRL(item.priceCents)}
            {item.score !== null ? ` · pontuação ${item.score}/100` : ""}
            {item.permalink ? (
              <>
                {" · "}
                <a className="text-brand-600 underline" href={item.permalink} target="_blank" rel="noreferrer">abrir anúncio</a>
              </>
            ) : null}
          </p>
        </div>
        {item.link ? <Badge tone={item.link.status === "active" ? "green" : "amber"}>{item.link.status === "active" ? "Com link" : "Link expirado"}</Badge> : <Badge tone="amber">Sem link</Badge>}
      </div>
      {item.link && item.link.status === "active" ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <code className="max-w-full break-all rounded bg-slate-100 px-2 py-1 text-xs">{item.link.affiliate_url}</code>
          <Button variant="secondary" onClick={() => mark("expired")} disabled={busy}>Marcar expirado</Button>
          <Button variant="danger" onClick={() => mark("invalid")} disabled={busy}>Link inválido</Button>
        </div>
      ) : null}
      {item.link && item.link.status === "active" ? (
        <ClicksInput linkId={item.link.id} productId={item.productId} onError={onError} />
      ) : null}
      {!(item.link && item.link.status === "active") ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <input className={`${inputClass} flex-1`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={`Cole aqui o link gerado pelo ${MARKETPLACES[item.marketplace ?? "mercadolivre"].label}`} />
          <Button disabled={busy || !url.trim()} onClick={save}>Salvar link</Button>
        </div>
      ) : null}
    </Card>
  );
}
