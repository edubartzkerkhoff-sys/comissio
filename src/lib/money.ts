const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Formata centavos inteiros como moeda brasileira (ex.: 123456 -> "R$ 1.234,56"). */
export function formatBRL(cents: number): string {
  return brl.format(cents / 100);
}

/**
 * Converte texto digitado em reais para centavos inteiros. Aceita "1.299,90", "1299,90", "1299.90", "R$ 50".
 * Devolve null quando não for um valor válido (> 0). Nunca usa ponto flutuante para o resultado final.
 */
export function parseBRLToCents(input: string): number | null {
  let s = input.replace(/R\$/gi, "").replace(/\s/g, "");
  if (!s || !/^[\d.,]+$/.test(s)) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0) {
    // vírgula é o separador decimal; pontos são milhar
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (lastDot >= 0) {
    const after = s.length - lastDot - 1;
    // "1.299" (milhar) vs "1299.90" (decimal)
    s = after === 3 && s.indexOf(".") === lastDot ? s.replace(/\./g, "") : s.replace(/\.(?=.*\.)/g, "");
  }
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const reais = Number(m[1]);
  const cents = Number((m[2] ?? "").padEnd(2, "0"));
  const total = reais * 100 + cents;
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}
