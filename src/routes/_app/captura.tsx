import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button, Card, ErrorBox, PageHeader, inputClass } from "@/components/ui";
import { readCaptureParams } from "@/lib/bookmarklet";
import { listCategories, registerObservation } from "@/lib/data";
import { friendlyError } from "@/lib/errors";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { extractMlItemId } from "@/lib/ml-url";
import { slugify } from "@/lib/slug";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/captura")({
  validateSearch: (s: Record<string, unknown>) => s,
  component: CapturePage,
});

function CapturePage() {
  const raw = Route.useSearch();
  const init = readCaptureParams(raw);
  const categories = useAsync(listCategories);
  const [title, setTitle] = useState(init.title);
  const [price, setPrice] = useState(init.price);
  const [categoryId, setCategoryId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function save() {
    setError(null);
    const cents = parseBRLToCents(price);
    if (!title.trim()) return setError("Informe o título.");
    if (cents === null) return setError("Preço não reconhecido. Confira na página e digite, por exemplo, 1.299,90.");
    setBusy(true);
    try {
      await registerObservation({
        externalId: extractMlItemId(init.link) ?? `manual-${slugify(title)}`,
        title: title.trim(),
        priceCents: cents,
        available: true,
        permalink: init.link || null,
        imageUrl: init.image || null,
        categoryId: categoryId || null,
      });
      setDone(`Registrado: ${formatBRL(cents)}. Você pode fechar esta aba.`);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Capturar produto" subtitle="Dados lidos da página que você estava vendo. Confira antes de registrar: o preço da página pode ser o parcelado ou de outra variação." />
      <Card className="max-w-2xl space-y-4">
        {init.image ? <img src={init.image} alt="" className="h-24 w-24 rounded-lg border border-slate-200 object-contain" /> : null}
        <label className="block text-sm">
          <span className="font-medium text-slate-700">Título</span>
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="block text-sm">
          <span className="font-medium text-slate-700">Preço à vista agora (R$)</span>
          <input className={inputClass} value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
        </label>
        <label className="block text-sm">
          <span className="font-medium text-slate-700">Categoria</span>
          <select className={inputClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Sem categoria</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        {init.link ? <p className="break-all text-xs text-slate-500">{init.link}</p> : <p className="text-xs text-amber-800">Sem link da página: o produto ficará sem código do anúncio e não poderá ser atualizado automaticamente.</p>}
        {error ? <ErrorBox message={error} /> : null}
        {done ? <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{done}</p> : null}
        <Button disabled={busy || done !== null} onClick={save}>Registrar preço</Button>
      </Card>
    </>
  );
}
