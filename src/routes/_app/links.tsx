import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader, inputClass } from "@/components/ui";
import { checkAffiliateUrl } from "@/lib/affiliate-url";
import {
  addAffiliateLink,
  getAffiliateAccount,
  listLinkQueue,
  saveAffiliateAccount,
  setLinkStatus,
  type AffiliateAccount,
  type LinkQueueItem,
} from "@/lib/data-affiliate";
import { friendlyError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/links")({ component: LinksPage });

function LinksPage() {
  const account = useAsync<AffiliateAccount | null>(getAffiliateAccount);
  const queue = useAsync<LinkQueueItem[]>(listLinkQueue);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <PageHeader
        title="Links de afiliados"
        subtitle="Ofertas aprovadas que precisam do seu link. Gere o link no gerador oficial do Mercado Livre (logado na sua conta de afiliado) e cole aqui, sem alterar."
      />
      {error ? <div className="mb-4"><ErrorBox message={error} /></div> : null}
      <AccountCard account={account.data} loading={account.loading} onSaved={account.reload} onError={setError} />
      <div className="mt-6">
        {queue.loading ? <Loading /> : null}
        {queue.error ? <ErrorBox message={queue.error} /> : null}
        {queue.data && queue.data.length === 0 ? (
          <EmptyState title="Nenhuma oferta aprovada ainda">Aprove ofertas na Central de aprovação; elas aparecem aqui para receber o link.</EmptyState>
        ) : null}
        <div className="space-y-3">
          {queue.data?.map((item) => (
            <LinkRow key={item.offerId} item={item} account={account.data} onChanged={queue.reload} onError={setError} />
          ))}
        </div>
      </div>
    </>
  );
}

function AccountCard({
  account,
  loading,
  onSaved,
  onError,
}: {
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
      await saveAffiliateAccount(tag);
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
          <span>Conta de afiliado: <strong>{account.affiliate_tag}</strong> <Badge tone="green">ativa</Badge></span>
          <Button variant="secondary" onClick={() => setEditing(true)}>Alterar</Button>
        </div>
      </Card>
    );
  }
  return (
    <Card>
      <p className="text-sm font-medium text-slate-900">Sua conta de afiliado do Mercado Livre</p>
      <p className="mt-1 text-sm text-slate-600">Informe só a identificação pública (apelido). Nunca digite senha ou token aqui.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <input className={`${inputClass} max-w-xs`} value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Seu apelido de afiliado" />
        <Button disabled={busy} onClick={save}>Salvar</Button>
        {account ? <Button variant="secondary" onClick={() => setEditing(false)}>Cancelar</Button> : null}
      </div>
    </Card>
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
    if (!account) return onError("Cadastre primeiro a sua conta de afiliado (acima).");
    const check = checkAffiliateUrl(url);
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
          <p className="font-medium text-slate-900">{item.title}</p>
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
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <input className={`${inputClass} flex-1`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Cole aqui o link gerado pelo Mercado Livre (https://meli.la/…)" />
          <Button disabled={busy || !url.trim()} onClick={save}>Salvar link</Button>
        </div>
      )}
    </Card>
  );
}
