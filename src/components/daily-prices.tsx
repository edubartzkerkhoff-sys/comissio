import { useState } from "react";
import { Button, Card, ErrorBox, inputClass } from "@/components/ui";
import { registerObservation, type Product } from "@/lib/data";
import { friendlyError } from "@/lib/errors";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { isStale } from "@/lib/today";

/** Fila rápida do dia: produtos sem preço registrado hoje. Digite o preço de hoje ou confirme que continua igual. */
export function DailyPrices({ products, onChanged }: { products: Product[]; onChanged: (msg: string) => void }) {
  const due = products.filter((p) => p.current_price_cents !== null && isStale(p.last_seen_at));
  const [values, setValues] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (due.length === 0) return null;

  async function save(p: Product, cents: number) {
    setBusyId(p.id);
    setError(null);
    try {
      await registerObservation({ externalId: p.external_id, title: p.title, priceCents: cents, available: p.available });
      setValues((v) => ({ ...v, [p.id]: "" }));
      onChanged(`Preço de hoje registrado: ${formatBRL(cents)}.`);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card className="mb-6 border-brand-200 bg-brand-50/40">
      <p className="text-sm font-semibold text-ink">
        Preços de hoje: {due.length === 1 ? "falta 1 produto" : `faltam ${due.length} produtos`}
      </p>
      <p className="mt-1 text-sm text-slate-600">
        Abra o anúncio, veja o preço e registre. Se continua igual, use “Continua igual”. É essa rotina diária que constrói o histórico que comprova descontos.
      </p>
      {error ? <div className="mt-3"><ErrorBox message={error} /></div> : null}
      <ul className="mt-3 divide-y divide-slate-200">
        {due.slice(0, 15).map((p) => {
          const typed = values[p.id] ?? "";
          const cents = parseBRLToCents(typed);
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{p.title}</p>
                <p className="text-xs text-slate-500">
                  Último preço: {formatBRL(p.current_price_cents as number)}
                  {p.permalink ? (
                    <>
                      {" · "}
                      <a href={p.permalink} target="_blank" rel="noreferrer" className="text-brand-600 underline">abrir anúncio</a>
                    </>
                  ) : null}
                </p>
              </div>
              <input
                className={`${inputClass} w-28!`}
                value={typed}
                inputMode="decimal"
                placeholder="Preço hoje"
                aria-label={`Preço de hoje de ${p.title}`}
                onChange={(e) => setValues((v) => ({ ...v, [p.id]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && cents !== null) void save(p, cents);
                }}
              />
              <Button disabled={busyId === p.id || cents === null} onClick={() => cents !== null && void save(p, cents)}>Registrar</Button>
              <Button variant="secondary" disabled={busyId === p.id} onClick={() => void save(p, p.current_price_cents as number)}>Continua igual</Button>
            </li>
          );
        })}
      </ul>
      {due.length > 15 ? <p className="mt-2 text-xs text-slate-500">Mostrando 15 de {due.length}. Os demais aparecem conforme você registra.</p> : null}
    </Card>
  );
}
