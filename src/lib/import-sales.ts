import { findColumn } from "./csv";
import { parseBRLToCents } from "./money";

export type SaleStatus = "pending" | "confirmed" | "rejected" | "cancelled" | "returned";
export type CommissionStatus = "pending" | "approved" | "paid" | "rejected" | "cancelled";

export interface SaleRow {
  external_order_id: string;
  occurred_at: string;
  sale_amount_cents: number;
  commission_cents: number;
  status: SaleStatus;
  commission_status: CommissionStatus;
  external_item_id?: string;
  raw?: Record<string, string>;
}

export interface ColumnMap {
  order: number;
  date: number;
  amount: number;
  commission: number;
  status: number;
  item: number;
}

/** Palpite de colunas pelo cabeçalho; o usuário confere e corrige na tela (o formato do painel não é garantido). */
export function guessColumns(headers: string[]): ColumnMap {
  return {
    order: findColumn(headers, ["pedido", "id do pedido", "order id", "order", "venda", "id da venda", "numero do pedido"]),
    date: findColumn(headers, ["data", "date", "data da venda", "data do pedido"]),
    amount: findColumn(headers, ["valor da venda", "valor do pedido", "valor total", "venda total", "amount", "total"]),
    commission: findColumn(headers, ["comissao", "ganhos", "commission", "ganho"]),
    status: findColumn(headers, ["status", "situacao", "estado"]),
    item: findColumn(headers, ["id do item", "item id", "anuncio", "mlb", "item"]),
  };
}

/** Em revisão=pendente · Aprovada=confirmada · Recusada · Cancelada · Devolvida. Texto desconhecido => null (não chutamos). */
export function mapStatus(raw: string): { sale: SaleStatus; commission: CommissionStatus } | null {
  const t = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (!t) return null;
  if (/(em )?revisao|pendente|pending|analise|aguardando/.test(t)) return { sale: "pending", commission: "pending" };
  if (/(^|\b)(paga|pago|paid)\b/.test(t)) return { sale: "confirmed", commission: "paid" };
  if (/aprovad|confirmad|approved|confirmed/.test(t)) return { sale: "confirmed", commission: "approved" };
  if (/recusad|rejeitad|rejected|negad/.test(t)) return { sale: "rejected", commission: "rejected" };
  if (/devolvid|returned|estornad/.test(t)) return { sale: "returned", commission: "cancelled" };
  if (/cancelad|cancel/.test(t)) return { sale: "cancelled", commission: "cancelled" };
  return null;
}

/** Aceita ISO (2026-12-01[T10:00]) e dd/mm/aaaa [hh:mm]. Sem fuso, assume horário de Brasília (-03:00). */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s);
  let y: number, mo: number, d: number, h = 0, mi = 0;
  if (m) {
    d = Number(m[1]); mo = Number(m[2]); y = Number(m[3]); h = Number(m[4] ?? 0); mi = Number(m[5] ?? 0);
  } else {
    m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s);
    if (!m) return null;
    y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); h = Number(m[4] ?? 0); mi = Number(m[5] ?? 0);
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(s);
  const iso = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}:00${hasZone && /^\d{4}-/.test(s) ? "" : "-03:00"}`;
  const t = Date.parse(hasZone && /^\d{4}-/.test(s) ? s : iso);
  if (!Number.isFinite(t)) return null;
  const dt = new Date(t);
  // rejeita datas "roladas" (31/02)
  if (!hasZone && (dt.getUTCDate() !== d && new Date(t - 3 * 3600_000).getUTCDate() !== d)) return null;
  return dt.toISOString();
}

export interface SalesParse {
  rows: SaleRow[];
  errors: Array<{ line: number; message: string }>;
}

export function buildSaleRows(table: string[][], map: ColumnMap): SalesParse {
  const [headers, ...data] = table;
  const rows: SaleRow[] = [];
  const errors: SalesParse["errors"] = [];
  if (!headers) return { rows, errors };
  const seen = new Set<string>();
  data.forEach((r, idx) => {
    const line = idx + 2;
    const cell = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const order = cell(map.order);
    if (!order) return void errors.push({ line, message: "Pedido sem identificador." });
    if (seen.has(order)) return void errors.push({ line, message: `Pedido ${order} repetido no arquivo (ignorado).` });
    const when = parseDate(cell(map.date));
    if (!when) return void errors.push({ line, message: `Data inválida: “${cell(map.date)}”.` });
    const amount = cell(map.amount) === "0" ? 0 : parseBRLToCents(cell(map.amount));
    if (amount === null) return void errors.push({ line, message: `Valor da venda inválido: “${cell(map.amount)}”.` });
    const commTxt = cell(map.commission);
    const comm = commTxt === "" || commTxt === "0" || commTxt === "0,00" ? 0 : parseBRLToCents(commTxt);
    if (comm === null) return void errors.push({ line, message: `Comissão inválida: “${commTxt}”.` });
    const st = mapStatus(cell(map.status));
    if (!st) return void errors.push({ line, message: `Status não reconhecido: “${cell(map.status)}”.` });
    seen.add(order);
    const raw: Record<string, string> = {};
    headers.forEach((h, i) => (raw[h] = r[i] ?? ""));
    const item = cell(map.item);
    rows.push({
      external_order_id: order,
      occurred_at: when,
      sale_amount_cents: amount,
      commission_cents: comm,
      status: st.sale,
      commission_status: st.commission,
      ...(item ? { external_item_id: item } : {}),
      raw,
    });
  });
  return { rows, errors };
}
