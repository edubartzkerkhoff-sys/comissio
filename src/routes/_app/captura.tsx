import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Button, Card, ErrorBox, PageHeader, inputClass } from "@/components/ui";
import { readCaptureParams } from "@/lib/bookmarklet";
import { evaluateAndSubmit, listCategories, registerObservation } from "@/lib/data";
import { listedDiscountPct } from "@/lib/copy";
import { friendlyError } from "@/lib/errors";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { extractProductRef } from "@/lib/marketplace";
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
  const [listed, setListed] = useState(init.listedPrice);
  const [rating, setRating] = useState(init.rating);
  const [reviews, setReviews] = useState(init.reviews);
  const [sold, setSold] = useState(init.sold);
  const [categoryId, setCategoryId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ productId: string; cents: number } | null>(null);
  const [evaluation, setEvaluation] = useState<{ score: number; band: string; sent: boolean; manual: boolean } | null>(null);

  const cents = parseBRLToCents(price);
  const listedCents = listed.trim() ? parseBRLToCents(listed) : null;
  const pct = cents !== null ? listedDiscountPct({ priceCents: cents, listedPriceCents: listedCents }) : null;

  async function save() {
    setError(null);
    if (!title.trim()) return setError("Informe o título.");
    if (cents === null) return setError("Preço não reconhecido. Confira na página e digite, por exemplo, 1.299,90.");
    if (listed.trim() && listedCents === null) return setError("Preço “de” não reconhecido. Digite, por exemplo, 145,77, ou deixe em branco.");
    const ratingN = rating.trim() ? Number(rating.replace(",", ".")) : null;
    if (ratingN !== null && !(ratingN >= 0 && ratingN <= 5)) return setError("A nota deve estar entre 0 e 5.");
    const reviewsN = reviews.trim() ? Number(reviews.replace(/\./g, "")) : null;
    const soldN = sold.trim() ? Number(sold.replace(/\./g, "")) : null;
    for (const n of [reviewsN, soldN]) if (n !== null && (!Number.isInteger(n) || n < 0)) return setError("Avaliações e vendidos devem ser números inteiros.");
    setBusy(true);
    try {
      const productId = await registerObservation({
        externalId: extractProductRef(init.link)?.externalId ?? `manual-${slugify(title)}`,
        title: title.trim(),
        priceCents: cents,
        available: init.available,
        permalink: init.link || null,
        imageUrl: init.image || null,
        categoryId: categoryId || null,
        listedOriginalPriceCents: listedCents,
        ratingAverage: ratingN,
        ratingCount: reviewsN,
        soldCount: soldN,
      });
      setSaved({ productId, cents });
      const { result } = await evaluateAndSubmit(productId);
      setEvaluation({ score: result.score, band: result.bandLabel, sent: result.score >= 60 && init.available, manual: false });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendAnyway() {
    if (!saved) return;
    if (!window.confirm("Enviar esta oferta à Central de aprovação mesmo abaixo da nota mínima? A decisão é sua; o texto não vai alegar desconto comprovado.")) return;
    setBusy(true);
    setError(null);
    try {
      const { result } = await evaluateAndSubmit(saved.productId, { manualCuration: true });
      setEvaluation({ score: result.score, band: result.bandLabel, sent: true, manual: true });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const missing = [init.listedPrice ? "" : "preço “de”", init.rating ? "" : "nota", init.reviews ? "" : "avaliações", init.sold ? "" : "vendidos"].filter(Boolean);

  return (
    <>
      <PageHeader title="Capturar produto" subtitle="Dados lidos da página que você estava vendo. Confira antes de registrar: o preço da página pode ser o parcelado ou de outra variação." />
      <Card className="max-w-2xl space-y-4">
        {init.image ? <img src={init.image} alt="" className="h-24 w-24 rounded-lg border border-slate-200 object-contain" /> : null}
        {missing.length ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Não consegui ler: {missing.join(", ")}. Preencha à mão se aparecer na página; quanto mais completo, mais justa a nota.
          </p>
        ) : null}
        <label className="block text-sm">
          <span className="font-medium text-slate-700">Título</span>
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Preço à vista agora (R$)</span>
            <input className={inputClass} value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
          </label>
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Preço “de” riscado no anúncio (R$)</span>
            <input className={inputClass} value={listed} onChange={(e) => setListed(e.target.value)} inputMode="decimal" placeholder="opcional" />
          </label>
        </div>
        {pct !== null && listedCents !== null ? (
          <p className="text-sm text-slate-700">
            O anúncio mostra de <strong>{formatBRL(listedCents)}</strong> por <strong>{formatBRL(cents as number)}</strong> ({pct}% OFF).
            O post pode citar isso com a fonte “informado pelo anúncio”. O Comissio só chama de desconto comprovado quando o histórico de preços provar.
          </p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Nota (0–5)</span>
            <input className={inputClass} value={rating} onChange={(e) => setRating(e.target.value)} inputMode="decimal" />
          </label>
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Avaliações</span>
            <input className={inputClass} value={reviews} onChange={(e) => setReviews(e.target.value)} inputMode="numeric" />
          </label>
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Vendidos</span>
            <input className={inputClass} value={sold} onChange={(e) => setSold(e.target.value)} inputMode="numeric" />
          </label>
        </div>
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
        {!init.available ? <p className="text-sm text-red-700">A página indica produto indisponível: ele não vai à aprovação.</p> : null}
        {error ? <ErrorBox message={error} /> : null}
        {saved ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <p>Registrado: {formatBRL(saved.cents)}.</p>
            {evaluation ? (
              <>
                <p className="mt-1 font-medium">Nota {evaluation.score}/100 · {evaluation.band}.</p>
                {evaluation.sent ? (
                  <p className="mt-1">Oferta enviada à <Link to="/aprovacao" className="underline">Central de aprovação</Link>{evaluation.manual ? " por curadoria manual" : ""}.</p>
                ) : init.available ? (
                  <div className="mt-2">
                    <p>Abaixo da nota mínima (60) para ir sozinha à aprovação.</p>
                    <Button className="mt-2" variant="secondary" disabled={busy} onClick={sendAnyway}>Enviar à aprovação mesmo assim</Button>
                  </div>
                ) : null}
              </>
            ) : <p className="mt-1">Avaliando…</p>}
          </div>
        ) : null}
        <Button disabled={busy || saved !== null} onClick={save}>{busy && !saved ? "Salvando…" : "Registrar e avaliar"}</Button>
      </Card>
    </>
  );
}
