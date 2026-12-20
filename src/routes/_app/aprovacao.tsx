import { Link, createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader, inputClass } from "@/components/ui";
import { COMPONENT_LABELS, isStaleOffer, selectable, sortOffers, sparkline, summarizeSelection, type SortKey } from "@/lib/approval";
import { listPendingOffers, setOffersStatus, type PendingOffer } from "@/lib/data";
import { flagLabel } from "@/lib/evaluation";
import { MarketplaceBadge } from "@/components/marketplace-badge";
import { marketplaceOfExternalId } from "@/lib/marketplace";
import { friendlyError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/aprovacao")({ component: ApprovalPage });

type Decision = "approved" | "rejected" | "discarded";
const VERB: Record<Decision, string> = { approved: "aprovada", rejected: "rejeitada", discarded: "descartada" };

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
  const [notice, setNotice] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("score");
  const [onlyProven, setOnlyProven] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);

  const visible = useMemo(() => {
    const list = (data ?? []).filter((o) => !onlyProven || o.verified_discount_pct !== null);
    return sortOffers(list, sort);
  }, [data, sort, onlyProven]);
  const canSelect = useMemo(() => selectable(visible), [visible]);
  const sel = useMemo(() => summarizeSelection(visible, selected), [visible, selected]);
  const staleCount = visible.length - canSelect.length;

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function decide(ids: string[], status: Decision) {
    if (ids.length === 0) return;
    if (status === "approved") {
      const { withoutProof } = summarizeSelection(visible, new Set(ids));
      if (withoutProof > 0 && !window.confirm(`${withoutProof} de ${ids.length} oferta(s) não têm desconto comprovado pelo histórico. Aprovar mesmo assim?`)) return;
    }
    if (status === "discarded" && !window.confirm(`Descartar ${ids.length} oferta(s)? Elas saem da fila de decisão.`)) return;
    setActionError(null);
    setNotice(null);
    setBusy(true);
    try {
      const changed = await setOffersStatus(ids, status);
      setSelected(new Set());
      setNotice(changed === 1 ? `1 oferta ${VERB[status]}.` : `${changed} ofertas ${VERB[status].replace(/a$/, "as")}.`);
      reload();
    } catch (e) {
      setActionError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Central de aprovação" subtitle="Ofertas pontuadas esperando a sua decisão. Nada é divulgado sem a sua aprovação." />
      {notice ? <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}
      {actionError ? <div className="mb-4"><ErrorBox message={actionError} /></div> : null}
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} /> : null}

      {data && data.length === 0 ? (
        <EmptyState title="Nenhuma oferta esperando decisão">
          Em <Link to="/produtos" className="font-medium text-brand-600 underline">Produtos</Link>, use “Avaliar oferta”. As que atingirem 60 pontos ou mais aparecem aqui.
        </EmptyState>
      ) : null}

      {data && data.length > 0 ? (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={canSelect.length > 0 && canSelect.every((o) => selected.has(o.id))}
                onChange={(e) => setSelected(e.target.checked ? new Set(canSelect.map((o) => o.id)) : new Set())}
              />
              Selecionar todas
            </label>
            <select className={`${inputClass} w-auto!`} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Ordenar por">
              <option value="score">Maior pontuação</option>
              <option value="discount">Maior desconto comprovado</option>
              <option value="newest">Mais recentes</option>
            </select>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={onlyProven} onChange={(e) => setOnlyProven(e.target.checked)} />
              Só com desconto comprovado
            </label>
          </div>
          {staleCount > 0 ? (
            <p className="mb-3 text-sm text-amber-800">{staleCount} oferta(s) com preço que mudou desde a avaliação não podem ser aprovadas: use “Avaliar oferta” de novo em Produtos.</p>
          ) : null}

          {sel.count > 0 ? (
            <div className="sticky top-2 z-10 mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-brand-900 px-4 py-3 text-white shadow-lg">
              <span className="text-sm font-semibold">{sel.count} selecionada(s)</span>
              {sel.withoutProof ? <span className="text-xs text-brand-100/80">{sel.withoutProof} sem desconto comprovado</span> : null}
              <span className="flex-1" />
              <Button disabled={busy} onClick={() => decide([...selected], "approved")}>Aprovar</Button>
              <Button variant="secondary" disabled={busy} onClick={() => decide([...selected], "rejected")}>Rejeitar</Button>
              <Button variant="danger" disabled={busy} onClick={() => decide([...selected], "discarded")}>Descartar</Button>
            </div>
          ) : null}

          <div className="space-y-3">
            {visible.length === 0 ? <p className="text-sm text-slate-600">Nenhuma oferta com desconto comprovado agora.</p> : null}
            {visible.map((o) => (
              <OfferCard key={o.id} offer={o} busy={busy} checked={selected.has(o.id)} expanded={open === o.id} onToggle={() => toggle(o.id)} onExpand={() => setOpen(open === o.id ? null : o.id)} onDecide={(s) => decide([o.id], s)} />
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}

function OfferCard({
  offer: o,
  busy,
  checked,
  expanded,
  onToggle,
  onExpand,
  onDecide,
}: {
  offer: PendingOffer;
  busy: boolean;
  checked: boolean;
  expanded: boolean;
  onToggle: () => void;
  onExpand: () => void;
  onDecide: (s: Decision) => void;
}) {
  const stale = isStaleOffer(o);
  return (
    <Card className={checked ? "ring-2 ring-brand-500" : ""}>
      <div className="flex flex-wrap items-center gap-4">
        <input type="checkbox" checked={checked} disabled={stale} onChange={onToggle} aria-label={`Selecionar ${o.product?.title ?? "oferta"}`} className="h-4 w-4" />
        {o.product?.image_url ? (
          <img src={o.product.image_url} alt="" className="h-16 w-16 rounded-lg border border-slate-200 object-contain" />
        ) : (
          <div className="h-16 w-16 rounded-lg bg-slate-100" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink">{o.product?.title ?? "Produto não encontrado"}</p>
          <p className="mt-1 text-sm text-slate-600">
            {formatBRL(o.price_cents)}
            {o.verified_discount_pct !== null ? ` · ${String(o.verified_discount_pct).replace(".", ",")}% abaixo da mediana histórica` : " · sem desconto comprovado"}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {o.product && marketplaceOfExternalId(o.product.external_id) ? <MarketplaceBadge marketplace={marketplaceOfExternalId(o.product.external_id) as "mercadolivre" | "shopee"} /> : null}
            <Badge tone={scoreTone(o.latest_score)}>{o.latest_score === null ? "Sem pontuação" : `${o.latest_score}/100`}</Badge>
            {stale ? <Badge tone="red">Preço mudou: avalie de novo</Badge> : null}
            {o.flags.includes("manual_curation") ? <Badge tone="slate">Curadoria manual</Badge> : null}
            {o.verified_discount_pct === null ? <Badge tone="amber">Desconto não comprovado</Badge> : <Badge tone="green">Desconto comprovado</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || stale} onClick={() => onDecide("approved")}>Aprovar</Button>
          <Button variant="secondary" disabled={busy} onClick={() => onDecide("rejected")}>Rejeitar</Button>
          <Button variant="secondary" onClick={onExpand} aria-expanded={expanded}>{expanded ? "Ocultar detalhes" : "Por que esta nota?"}</Button>
        </div>
      </div>
      {expanded ? <Details offer={o} /> : null}
    </Card>
  );
}

function Details({ offer: o }: { offer: PendingOffer }) {
  const W = 320;
  const H = 90;
  const sp = sparkline(o.history, o.productPriceCents ?? o.price_cents, W, H);
  const rows = Object.entries(o.components);
  return (
    <div className="mt-5 grid gap-6 border-t border-slate-200 pt-5 md:grid-cols-2">
      <div>
        <p className="mb-2 text-sm font-semibold text-ink">Como a nota foi composta</p>
        {rows.length === 0 ? <p className="text-sm text-slate-500">Sem detalhes gravados para esta avaliação.</p> : null}
        <ul className="space-y-2">
          {rows.map(([k, v]) => (
            <li key={k}>
              <div className="flex justify-between text-xs text-slate-600">
                <span>{COMPONENT_LABELS[k] ?? k}</span>
                <span className="tabular-nums">{Math.round(v.points * 10) / 10}/{v.max}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-brand-600" style={{ width: `${v.max > 0 ? Math.min(100, (v.points / v.max) * 100) : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
        {o.flags.length ? (
          <ul className="mt-3 list-disc pl-5 text-xs text-slate-600">
            {o.flags.map((f) => <li key={f}>{flagLabel(f)}</li>)}
          </ul>
        ) : null}
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold text-ink">Preços observados ({o.history.length})</p>
        {o.history.length < 2 ? (
          <p className="text-sm text-slate-500">Poucos registros para desenhar a evolução do preço.</p>
        ) : (
          <>
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-lg bg-slate-50" role="img" aria-label="Evolução do preço observado">
              {sp.medianY !== null ? <line x1="0" x2={W} y1={sp.medianY} y2={sp.medianY} stroke="#94a3b8" strokeDasharray="4 4" /> : null}
              <polyline points={sp.points} fill="none" stroke="#0f766e" strokeWidth="2" strokeLinejoin="round" />
              {sp.last ? <circle cx={sp.last.x} cy={sp.last.y} r="4" fill="#fbbf24" stroke="#0f766e" strokeWidth="1.5" /> : null}
            </svg>
            <p className="mt-1 text-xs text-slate-500">Linha tracejada: mediana dos preços observados. Ponto amarelo: último preço.</p>
          </>
        )}
      </div>
    </div>
  );
}
