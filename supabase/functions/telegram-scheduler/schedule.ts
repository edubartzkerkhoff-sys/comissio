/**
 * Horários fixos de postagem. Sem dependências (roda no Deno da função e no navegador/testes).
 * Todos os horários são "relógio de parede" no fuso do canal (ex.: America/Sao_Paulo).
 */

export const DEFAULT_POST_TIMES = ["09:00", "12:30", "15:00", "18:30", "21:00"];
/** Tolerância: um horário perdido (cron atrasado, função fora do ar) só é atendido até 90 min depois. */
export const DEFAULT_GRACE_MINUTES = 90;

const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** "9:00, 12h30 ; 15:00" -> ["09:00","12:30","15:00"] (ordenado, sem repetidos). Lança Error com mensagem em português se algo for inválido. */
export function parsePostTimes(input: string): string[] {
  const parts = input
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new Error("Informe pelo menos um horário, como 09:00.");
  const out = new Set<string>();
  for (const raw of parts) {
    const m = /^(\d{1,2})(?:[:h](\d{2}))?$/.exec(raw);
    if (!m) throw new Error(`Horário inválido: “${raw}”. Use o formato 09:00.`);
    const hh = String(Number(m[1])).padStart(2, "0");
    const mm = m[2] ?? "00";
    const t = `${hh}:${mm}`;
    if (!TIME_RE.test(t)) throw new Error(`Horário inválido: “${raw}”. Use horas de 00 a 23 e minutos de 00 a 59.`);
    out.add(t);
  }
  if (out.size > 24) throw new Error("No máximo 24 horários por dia.");
  return [...out].sort();
}

interface Parts {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
}

function localParts(date: Date, tz: string): Parts {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const get = (type: string) => Number(f.formatToParts(date).find((p) => p.type === type)?.value);
  return { y: get("year"), m: get("month"), d: get("day"), hh: get("hour"), mm: get("minute") };
}

/** Converte "dia + hora no relógio do fuso" para o instante UTC correspondente. */
export function zonedTimeToUtc(y: number, m: number, d: number, hh: number, mm: number, tz: string): Date {
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = localParts(new Date(guess), tz);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
    guess -= shown - wall;
  }
  return new Date(guess);
}

/** Todos os horários de ontem, hoje e amanhã (no fuso) como instantes UTC, em ordem. */
function slotsAround(now: Date, tz: string, times: string[]): Date[] {
  const today = localParts(now, tz);
  const out: Date[] = [];
  for (const offset of [-1, 0, 1]) {
    const base = new Date(Date.UTC(today.y, today.m - 1, today.d + offset));
    for (const t of times) {
      const [hh, mm] = t.split(":").map(Number) as [number, number];
      out.push(zonedTimeToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), hh!, mm!, tz));
    }
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}

/** O horário mais recente que já passou e ainda está dentro da tolerância (ou null se não há horário pendente). */
export function dueSlot(now: Date, tz: string, times: string[], graceMinutes = DEFAULT_GRACE_MINUTES): Date | null {
  const past = slotsAround(now, tz, times).filter((s) => s.getTime() <= now.getTime());
  const last = past[past.length - 1];
  if (!last) return null;
  return now.getTime() - last.getTime() <= graceMinutes * 60_000 ? last : null;
}

/** Próximo horário depois de `now` (para mostrar na tela). */
export function nextSlot(now: Date, tz: string, times: string[]): Date | null {
  return slotsAround(now, tz, times).find((s) => s.getTime() > now.getTime()) ?? null;
}
