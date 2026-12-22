import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader, inputClass } from "@/components/ui";
import { channelEligibility } from "@/lib/channels";
import { buildCopy, validateCopy, type CopyFacts } from "@/lib/copy";
import { listChannels, type Channel } from "@/lib/data";
import { enqueuePublication, listPublishable, listPublications, publishToTelegram, recordManualPublication, type PublishableOffer } from "@/lib/data-affiliate";
import { telegramChatFromUrl } from "@/lib/telegram";
import { friendlyError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/publicacoes")({ component: PublicationsPage });

function factsOf(o: PublishableOffer): CopyFacts {
  // o desconto só entra se o preço da oferta ainda for o preço atual do produto
  const fresh = o.productPriceCents === o.priceCents;
  return {
    title: o.title,
    priceCents: o.productPriceCents ?? o.priceCents,
    verifiedDiscountPct: fresh ? o.verifiedDiscountPct : null,
    referencePriceCents: fresh ? o.referencePriceCents : null,
    listedPriceCents: fresh ? o.listedPriceCents : null,
    affiliateUrl: o.affiliateUrl,
  };
}

function PublicationsPage() {
  const offers = useAsync(listPublishable);
  const channels = useAsync<Channel[]>(listChannels);
  const history = useAsync(listPublications);
  const [offerId, setOfferId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const eligible = (channels.data ?? []).filter((c) => channelEligibility(c).eligible);
  const offer = offers.data?.find((o) => o.offerId === offerId) ?? null;
  const facts = offer ? factsOf(offer) : null;
  const check = useMemo(() => (facts && text ? validateCopy(text, facts) : null), [facts, text]);

  function pick(id: string) {
    setOfferId(id);
    setMsg(null);
    const o = offers.data?.find((x) => x.offerId === id);
    setText(o ? buildCopy(factsOf(o)) : "");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMsg({ tone: "ok", text: "Texto copiado. Cole no seu canal e depois clique em “Marcar como publicada”." });
    } catch {
      setMsg({ tone: "err", text: "Não consegui copiar automaticamente. Selecione o texto e copie com Ctrl+C." });
    }
  }

  const channel = eligible.find((c) => c.id === channelId) ?? null;
  const canAuto = !!channel && channel.kind === "telegram" && channel.publish_mode === "auto" && channel.status === "active" && telegramChatFromUrl(channel.public_invite_url) !== null;

  const canQueue = !!channel && channel.kind === "telegram" && channel.publish_mode === "auto" && telegramChatFromUrl(channel.public_invite_url) !== null;

  async function addToQueue() {
    if (!offer || !channel || !check?.ok) return;
    setBusy(true);
    setMsg(null);
    try {
      await enqueuePublication({ offerId: offer.offerId, channelId: channel.id, linkId: offer.linkId, content: text, priceCents: facts?.priceCents ?? offer.priceCents });
      setMsg({ tone: "ok", text: "Oferta na fila. Ela sai no próximo horário. Veja a fila e ligue os horários em “Fila de publicação”, no menu." });
      setOfferId("");
      setText("");
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error && !("code" in e) ? e.message : friendlyError(e) });
    } finally {
      setBusy(false);
    }
  }

  async function publishNow() {
    if (!offer || !channel || !check?.ok) return;
    if (!window.confirm(`Publicar agora no Telegram (${telegramChatFromUrl(channel.public_invite_url)})?\n\nO texto sai exatamente como está na caixa e não dá para desfazer pelo Comissio.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await publishToTelegram({ offerId: offer.offerId, channelId: channel.id, content: text });
      setMsg({ tone: "ok", text: "Publicado no Telegram." });
      setOfferId("");
      setText("");
      history.reload();
    } catch (e) {
      setMsg({ tone: "err", text: friendlyError(e) });
    } finally {
      setBusy(false);
    }
  }

  async function markPublished() {
    if (!offer || !channelId || !check?.ok) return;
    setBusy(true);
    try {
      await recordManualPublication({ offerId: offer.offerId, channelId, linkId: offer.linkId, content: text });
      setMsg({ tone: "ok", text: "Publicação registrada." });
      setOfferId("");
      setText("");
      history.reload();
    } catch (e) {
      const code = (e as { code?: string }).code;
      setMsg({ tone: "err", text: code === "23505" ? "Esta oferta já foi publicada neste canal." : friendlyError(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Publicações"
        subtitle="Fluxo assistido: o Comissio monta o texto só com dados verificados, você publica no seu canal e registra aqui. Só canais públicos e com mídia aprovada aparecem."
      />
      {offers.loading || channels.loading ? <Loading /> : null}
      {offers.error ? <ErrorBox message={offers.error} /> : null}
      {channels.error ? <ErrorBox message={channels.error} /> : null}

      {offers.data && offers.data.length === 0 ? (
        <EmptyState title="Nenhuma oferta pronta para divulgar">Aprove uma oferta e cole o link de afiliado em “Links de afiliados”.</EmptyState>
      ) : null}
      {channels.data && eligible.length === 0 ? (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Nenhum canal elegível. Em “Canais”, marque o canal como público e confirme a mídia aprovada no programa de afiliados.
        </div>
      ) : null}

      {offers.data && offers.data.length > 0 ? (
        <Card>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              <span className="font-medium text-slate-700">Oferta</span>
              <select className={inputClass} value={offerId} onChange={(e) => pick(e.target.value)}>
                <option value="">Escolha…</option>
                {offers.data.map((o) => (
                  <option key={o.offerId} value={o.offerId}>{o.title} — {formatBRL(o.priceCents)}</option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="font-medium text-slate-700">Canal</span>
              <select className={inputClass} value={channelId} onChange={(e) => setChannelId(e.target.value)}>
                <option value="">Escolha…</option>
                {eligible.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
          </div>
          {offer && facts ? (
            <div className="mt-4 space-y-3">
              {offer.productPriceCents !== offer.priceCents ? (
                <p className="text-sm text-amber-800">O preço do produto mudou desde a avaliação; use “Avaliar oferta” de novo em Produtos para atualizar o desconto. O texto abaixo usa o preço atual e não cita desconto.</p>
              ) : null}
              <textarea className={`${inputClass} h-48 font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} />
              {check && !check.ok ? (
                <ul className="list-disc pl-5 text-sm text-red-700">{check.problems.map((p) => <li key={p}>{p}</li>)}</ul>
              ) : check ? (
                <p className="text-sm text-emerald-700">Texto conferido: preços, porcentagem, link e aviso de publicidade estão corretos.</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {canQueue ? <Button disabled={busy || !check?.ok} onClick={addToQueue}>Colocar na fila</Button> : null}
                {canAuto ? <Button variant={canQueue ? "secondary" : "primary"} disabled={busy || !check?.ok} onClick={publishNow}>Publicar no Telegram agora</Button> : null}
                <Button variant="secondary" disabled={!text} onClick={copy}>Copiar texto</Button>
                <Button variant={canAuto || canQueue ? "secondary" : "primary"} disabled={busy || !channelId || !check?.ok} onClick={markPublished}>Marcar como publicada (postei por fora)</Button>
                <Button variant="secondary" onClick={() => setText(buildCopy(facts))}>Restaurar texto original</Button>
              </div>
            </div>
          ) : null}
          {msg ? <p className={`mt-3 text-sm ${msg.tone === "ok" ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p> : null}
        </Card>
      ) : null}

      <h2 className="mb-3 mt-8 text-sm font-semibold text-slate-900">Histórico</h2>
      {history.loading ? <Loading /> : null}
      {history.error ? <ErrorBox message={history.error} /> : null}
      {history.data && history.data.length === 0 ? <p className="text-sm text-slate-500">Nada publicado ainda.</p> : null}
      <div className="space-y-2">
        {history.data?.map((p) => (
          <Card key={p.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-medium text-slate-900">{p.title}</span>
              <span className="text-slate-600">{p.channelName} · {new Date(p.published_at ?? p.created_at).toLocaleString("pt-BR")}</span>
              <Badge tone={p.status === "published" ? "green" : "slate"}>{p.status === "published" ? "Publicada" : p.status}</Badge>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
