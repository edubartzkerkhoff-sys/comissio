import { useMemo, useState } from "react";
import { Button, Card, ErrorBox, inputClass } from "@/components/ui";
import { importProducts, type ProductImportOutcome } from "@/lib/data-affiliate";
import { parseBulkLines } from "@/lib/bulk-products";
import { friendlyError } from "@/lib/errors";
import { formatBRL } from "@/lib/money";

const EXAMPLE = `https://produto.mercadolivre.com.br/MLB-3123456789-fone-bluetooth-sem-fio-_JM ; 89,90
Notebook Lenovo IdeaPad ; 3.879,00 ; https://produto.mercadolivre.com.br/MLB-3987654321-notebook-_JM`;

/** Cadastro rápido: cole várias linhas (link + preço, com título opcional) e registre todas de uma vez. */
export function BulkAdd({ onDone }: { onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ProductImportOutcome | null>(null);
  const parsed = useMemo(() => parseBulkLines(text), [text]);

  async function run() {
    if (parsed.rows.length === 0) return;
    if (parsed.rows.length > 200) return setError("Máximo de 200 produtos por vez.");
    setBusy(true);
    setError(null);
    try {
      const res = await importProducts(parsed.rows, [], (d, t) => setProgress([d, t]));
      setOutcome(res);
      onDone(`${res.ok} produto(s) registrado(s) com o preço de hoje${res.failed.length ? `, ${res.failed.length} com erro` : ""}.`);
      if (res.failed.length === 0) setText("");
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Colar vários produtos</Button>;
  return (
    <Card className="w-full">
      <p className="text-sm font-semibold text-ink">Colar vários produtos de uma vez</p>
      <p className="mt-1 text-sm text-slate-600">
        Uma linha por produto: o <strong>link do anúncio</strong> e o <strong>preço atual</strong>, separados por “;”. O título é opcional quando o link já traz o nome.
        O Comissio não abre o anúncio por você, então o preço vem do que você colar. Cada linha vira uma observação de preço de hoje.
      </p>
      <textarea
        className={`${inputClass} mt-3 h-40 font-mono text-xs`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOutcome(null);
        }}
        placeholder={EXAMPLE}
        spellCheck={false}
        aria-label="Linhas de produtos"
      />
      {error ? <div className="mt-3"><ErrorBox message={error} /></div> : null}
      {text.trim() ? (
        <div className="mt-3 text-sm text-slate-700">
          <p>
            {parsed.rows.length} produto(s) reconhecido(s)
            {parsed.errors.length ? `, ${parsed.errors.length} linha(s) com problema (serão ignoradas)` : ""}.
          </p>
          {parsed.rows.length ? (
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {parsed.rows.slice(0, 8).map((r) => (
                <li key={r.externalId} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate">
                    {r.title}
                    {r.titleFromLink ? <span className="ml-2 text-xs text-amber-700">título tirado do link, confira</span> : null}
                  </span>
                  <span className="tabular-nums font-medium">{formatBRL(r.priceCents)}</span>
                </li>
              ))}
              {parsed.rows.length > 8 ? <li className="px-3 py-2 text-slate-500">… e mais {parsed.rows.length - 8}.</li> : null}
            </ul>
          ) : null}
          {parsed.errors.length ? (
            <ul className="mt-2 list-disc pl-5 text-slate-600">
              {parsed.errors.slice(0, 8).map((e) => <li key={e.line}>Linha {e.line}: {e.message}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}
      {outcome?.failed.length ? (
        <ul className="mt-3 list-disc pl-5 text-sm text-red-700">
          {outcome.failed.slice(0, 8).map((f) => <li key={f.line}>Linha {f.line}: {f.message}</li>)}
        </ul>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={busy || parsed.rows.length === 0} onClick={run}>
          {busy ? `Registrando ${progress?.[0] ?? 0}/${progress?.[1] ?? parsed.rows.length}…` : `Registrar ${parsed.rows.length || ""} produto(s)`}
        </Button>
        <Button variant="secondary" onClick={() => setOpen(false)}>Fechar</Button>
      </div>
    </Card>
  );
}
