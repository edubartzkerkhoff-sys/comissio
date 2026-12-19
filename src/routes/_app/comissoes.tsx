import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader, inputClass } from "@/components/ui";
import { parseCsv, sha256Hex } from "@/lib/csv";
import { importSales, listSales, summarizeSales, type SaleListItem } from "@/lib/data-affiliate";
import { friendlyError } from "@/lib/errors";
import { buildSaleRows, guessColumns, mapStatus, parseDate, type ColumnMap, type SaleRow, type SalesParse } from "@/lib/import-sales";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/comissoes")({ component: CommissionsPage });

const SALE_LABEL: Record<string, string> = { pending: "Em revisão", confirmed: "Aprovada", rejected: "Recusada", cancelled: "Cancelada", returned: "Devolvida" };
const COMM_LABEL: Record<string, string> = { pending: "Em revisão", approved: "Aprovada", paid: "Paga", rejected: "Recusada", cancelled: "Cancelada" };
const COMM_TONE: Record<string, "green" | "amber" | "red" | "blue" | "slate"> = { pending: "amber", approved: "blue", paid: "green", rejected: "red", cancelled: "red" };

function CommissionsPage() {
  const sales = useAsync<SaleListItem[]>(listSales);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const summary = useMemo(() => summarizeSales(sales.data ?? []), [sales.data]);
  const done = (msg: string) => {
    setError(null);
    setNotice(msg);
    sales.reload();
  };

  return (
    <>
      <PageHeader
        title="Comissões"
        subtitle="Vendas e comissões lançadas a partir do painel do afiliado. Valores em revisão, aprovados e pagos ficam separados; só “Paga” é receita realizada."
      />
      {notice ? <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}
      {error ? <div className="mb-4"><ErrorBox message={error} /></div> : null}

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Em revisão (ainda pode ser recusada)" value={formatBRL(summary.pendingCents)} tone="amber" />
        <Kpi label="Aprovada (a receber)" value={formatBRL(summary.approvedCents)} tone="blue" />
        <Kpi label="Paga (receita realizada)" value={formatBRL(summary.paidCents)} tone="green" />
        <Kpi label="Recusada ou cancelada" value={formatBRL(summary.rejectedOrCancelledCents)} tone="red" />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <ManualSale onDone={done} onError={setError} />
        <ReportImport onDone={done} onError={setError} />
      </div>

      {sales.loading ? <Loading /> : null}
      {sales.error ? <ErrorBox message={sales.error} /> : null}
      {sales.data && sales.data.length === 0 ? (
        <EmptyState title="Nenhuma venda lançada">Lance uma venda ou importe o relatório baixado do painel do afiliado.</EmptyState>
      ) : null}
      {sales.data && sales.data.length > 0 ? (
        <Card className="overflow-x-auto p-0">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2">Pedido</th>
                <th className="px-4 py-2">Data</th>
                <th className="px-4 py-2 text-right">Venda</th>
                <th className="px-4 py-2 text-right">Comissão</th>
                <th className="px-4 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {sales.data.map((s) => (
                <tr key={s.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-2 font-mono text-xs">{s.external_order_id}</td>
                  <td className="px-4 py-2">{new Date(s.occurred_at).toLocaleDateString("pt-BR")}</td>
                  <td className="px-4 py-2 text-right">{formatBRL(s.sale_amount_cents)}</td>
                  <td className="px-4 py-2 text-right">{formatBRL(s.commission_cents)}</td>
                  <td className="px-4 py-2">
                    <Badge tone={COMM_TONE[s.commission_status ?? ""] ?? "slate"}>{COMM_LABEL[s.commission_status ?? ""] ?? SALE_LABEL[s.status] ?? s.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
    </>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone: "amber" | "blue" | "green" | "red" }) {
  const ring = { amber: "border-amber-200", blue: "border-sky-200", green: "border-emerald-200", red: "border-red-200" }[tone];
  return (
    <div className={`rounded-xl border ${ring} bg-white p-4 shadow-sm`}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold text-slate-900">{value}</p>
    </div>
  );
}

function ManualSale({ onDone, onError }: { onDone: (m: string) => void; onError: (m: string) => void }) {
  const [f, setF] = useState({ order: "", date: "", amount: "", commission: "", status: "Em revisão" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));

  async function submit() {
    const when = parseDate(f.date);
    const amount = parseBRLToCents(f.amount);
    const comm = f.commission.trim() ? parseBRLToCents(f.commission) : 0;
    const st = mapStatus(f.status);
    if (!f.order.trim()) return onError("Informe o número do pedido.");
    if (!when) return onError("Data inválida. Use dd/mm/aaaa.");
    if (amount === null) return onError("Valor da venda inválido.");
    if (comm === null) return onError("Comissão inválida.");
    if (!st) return onError("Status não reconhecido.");
    const row: SaleRow = {
      external_order_id: f.order.trim(),
      occurred_at: when,
      sale_amount_cents: amount,
      commission_cents: comm,
      status: st.sale,
      commission_status: st.commission,
    };
    setBusy(true);
    try {
      const r = await importSales([row], null, null);
      setF({ order: "", date: "", amount: "", commission: "", status: "Em revisão" });
      onDone(r.updated ? "Pedido atualizado." : "Venda lançada.");
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <p className="text-sm font-medium text-slate-900">Lançar ou atualizar uma venda</p>
      <p className="mt-1 text-xs text-slate-500">Use o mesmo número de pedido para atualizar o status depois (ex.: de “Em revisão” para “Aprovada”).</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <input className={inputClass} placeholder="Nº do pedido" value={f.order} onChange={(e) => set("order", e.target.value)} />
        <input className={inputClass} placeholder="Data (dd/mm/aaaa)" value={f.date} onChange={(e) => set("date", e.target.value)} />
        <input className={inputClass} placeholder="Valor da venda (R$)" inputMode="decimal" value={f.amount} onChange={(e) => set("amount", e.target.value)} />
        <input className={inputClass} placeholder="Comissão (R$)" inputMode="decimal" value={f.commission} onChange={(e) => set("commission", e.target.value)} />
        <select className={`${inputClass} col-span-2`} value={f.status} onChange={(e) => set("status", e.target.value)}>
          {["Em revisão", "Aprovada", "Paga", "Recusada", "Cancelada", "Devolvida"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <Button className="mt-3" disabled={busy} onClick={submit}>Salvar</Button>
    </Card>
  );
}

const FIELD_LABELS: Array<[keyof ColumnMap, string, boolean]> = [
  ["order", "Nº do pedido", true],
  ["date", "Data", true],
  ["amount", "Valor da venda", true],
  ["commission", "Comissão", false],
  ["status", "Status", true],
  ["item", "ID do anúncio (MLB…)", false],
];

function ReportImport({ onDone, onError }: { onDone: (m: string) => void; onError: (m: string) => void }) {
  const [file, setFile] = useState<{ name: string; text: string; table: string[][] } | null>(null);
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [busy, setBusy] = useState(false);

  const preview: SalesParse | null = useMemo(() => (file && map ? buildSaleRows(file.table, map) : null), [file, map]);

  async function onFile(f: File | undefined) {
    setFile(null);
    setMap(null);
    if (!f) return;
    if (f.size > 2_000_000) return onError("Arquivo grande demais (máximo 2 MB).");
    const text = await f.text();
    const table = parseCsv(text);
    if (table.length < 2) return onError("O arquivo não tem linhas de dados.");
    setFile({ name: f.name, text, table });
    setMap(guessColumns(table[0] as string[]));
  }

  async function run() {
    if (!file || !preview) return;
    setBusy(true);
    try {
      const r = await importSales(preview.rows, file.name, await sha256Hex(file.text));
      setFile(null);
      setMap(null);
      onDone(`Relatório importado: ${r.inserted} nova(s), ${r.updated} atualizada(s).`);
    } catch (e) {
      const code = (e as { code?: string }).code;
      onError(code === "23505" ? "Este arquivo já foi importado antes. Baixe um relatório novo do painel." : friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const headers = file?.table[0] ?? [];
  const requiredMissing = map ? FIELD_LABELS.some(([k, , req]) => req && map[k] < 0) : false;

  return (
    <Card>
      <p className="text-sm font-medium text-slate-900">Importar relatório do painel do afiliado (CSV)</p>
      <p className="mt-1 text-xs text-slate-500">Baixe o relatório no painel e envie aqui. Confira as colunas antes de importar. Reimportar atualiza o status dos mesmos pedidos.</p>
      <input type="file" accept=".csv,text/csv" className="mt-3 block text-sm" onChange={(e) => void onFile(e.target.files?.[0])} />
      {file && map ? (
        <div className="mt-3 space-y-2 text-sm">
          <div className="grid grid-cols-2 gap-2">
            {FIELD_LABELS.map(([k, label, req]) => (
              <label key={k} className="text-xs text-slate-600">
                {label}{req ? " *" : ""}
                <select className={inputClass} value={map[k]} onChange={(e) => setMap({ ...map, [k]: Number(e.target.value) })}>
                  <option value={-1}>— não usar —</option>
                  {headers.map((h, i) => (
                    <option key={i} value={i}>{h}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {preview ? (
            <p className="text-slate-700">
              {preview.rows.length} pedido(s) válido(s){preview.errors.length ? `, ${preview.errors.length} com problema (ignorados)` : ""}.
            </p>
          ) : null}
          {preview && preview.errors.length ? (
            <ul className="list-disc pl-5 text-xs text-slate-600">
              {preview.errors.slice(0, 8).map((e) => <li key={e.line}>Linha {e.line}: {e.message}</li>)}
            </ul>
          ) : null}
          <Button disabled={busy || requiredMissing || !preview || preview.rows.length === 0} onClick={run}>
            {busy ? "Importando…" : "Importar pedidos"}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
