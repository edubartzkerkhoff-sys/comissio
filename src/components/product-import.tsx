import { useState } from "react";
import { Button, Card, ErrorBox } from "@/components/ui";
import { importProducts, type ProductImportOutcome } from "@/lib/data-affiliate";
import { parseCsv } from "@/lib/csv";
import { friendlyError } from "@/lib/errors";
import { parseProductRows, type ProductImportResult } from "@/lib/import-products";

export function ProductImport({ categories, onDone }: { categories: Array<{ id: string; name: string }>; onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [parsed, setParsed] = useState<ProductImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [outcome, setOutcome] = useState<ProductImportOutcome | null>(null);

  async function onFile(file: File | undefined) {
    setError(null);
    setOutcome(null);
    setParsed(null);
    if (!file) return;
    if (file.size > 2_000_000) return setError("Arquivo grande demais (máximo 2 MB).");
    const table = parseCsv(await file.text());
    const result = parseProductRows(table);
    if (result.missingColumns.length) return setError(`Faltam colunas obrigatórias: ${result.missingColumns.join(", ")}.`);
    if (result.rows.length > 500) return setError("Máximo de 500 produtos por arquivo.");
    setParsed(result);
  }

  async function run() {
    if (!parsed) return;
    setBusy(true);
    setError(null);
    try {
      const res = await importProducts(parsed.rows, categories, (d, t) => setProgress([d, t]));
      setOutcome(res);
      onDone(`Importação concluída: ${res.ok} produto(s) registrado(s)${res.failed.length ? `, ${res.failed.length} com erro` : ""}.`);
      setParsed(null);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Importar planilha (CSV)</Button>;
  return (
    <Card className="w-full">
      <p className="text-sm font-medium text-slate-900">Importar produtos de uma planilha CSV</p>
      <p className="mt-1 text-sm text-slate-600">
        Colunas aceitas: <strong>titulo</strong> e <strong>preco</strong> (obrigatórias); link, categoria, nota, avaliacoes, vendidos, imagem, preco de, disponivel (opcionais). Separador “;” ou “,”.
        Cada linha registra uma observação de preço de hoje (mesmo preço em menos de 6 horas não conta de novo).
      </p>
      <input type="file" accept=".csv,text/csv" className="mt-3 block text-sm" onChange={(e) => void onFile(e.target.files?.[0])} />
      {error ? <div className="mt-3"><ErrorBox message={error} /></div> : null}
      {parsed ? (
        <div className="mt-3 text-sm text-slate-700">
          <p>{parsed.rows.length} produto(s) válido(s){parsed.errors.length ? `, ${parsed.errors.length} linha(s) com problema (serão ignoradas)` : ""}.</p>
          {parsed.errors.length ? (
            <ul className="mt-1 list-disc pl-5 text-slate-600">
              {parsed.errors.slice(0, 10).map((e) => <li key={e.line}>Linha {e.line}: {e.message}</li>)}
            </ul>
          ) : null}
          <Button className="mt-3" disabled={busy || parsed.rows.length === 0} onClick={run}>
            {busy ? `Importando ${progress?.[0] ?? 0}/${progress?.[1] ?? parsed.rows.length}…` : `Importar ${parsed.rows.length} produto(s)`}
          </Button>
        </div>
      ) : null}
      {outcome ? (
        <div className="mt-3 text-sm text-slate-700">
          <p>{outcome.ok} registrado(s).</p>
          {outcome.unknownCategories.length ? <p className="mt-1">Categorias não encontradas (produtos ficaram sem categoria): {outcome.unknownCategories.join(", ")}.</p> : null}
          {outcome.failed.length ? <ul className="mt-1 list-disc pl-5">{outcome.failed.slice(0, 10).map((f) => <li key={f.line}>Linha {f.line}: {f.message}</li>)}</ul> : null}
        </div>
      ) : null}
      <Button className="mt-3" variant="secondary" onClick={() => setOpen(false)}>Fechar</Button>
    </Card>
  );
}
