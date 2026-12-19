import { formatBRL } from "./money";

/** Fatos verificados que podem aparecer no texto. Nada fora daqui entra na mensagem. */
export interface CopyFacts {
  title: string;
  priceCents: number;
  /** Só preenchido quando o desconto foi COMPROVADO pelo histórico (nunca o preço “de” da página). */
  verifiedDiscountPct: number | null;
  referencePriceCents: number | null;
  affiliateUrl: string;
}

export const DISCLOSURE = "Publicidade: este post tem link de afiliado e posso ganhar comissão se você comprar. Preço e disponibilidade podem mudar.";

/** Texto determinístico (sem IA): só título, preço atual, desconto comprovado, link e aviso de publicidade. */
export function buildCopy(f: CopyFacts): string {
  const lines = [`🔥 ${f.title.trim()}`, `💰 ${formatBRL(f.priceCents)}`];
  if (f.verifiedDiscountPct !== null && f.referencePriceCents !== null && f.verifiedDiscountPct > 0) {
    lines.push(
      `📉 ${formatPct(f.verifiedDiscountPct)} abaixo da mediana de preço que acompanhamos (${formatBRL(f.referencePriceCents)}).`,
    );
  }
  lines.push(`👉 ${f.affiliateUrl}`, "", DISCLOSURE);
  return lines.join("\n");
}

const formatPct = (n: number) => `${String(Math.round(n * 10) / 10).replace(".", ",")}%`;

export interface CopyCheck {
  ok: boolean;
  problems: string[];
}

/**
 * Valida um texto (inclusive editado à mão) contra os fatos: aviso de publicidade, link exato,
 * e NENHUM valor em reais ou percentual que não esteja nos fatos.
 */
export function validateCopy(text: string, f: CopyFacts): CopyCheck {
  const problems: string[] = [];
  if (!/publicidade/i.test(text)) problems.push("Falta o aviso de publicidade (“Publicidade: …”).");
  if (!text.includes(f.affiliateUrl)) problems.push("O link de afiliado não aparece exatamente como foi salvo.");

  const allowedMoney = new Set<string>([formatBRL(f.priceCents)]);
  if (f.referencePriceCents !== null && f.verifiedDiscountPct !== null) allowedMoney.add(formatBRL(f.referencePriceCents));
  const norm = (s: string) => s.replace(/\u00a0/g, " ");
  const textNorm = norm(text);
  const allowedNorm = new Set([...allowedMoney].map(norm));
  for (const m of textNorm.matchAll(/R\$\s?\d[\d.]*(?:,\d{1,2})?/g)) {
    const found = m[0].replace(/R\$\s?/, "R$ ");
    if (![...allowedNorm].some((a) => a.replace(/R\$\s?/, "R$ ") === found)) {
      problems.push(`Valor ${m[0]} não confere com os dados verificados.`);
    }
  }
  const pcts = [...textNorm.matchAll(/(\d+(?:[.,]\d+)?)\s?%/g)];
  if (pcts.length) {
    if (f.verifiedDiscountPct === null) problems.push("O texto cita porcentagem, mas não há desconto comprovado.");
    else {
      const allowed = formatPct(f.verifiedDiscountPct).replace("%", "");
      for (const p of pcts) {
        if ((p[1] as string).replace(".", ",") !== allowed) problems.push(`A porcentagem ${p[0]} não confere com o desconto comprovado (${formatPct(f.verifiedDiscountPct)}).`);
      }
    }
  }
  return { ok: problems.length === 0, problems };
}
