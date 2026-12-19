import { Link, createFileRoute } from "@tanstack/react-router";
import { Icon } from "@/components/icons";
import { Card, ErrorBox, EvidenceMeter, Loading } from "@/components/ui";
import { channelEligibility } from "@/lib/channels";
import { getOverview, listChannels, listProducts, type Overview, type Product } from "@/lib/data";
import { listLinkQueue, listPublishable } from "@/lib/data-affiliate";
import { friendlyError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { buildTasks, evidenceFromStats, greeting, isStale, type TodayTask } from "@/lib/today";
import { getSupabase } from "@/lib/supabase";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/")({ component: OverviewPage });

interface TodayData {
  overview: Overview;
  products: Product[];
  tasks: TodayTask[];
}

async function loadToday(): Promise<TodayData> {
  const sb = getSupabase();
  const [overview, products, queue, publishable, channels, pending] = await Promise.all([
    getOverview(),
    listProducts(),
    listLinkQueue(),
    listPublishable(),
    listChannels(),
    sb.from("offers").select("id", { count: "exact", head: true }).eq("status", "pending_approval"),
  ]);
  if (pending.error) throw pending.error;
  const tasks = buildTasks({
    products: products.length,
    pendingApproval: pending.count ?? 0,
    approvedWithoutLink: queue.filter((q) => !q.link || q.link.status !== "active").length,
    readyToPublish: publishable.length,
    staleProducts: products.filter((p) => p.available && isStale(p.last_seen_at)).length,
    eligibleChannels: channels.filter((c) => channelEligibility(c).eligible).length,
  });
  return { overview, products, tasks };
}

function OverviewPage() {
  const { data, error, loading } = useAsync<TodayData>(loadToday);
  const now = new Date();
  const date = now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });

  return (
    <>
      <header className="mb-8">
        <p className="text-sm font-medium text-slate-500 first-letter:uppercase">{date}</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink">{greeting(now.getHours())}.</h1>
      </header>
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={friendlyError(error)} /> : null}
      {data ? <Content data={data} /> : null}
    </>
  );
}

function Content({ data }: { data: TodayData }) {
  const { overview: o, tasks, products } = data;
  const tracked = [...products]
    .map((p) => ({ p, ev: evidenceFromStats(p.observations, p.first_observed_at) }))
    .sort((a, b) => Number(a.ev.ready) - Number(b.ev.ready) || b.ev.observations - a.ev.observations)
    .slice(0, 6);
  const n = (v: number) => v.toLocaleString("pt-BR");

  return (
    <div className="space-y-10">
      <div className="grid gap-8 lg:grid-cols-5">
        <section className="min-w-0 lg:col-span-3" aria-labelledby="todo">
          <h2 id="todo" className="mb-3 text-lg font-bold text-ink">O que fazer agora</h2>
          {tasks.length === 0 ? (
            <Card className="flex items-center gap-4">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-100 text-brand-700"><Icon name="check" /></span>
              <div>
                <p className="font-semibold text-ink">Tudo em dia</p>
                <p className="text-sm text-slate-600">Nenhuma ação pendente. Registre os preços de novo amanhã para o histórico continuar crescendo.</p>
              </div>
            </Card>
          ) : (
            <ul className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
              {tasks.map((t) => (
                <li key={t.key}>
                  <Link to={t.to} className="group flex items-center gap-4 px-5 py-4 transition hover:bg-brand-50">
                    <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg text-lg font-extrabold ${t.count > 0 ? "bg-signal text-brand-900" : "bg-brand-100 text-brand-700"}`}>
                      {t.count > 0 ? t.count : <Icon name="arrow" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-ink">{t.title}</span>
                      <span className="block text-sm text-slate-600">{t.hint}</span>
                    </span>
                    <span className="text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-brand-600"><Icon name="arrow" /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 lg:col-span-2" aria-labelledby="evidence">
          <h2 id="evidence" className="mb-1 text-lg font-bold text-ink">Prova de desconto</h2>
          <p className="mb-3 text-sm text-slate-600">Um desconto só é comprovado com 6 registros de preço em pelo menos 14 dias.</p>
          {tracked.length === 0 ? (
            <Card><p className="text-sm text-slate-600">Quando você cadastrar produtos, o avanço de cada um aparece aqui.</p></Card>
          ) : (
            <Card className="space-y-4">
              {tracked.map(({ p, ev }) => (
                <div key={p.id}>
                  <p className="mb-1.5 truncate text-sm font-medium text-ink" title={p.title}>{p.title}</p>
                  <EvidenceMeter {...ev} />
                </div>
              ))}
              {products.length > tracked.length ? (
                <Link to="/produtos" className="block text-sm font-medium text-brand-600 hover:underline">Ver todos os {products.length} produtos</Link>
              ) : null}
            </Card>
          )}
        </section>
      </div>

      <section aria-labelledby="funnel">
        <h2 id="funnel" className="mb-3 text-lg font-bold text-ink">Do produto à venda</h2>
        <ol className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200/80 bg-slate-200/80 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Produtos", o.products],
            ["Ofertas avaliadas", o.offersAnalyzed],
            ["Aprovadas", o.offersApproved],
            ["Publicações", o.publicationsDone],
            ["Cliques", o.clicks],
            ["Vendas confirmadas", o.salesConfirmed],
          ].map(([label, value]) => (
            <li key={label as string} className="bg-white px-4 py-4">
              <p className="text-2xl font-extrabold tracking-tight text-ink">{n(value as number)}</p>
              <p className="mt-0.5 text-xs text-slate-500">{label}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="money">
        <h2 id="money" className="mb-1 text-lg font-bold text-ink">Comissões</h2>
        <p className="mb-3 text-sm text-slate-600">Cada situação separada: só o que foi pago é receita.</p>
        <div className="grid gap-px overflow-hidden rounded-xl border border-slate-200/80 bg-slate-200/80 sm:grid-cols-3">
          <div className="bg-white px-5 py-4">
            <p className="text-sm text-slate-500">Em revisão</p>
            <p className="mt-1 text-2xl font-extrabold text-ink">{formatBRL(o.commissionPendingCents)}</p>
            <p className="mt-1 text-xs text-slate-500">Ainda pode ser recusada</p>
          </div>
          <div className="bg-white px-5 py-4">
            <p className="text-sm text-slate-500">Aprovada</p>
            <p className="mt-1 text-2xl font-extrabold text-ink">{formatBRL(o.commissionApprovedCents)}</p>
            <p className="mt-1 text-xs text-slate-500">Validada, ainda não paga</p>
          </div>
          <div className="bg-brand-900 px-5 py-4 text-white">
            <p className="text-sm text-brand-100/80">Paga</p>
            <p className="mt-1 text-2xl font-extrabold">{formatBRL(o.revenuePaidCents)}</p>
            <p className="mt-1 text-xs text-brand-100/70">Receita realizada</p>
          </div>
        </div>
      </section>
    </div>
  );
}
