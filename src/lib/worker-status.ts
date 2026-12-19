export interface WorkerRunRow {
  created_at: string;
  after: Record<string, unknown> | null;
}

const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null);
const num = (v: unknown): number => (typeof v === "number" ? v : 0);

/** Traduz o resumo gravado pelo worker em frases simples. Nunca esconde falhas. */
export function describeRun(after: Record<string, unknown> | null): { ok: boolean; lines: string[] } {
  const lines: string[] = [];
  let ok = true;
  const a = after ?? {};
  if (a.mlCredentials === false) {
    lines.push("Sem credenciais do Mercado Livre no worker: só foi feita a avaliação do que já tem histórico.");
  }
  const refresh = obj(a.refresh);
  if (refresh) {
    if (refresh.ok === false) {
      ok = false;
      lines.push(`Atualização de preços falhou: ${typeof refresh.error === "string" ? refresh.error : "erro desconhecido"}.`);
    } else {
      lines.push(`Preços: ${num(refresh.recorded)} novo(s) registro(s), ${num(refresh.unchanged)} sem mudança, ${num(refresh.notFound)} não encontrado(s).`);
    }
  }
  const discover = obj(a.discover);
  if (discover) {
    if (discover.ok === false) {
      ok = false;
      lines.push(`Descoberta falhou: ${typeof discover.error === "string" ? discover.error : "erro desconhecido"}.`);
    } else {
      const methods = obj(discover.methods) ?? {};
      const blocked = Object.entries(methods).filter(([, m]) => m === "unavailable").map(([k]) => k);
      lines.push(`Descoberta: ${num(discover.candidates)} candidato(s) novo(s) ou atualizado(s).`);
      if (blocked.length) lines.push(`Sem acesso à busca/destaques nas categorias: ${blocked.join(", ")}.`);
      const unmatched = Array.isArray(discover.categoriesUnmatched) ? (discover.categoriesUnmatched as string[]) : [];
      if (unmatched.length) lines.push(`Categorias sem correspondência no Mercado Livre: ${unmatched.join(", ")}.`);
    }
  }
  const score = obj(a.score);
  if (score) {
    if (score.ok === false) {
      ok = false;
      lines.push(`Avaliação falhou: ${typeof score.error === "string" ? score.error : "erro desconhecido"}.`);
    } else {
      lines.push(`Avaliação: ${num(score.evaluated)} oferta(s) avaliada(s), ${num(score.skippedNoEvidence)} aguardando histórico.`);
    }
  }
  if (lines.length === 0) lines.push("Rodada registrada sem detalhes.");
  return { ok, lines };
}
