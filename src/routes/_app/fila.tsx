import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader, inputClass } from "@/components/ui";
import { listChannels, type Channel } from "@/lib/data";
import { cancelQueued, getQueueSettings, listQueueItems, saveQueueSettings, type QueueItem, type QueueSettings } from "@/lib/data-affiliate";
import { friendlyError } from "@/lib/errors";
import { channelBlockReason, nextSlot, parsePostTimes } from "@/lib/schedule";
import { telegramChatFromUrl } from "@/lib/telegram";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/fila")({ component: QueuePage });

function formatSlot(d: Date, tz: string): string {
  return d.toLocaleString("pt-BR", { timeZone: tz, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function QueuePage() {
  const channels = useAsync<Channel[]>(listChannels);
  const items = useAsync<QueueItem[]>(listQueueItems);
  const telegram = (channels.data ?? []).filter((c) => c.kind === "telegram");

  return (
    <>
      <PageHeader
        title="Fila de publicação"
        subtitle="Você coloca as ofertas na fila e o Comissio posta uma por vez, nos horários que você definir. Antes de cada post ele confere de novo a aprovação, o link, o aviso de publicidade e o preço."
      />
      {channels.loading || items.loading ? <Loading /> : null}
      {channels.error ? <ErrorBox message={channels.error} /> : null}
      {items.error ? <ErrorBox message={items.error} /> : null}

      {channels.data && telegram.length === 0 ? (
        <EmptyState title="Nenhum canal do Telegram">
          Cadastre e ative o seu canal em <Link to="/canais" className="font-medium text-brand-700 underline">Canais</Link> (público, mídia aprovada, publicação automática).
        </EmptyState>
      ) : null}

      <div className="space-y-5">
        {telegram.map((c) => (
          <ChannelQueue key={c.id} channel={c} items={(items.data ?? []).filter((i) => i.channelId === c.id)} reloadItems={items.reload} />
        ))}
      </div>
    </>
  );
}

function ChannelQueue({ channel, items, reloadItems }: { channel: Channel; items: QueueItem[]; reloadItems: () => void }) {
  const settings = useAsync<QueueSettings>(() => getQueueSettings(channel.id));
  const [timesText, setTimesText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (settings.data) setTimesText(settings.data.postTimes.join(", "));
  }, [settings.data]);

  const blocked = channelBlockReason(channel);
  const s = settings.data;
  const waiting = items.filter((i) => i.status === "scheduled" || i.status === "publishing");
  const problems = items.filter((i) => (i.status === "failed" || i.status === "cancelled") && !i.lastError?.startsWith("Removida")).slice(-8).reverse();
  const next = s && s.queueEnabled && !blocked ? nextSlot(new Date(), s.timezone, s.postTimes) : null;
  const perDay = s?.postTimes.length ?? 0;

  async function run(action: () => Promise<void>, okText: string) {
    setBusy(true);
    setMsg(null);
    try {
      await action();
      setMsg({ tone: "ok", text: okText });
      settings.reload();
      reloadItems();
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error && !("code" in e) ? e.message : friendlyError(e) });
    } finally {
      setBusy(false);
    }
  }

  function saveTimes() {
    if (!s) return;
    let times: string[];
    try {
      times = parsePostTimes(timesText);
    } catch (e) {
      return setMsg({ tone: "err", text: (e as Error).message });
    }
    void run(() => saveQueueSettings({ channelId: channel.id, queueEnabled: s.queueEnabled, postTimes: times }), `Horários salvos: ${times.join(", ")}.`);
  }

  function toggle() {
    if (!s) return;
    let times: string[];
    try {
      times = parsePostTimes(timesText);
    } catch (e) {
      return setMsg({ tone: "err", text: (e as Error).message });
    }
    if (!s.queueEnabled) {
      const ok = window.confirm(
        `Ligar a fila de “${channel.name}” (${telegramChatFromUrl(channel.public_invite_url) ?? "sem link"})?\n\nDaqui para frente o Comissio posta sozinho, nos horários ${times.join(", ")}, a próxima oferta da fila. Só sai oferta aprovada, com link e aviso de publicidade, e com o mesmo preço de quando entrou na fila.\n\nVocê pode desligar a qualquer momento.`,
      );
      if (!ok) return;
    }
    void run(
      () => saveQueueSettings({ channelId: channel.id, queueEnabled: !s.queueEnabled, postTimes: times }),
      s.queueEnabled ? "Fila desligada. Nada será postado sozinho." : "Fila ligada.",
    );
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-900">{channel.name}</h2>
          <p className="text-sm text-slate-500">{telegramChatFromUrl(channel.public_invite_url) ?? "Sem link público do canal"}</p>
        </div>
        {s ? <Badge tone={s.queueEnabled && !blocked ? "green" : "slate"}>{s.queueEnabled ? "Fila ligada" : "Fila desligada"}</Badge> : null}
      </div>

      {blocked ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          A fila não vai postar neste canal: {blocked}. Ajuste em <Link to="/canais" className="font-medium underline">Canais</Link>.
        </p>
      ) : null}
      {settings.error ? <div className="mt-3"><ErrorBox message={settings.error} /></div> : null}
      {settings.loading ? <Loading /> : null}

      {s ? (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className="text-sm">
              <span className="font-medium text-slate-700">Horários de postagem (horário de Brasília)</span>
              <input className={inputClass} value={timesText} onChange={(e) => setTimesText(e.target.value)} placeholder="09:00, 12:30, 15:00, 18:30, 21:00" />
            </label>
            <Button variant="secondary" disabled={busy} onClick={saveTimes}>Salvar horários</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant={s.queueEnabled ? "danger" : "primary"} disabled={busy} onClick={toggle}>
              {s.queueEnabled ? "Desligar a fila" : "Ligar a fila"}
            </Button>
            {next ? <span className="text-sm text-slate-600">Próximo horário: <strong>{formatSlot(next, s.timezone)}</strong></span> : null}
          </div>
          {msg ? <p className={`text-sm ${msg.tone === "ok" ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p> : null}
        </div>
      ) : null}

      <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-900">
        Na fila ({waiting.length}){perDay > 0 && waiting.length > 0 ? <span className="ml-2 font-normal text-slate-500">dá para ~{Math.ceil(waiting.length / perDay)} dia(s) de posts</span> : null}
      </h3>
      {waiting.length === 0 ? (
        <p className="text-sm text-slate-500">
          Fila vazia. Em <Link to="/publicacoes" className="font-medium text-brand-700 underline">Publicações</Link>, escolha uma oferta e use “Colocar na fila”.
        </p>
      ) : (
        <ol className="space-y-2">
          {waiting.map((i, idx) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate text-slate-900">{idx + 1}. {i.title}</span>
              {i.status === "publishing" ? <Badge tone="blue">Enviando</Badge> : <Badge>Aguardando</Badge>}
              {i.sendAttempts > 0 && i.lastError ? <span className="w-full text-xs text-amber-800">Tentativa {i.sendAttempts} falhou: {i.lastError}</span> : null}
              {i.status === "scheduled" ? (
                <Button variant="secondary" disabled={busy} onClick={() => void run(() => cancelQueued(i.id), "Removida da fila.")}>Remover</Button>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      {problems.length > 0 ? (
        <>
          <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-900">Não saíram</h3>
          <ul className="space-y-2">
            {problems.map((i) => (
              <li key={i.id} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate text-slate-900">{i.title}</span>
                  <Badge tone={i.status === "failed" ? "red" : "amber"}>{i.status === "failed" ? "Falhou" : "Cancelada"}</Badge>
                </div>
                {i.lastError ? <p className="mt-1 text-xs text-slate-600">{i.lastError}</p> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Card>
  );
}
