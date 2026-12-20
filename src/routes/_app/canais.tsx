import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader, inputClass } from "@/components/ui";
import {
  CHANNEL_KINDS,
  channelEligibility,
  channelKindLabel,
  supportsAutoPublish,
  type ChannelKind,
} from "@/lib/channels";
import { addChannel, deleteChannel, listChannels, updateChannel, type Channel } from "@/lib/data";
import { friendlyError } from "@/lib/errors";
import { telegramChatFromUrl } from "@/lib/telegram";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/canais")({ component: ChannelsPage });

function ChannelsPage() {
  const { user } = Route.useRouteContext();
  const { data, error, loading, reload } = useAsync<Channel[]>(listChannels);
  const [kind, setKind] = useState<ChannelKind>("telegram");
  const [name, setName] = useState("");
  const [auto, setAuto] = useState(false);
  const [isPublic, setIsPublic] = useState(false);
  const [approved, setApproved] = useState(false);
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setActionError(null);
    setBusy(true);
    try {
      await action();
      reload();
    } catch (e) {
      setActionError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  function onAdd(e: FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanInvite = invite.trim();
    if (!cleanName) return setActionError("Dê um nome ao canal.");
    if (cleanInvite && !/^https:\/\/\S+$/.test(cleanInvite)) return setActionError("O link de convite deve começar com https://");
    if (kind === "telegram" && auto && !telegramChatFromUrl(cleanInvite)) {
      return setActionError("Para publicar automaticamente, informe o link público do canal, como https://t.me/NomeDoCanal (convites privados com + não servem).");
    }
    void run(async () => {
      await addChannel(user.id, {
        kind,
        name: cleanName,
        publish_mode: auto && supportsAutoPublish(kind) ? "auto" : "assisted",
        is_public: isPublic,
        media_approved: approved,
        public_invite_url: cleanInvite || null,
      });
      setName("");
      setInvite("");
      setAuto(false);
      setIsPublic(false);
      setApproved(false);
    });
  }

  return (
    <>
      <PageHeader
        title="Canais"
        subtitle="Só é possível publicar em canais públicos e cadastrados como mídia aprovada no programa de afiliados. O banco de dados bloqueia qualquer outra publicação."
      />

      <Card className="mb-6">
        <h2 className="mb-3 font-medium text-slate-900">Cadastrar canal</h2>
        <form onSubmit={onAdd} className="grid gap-3 md:grid-cols-2">
          <label className="text-sm">
            <span className="mb-1 block font-medium text-slate-700">Tipo</span>
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as ChannelKind);
                setAuto(false);
              }}
              className={inputClass}
            >
              {CHANNEL_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-slate-700">Nome</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={inputClass} placeholder="Ex.: Ofertas do Edu" />
          </label>
          <label className="text-sm md:col-span-2">
            <span className="mb-1 block font-medium text-slate-700">Link público de convite (opcional)</span>
            <input value={invite} onChange={(e) => setInvite(e.target.value)} className={inputClass} placeholder="https://t.me/..." />
          </label>
          <div className="space-y-2 text-sm md:col-span-2">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-600" />
              <span>O canal/grupo é <strong>público e aberto</strong> (qualquer pessoa entra por convite público).</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-600" />
              <span>Já cadastrei esta mídia e ela foi <strong>aprovada</strong> na minha conta de afiliado.</span>
            </label>
            {supportsAutoPublish(kind) ? (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-600" />
                <span>Publicação automática por bot (senão, fica em modo assistido).</span>
              </label>
            ) : (
              <p className="text-slate-500">Este tipo de canal usa o modo assistido: o sistema prepara o texto e você envia.</p>
            )}
          </div>
          <div className="md:col-span-2">
            <Button type="submit" disabled={busy}>
              Cadastrar canal (nasce pausado)
            </Button>
          </div>
        </form>
      </Card>

      {actionError ? <div className="mb-4"><ErrorBox message={actionError} /></div> : null}
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} /> : null}

      {data && data.length === 0 ? (
        <EmptyState title="Nenhum canal cadastrado">
          Cadastre o canal público que você já registrou como mídia no programa de afiliados.
        </EmptyState>
      ) : null}

      <div className="space-y-3">
        {data?.map((c) => {
          const el = channelEligibility(c);
          return (
            <Card key={c.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">{c.name}</p>
                  <p className="text-sm text-slate-500">{channelKindLabel(c.kind)}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge tone={c.status === "active" ? "green" : "slate"}>{c.status === "active" ? "Ativo" : "Pausado"}</Badge>
                    <Badge tone={c.publish_mode === "auto" ? "blue" : "slate"}>{c.publish_mode === "auto" ? "Automático" : "Assistido"}</Badge>
                    <Badge tone={c.is_public ? "green" : "red"}>{c.is_public ? "Público" : "Não público"}</Badge>
                    <Badge tone={c.media_approved_at ? "green" : "red"}>{c.media_approved_at ? "Mídia aprovada" : "Mídia não aprovada"}</Badge>
                  </div>
                  {!el.eligible ? (
                    <p className="mt-2 text-sm text-amber-700">Bloqueado para publicar: {el.reasons.join("; ")}.</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    disabled={busy || (c.status === "paused" && !el.eligible)}
                    title={c.status === "paused" && !el.eligible ? "Só é possível ativar canal público e com mídia aprovada" : undefined}
                    onClick={() => run(() => updateChannel(c.id, { status: c.status === "active" ? "paused" : "active" }))}
                  >
                    {c.status === "active" ? "Pausar" : "Ativar"}
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => run(() => updateChannel(c.id, { is_public: !c.is_public }))}>
                    {c.is_public ? "Marcar como não público" : "Marcar como público"}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => run(() => updateChannel(c.id, { media_approved_at: c.media_approved_at ? null : new Date().toISOString() }))}
                  >
                    {c.media_approved_at ? "Remover aprovação" : "Marcar mídia aprovada"}
                  </Button>
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Remover o canal "${c.name}"?`)) void run(() => deleteChannel(c.id));
                    }}
                  >
                    Remover
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
