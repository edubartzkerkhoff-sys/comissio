import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { BulkAdd } from "@/components/bulk-add";
import { DailyPrices } from "@/components/daily-prices";
import { ProductImport } from "@/components/product-import";
import { Badge, Button, Card, EmptyState, ErrorBox, EvidenceMeter, Loading, PageHeader, inputClass } from "@/components/ui";
import { evidenceFromStats } from "@/lib/today";
import {
  deleteProduct,
  evaluateAndSubmit,
  listCategories,
  listProducts,
  registerObservation,
  type Product,
} from "@/lib/data";
import { flagLabel } from "@/lib/evaluation";
import { friendlyError } from "@/lib/errors";
import { formatBRL, parseBRLToCents } from "@/lib/money";
import { extractProductRef } from "@/lib/marketplace";
import type { ScoreResult } from "@/lib/scoring";
import { slugify } from "@/lib/slug";
import { MarketplaceBadge } from "@/components/marketplace-badge";
import { marketplaceOfExternalId } from "@/lib/marketplace";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/produtos")({ component: ProductsPage });

function ProductsPage() {
  const products = useAsync(listProducts);
  const categories = useAsync(listCategories);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  return (
    <>
      <PageHeader
        title="Produtos"
        subtitle="Cadastro manual com observações de preço. Cada preço registrado vira uma evidência com a data de agora; o desconto só é comprovado com histórico suficiente."
      />
      {notice ? <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div> : null}
      {actionError ? <div className="mb-4"><ErrorBox message={actionError} /></div> : null}

      <DailyPrices
        products={products.data ?? []}
        onChanged={(msg) => {
          setActionError(null);
          setNotice(msg);
          products.reload();
        }}
      />

      <div className="mb-4 flex flex-wrap items-start gap-2">
        <BulkAdd
          onDone={(msg) => {
            setActionError(null);
            setNotice(msg);
            products.reload();
          }}
        />
        <ProductImport
          categories={categories.data ?? []}
          onDone={(msg) => {
            setActionError(null);
            setNotice(msg);
            products.reload();
          }}
        />
        <NewProductForm
          categories={categories.data ?? []}
          onDone={(msg) => {
            setActionError(null);
            setNotice(msg);
            products.reload();
          }}
          onError={setActionError}
        />
      </div>

      <div className="mt-6">
        {products.loading ? <Loading /> : null}
        {products.error ? <ErrorBox message={products.error} /> : null}
        {products.data && products.data.length === 0 ? (
          <EmptyState title="Nenhum produto cadastrado">
            Cadastre um produto acima. Para o sistema comprovar descontos, registre o preço de novo ao longo dos dias (mínimo de 6 registros em pelo menos 14 dias).
          </EmptyState>
        ) : null}
        <div className="space-y-3">
          {products.data?.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              categoryName={categories.data?.find((c) => c.id === p.category_id)?.name ?? null}
              onChanged={(msg) => {
                setActionError(null);
                setNotice(msg);
                products.reload();
              }}
              onError={(m) => {
                setNotice(null);
                setActionError(m);
              }}
            />
          ))}
        </div>
      </div>
    </>
  );
}

function NewProductForm({
  categories,
  onDone,
  onError,
}: {
  categories: Array<{ id: string; name: string }>;
  onDone: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    link: "", title: "", price: "", listed: "", categoryId: "", image: "", seller: "", rating: "", ratingCount: "", sold: "", available: true,
  });
  const set = (k: keyof typeof f, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const price = parseBRLToCents(f.price);
    if (!f.title.trim()) return onError("Informe o título do produto.");
    if (price === null) return onError("Preço inválido. Use por exemplo 1.299,90.");
    let listed: number | null = null;
    if (f.listed.trim()) {
      listed = parseBRLToCents(f.listed);
      if (listed === null) return onError("Preço “de” inválido.");
    }
    const rating = f.rating.trim() ? Number(f.rating.replace(",", ".")) : null;
    if (rating !== null && !(rating >= 0 && rating <= 5)) return onError("A nota deve estar entre 0 e 5.");
    const ratingCount = f.ratingCount.trim() ? Number(f.ratingCount) : null;
    const sold = f.sold.trim() ? Number(f.sold) : null;
    for (const n of [ratingCount, sold]) if (n !== null && (!Number.isInteger(n) || n < 0)) return onError("Quantidades devem ser números inteiros.");

    const externalId = extractProductRef(f.link)?.externalId ?? extractProductRef(f.title)?.externalId ?? `manual-${slugify(f.title)}`;
    setBusy(true);
    try {
      await registerObservation({
        externalId,
        title: f.title.trim(),
        priceCents: price,
        available: f.available,
        permalink: f.link.trim() || null,
        imageUrl: f.image.trim() || null,
        sellerName: f.seller.trim() || null,
        categoryId: f.categoryId || null,
        listedOriginalPriceCents: listed,
        ratingAverage: rating,
        ratingCount,
        soldCount: sold,
      });
      setF({ link: "", title: "", price: "", listed: "", categoryId: "", image: "", seller: "", rating: "", ratingCount: "", sold: "", available: true });
      setOpen(false);
      onDone(`Produto registrado com preço ${formatBRL(price)} (observação de hoje).`);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return <Button onClick={() => setOpen(true)}>Cadastrar produto</Button>;
  }
  return (
    <Card className="w-full">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2 text-sm">
          <span className="font-medium text-slate-700">Link do anúncio (opcional)</span>
          <input className={inputClass} value={f.link} onChange={(e) => set("link", e.target.value)} placeholder="https://produto.mercadolivre.com.br/MLB-… ou https://shopee.com.br/…-i.123.456" />
          <span className="text-xs text-slate-500">Se o link tiver o código do produto (MLB… no Mercado Livre, -i.NÚMERO.NÚMERO na Shopee), ele identifica o produto e permite registrar novos preços depois.</span>
        </label>
        <label className="sm:col-span-2 text-sm">
          <span className="font-medium text-slate-700">Título *</span>
          <input className={inputClass} value={f.title} onChange={(e) => set("title", e.target.value)} required />
        </label>
        <label className="text-sm">
          <span className="font-medium text-slate-700">Preço atual (R$) *</span>
          <input className={inputClass} value={f.price} onChange={(e) => set("price", e.target.value)} inputMode="decimal" placeholder="1.299,90" required />
        </label>
        <label className="text-sm">
          <span className="font-medium text-slate-700">Preço “de” da página (opcional, só informativo)</span>
          <input className={inputClass} value={f.listed} onChange={(e) => set("listed", e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-sm">
          <span className="font-medium text-slate-700">Categoria</span>
          <select className={inputClass} value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
            <option value="">Sem categoria</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="font-medium text-slate-700">Link da imagem (opcional)</span>
          <input className={inputClass} value={f.image} onChange={(e) => set("image", e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="font-medium text-slate-700">Nota (0–5)</span>
          <input className={inputClass} value={f.rating} onChange={(e) => set("rating", e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-sm">
          <span className="font-medium text-slate-700">Nº de avaliações</span>
          <input className={inputClass} value={f.ratingCount} onChange={(e) => set("ratingCount", e.target.value)} inputMode="numeric" />
        </label>
        <label className="text-sm">
          <span className="font-medium text-slate-700">Vendidos</span>
          <input className={inputClass} value={f.sold} onChange={(e) => set("sold", e.target.value)} inputMode="numeric" />
        </label>
        <label className="text-sm">
          <span className="font-medium text-slate-700">Vendedor</span>
          <input className={inputClass} value={f.seller} onChange={(e) => set("seller", e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={f.available} onChange={(e) => set("available", e.target.checked)} />
          <span className="text-slate-700">Disponível para compra</span>
        </label>
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" disabled={busy}>{busy ? "Salvando…" : "Salvar produto"}</Button>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button>
        </div>
      </form>
    </Card>
  );
}

function ProductCard({
  product: p,
  categoryName,
  onChanged,
  onError,
}: {
  product: Product;
  categoryName: string | null;
  onChanged: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [newPrice, setNewPrice] = useState("");
  const [result, setResult] = useState<{ r: ScoreResult; status: string } | null>(null);

  async function observe() {
    const cents = parseBRLToCents(newPrice);
    if (cents === null) return onError("Preço inválido. Use por exemplo 1.299,90.");
    setBusy(true);
    try {
      await registerObservation({
        externalId: p.external_id,
        title: p.title,
        priceCents: cents,
        available: p.available,
      });
      setNewPrice("");
      setResult(null);
      onChanged(`Novo preço registrado: ${formatBRL(cents)}.`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function evaluate() {
    setBusy(true);
    try {
      const { result: r } = await evaluateAndSubmit(p.id);
      setResult({ r, status: r.score >= 60 && p.available ? "enviada à Central de aprovação" : "pontuada, abaixo do mínimo para aprovação" });
      onChanged(`Oferta ${r.score >= 60 && p.available ? "enviada à Central de aprovação" : "pontuada"} (${r.score}/100).`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendAnyway() {
    const ok = window.confirm(
      "Enviar esta oferta à Central de aprovação mesmo abaixo da nota mínima?\n\n" +
        "A decisão é sua: a nota e os avisos reais continuam registrados e o texto nunca vai dizer que há desconto sem o histórico comprovar.",
    );
    if (!ok) return;
    setBusy(true);
    try {
      const { result: r } = await evaluateAndSubmit(p.id, { manualCuration: true });
      setResult({ r, status: "enviada à Central de aprovação por curadoria manual" });
      onChanged(`Oferta enviada à Central de aprovação por curadoria manual (nota ${r.score}/100).`);
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Remover “${p.title}” e todo o histórico de preços?`)) return;
    setBusy(true);
    try {
      await deleteProduct(p.id);
      onChanged("Produto removido.");
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start gap-4">
        {p.image_url ? (
          <img src={p.image_url} alt="" className="h-16 w-16 rounded-lg border border-slate-200 object-contain" />
        ) : (
          <div className="h-16 w-16 rounded-lg bg-slate-100" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-900">{p.title}</p>
          <p className="mt-1 text-sm text-slate-600">
            {p.current_price_cents !== null ? formatBRL(p.current_price_cents) : "sem preço"}
            {categoryName ? ` · ${categoryName}` : ""}
            {p.permalink ? (
              <>
                {" · "}
                <a href={p.permalink} target="_blank" rel="noreferrer" className="text-brand-600 underline">abrir anúncio</a>
              </>
            ) : null}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge tone={p.available ? "green" : "red"}>{p.available ? "Disponível" : "Indisponível"}</Badge>
            {marketplaceOfExternalId(p.external_id) ? <MarketplaceBadge marketplace={marketplaceOfExternalId(p.external_id) as "mercadolivre" | "shopee"} /> : null}
          </div>
          <div className="mt-3 max-w-xs"><EvidenceMeter {...evidenceFromStats(p.observations, p.first_observed_at)} /></div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <input
            className={`${inputClass} w-32!`}
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
            placeholder="Preço hoje"
            inputMode="decimal"
            aria-label="Novo preço observado"
          />
          <Button variant="secondary" disabled={busy || !newPrice.trim()} onClick={observe}>Registrar preço</Button>
          <Button disabled={busy || p.current_price_cents === null} onClick={evaluate}>Avaliar oferta</Button>
          <Button variant="danger" disabled={busy} onClick={remove}>Remover</Button>
        </div>
      </div>
      {result ? (
        <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
          <p className="font-medium text-slate-900">Pontuação {result.r.score}/100 · {result.r.bandLabel} — {result.status}.</p>
          {result.r.discount.reasons.length ? <p className="mt-1">{result.r.discount.reasons.join(" ")}</p> : null}
          {result.r.discount.verified ? <p className="mt-1">Desconto comprovado: {result.r.discount.verifiedDiscountPct}% sobre a mediana histórica.</p> : null}
          {result.r.flags.length ? (
            <ul className="mt-2 list-disc pl-5 text-slate-600">
              {result.r.flags.map((fl) => <li key={fl}>{flagLabel(fl)}</li>)}
            </ul>
          ) : null}
          {result.r.score < 60 && p.available && !result.status.includes("curadoria") ? (
            <div className="mt-3">
              <Button variant="secondary" disabled={busy} onClick={sendAnyway}>Enviar à aprovação mesmo assim</Button>
              <p className="mt-1 text-xs text-slate-500">Curadoria manual: você decide divulgar. O texto não vai alegar desconto que o histórico não provou.</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
