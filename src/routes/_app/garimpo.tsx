import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader, inputClass } from "@/components/ui";
import {
  addCategory,
  addDefaultCategories,
  deleteCategory,
  listCategories,
  updateCategory,
  type Category,
} from "@/lib/data";
import { friendlyError } from "@/lib/errors";
import { SLUG_REGEX, slugify } from "@/lib/slug";
import { useAsync } from "@/lib/use-async";

export const Route = createFileRoute("/_app/garimpo")({ component: GarimpoPage });

const PRIORITIES = [
  { value: "0.25", label: "Baixa" },
  { value: "0.5", label: "Normal" },
  { value: "0.75", label: "Alta" },
  { value: "1", label: "Máxima" },
];

function GarimpoPage() {
  const { user } = Route.useRouteContext();
  const { data, error, loading, reload } = useAsync<Category[]>(listCategories);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setActionError(null);
    setBusy(true);
    try {
      await action();
      reload();
    } catch (e) {
      setActionError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  function onAdd(e: FormEvent) {
    e.preventDefault();
    const clean = name.trim();
    const slug = slugify(clean);
    if (!clean || !SLUG_REGEX.test(slug)) {
      setActionError("Digite um nome com letras ou números.");
      return;
    }
    void run(async () => {
      await addCategory(user.id, clean, slug);
      setName("");
    });
  }

  return (
    <>
      <PageHeader
        title="Garimpo de ofertas"
        subtitle="Defina quais categorias o Comissio deve acompanhar e a prioridade de cada uma."
      />

      <Card className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="amber">Busca automática ainda não conectada</Badge>
          <span className="text-sm text-slate-600">
            Depende da aprovação do app no Mercado Livre Developers e de confirmar o que a API oficial permite (Fase 1).
            Suas categorias já ficam salvas e serão usadas assim que a busca for ligada.
          </span>
        </div>
      </Card>

      <Card className="mb-6">
        <h2 className="mb-3 font-medium text-slate-900">Adicionar categoria</h2>
        <form onSubmit={onAdd} className="flex flex-wrap gap-2">
          <input
            aria-label="Nome da categoria"
            placeholder="Ex.: Games"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={`${inputClass} max-w-xs`}
            maxLength={80}
          />
          <Button type="submit" disabled={busy}>
            Adicionar
          </Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => run(() => addDefaultCategories(user.id))}>
            Adicionar as 12 categorias iniciais
          </Button>
        </form>
      </Card>

      {actionError ? <div className="mb-4"><ErrorBox message={actionError} /></div> : null}
      {loading ? <Loading /> : null}
      {error ? <ErrorBox message={error} /> : null}

      {data && data.length === 0 ? (
        <EmptyState title="Nenhuma categoria ainda">
          Use o botão <strong>Adicionar as 12 categorias iniciais</strong> ou crie as suas.
        </EmptyState>
      ) : null}

      {data && data.length > 0 ? (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Categoria</th>
                <th className="px-4 py-3 font-medium">Prioridade</th>
                <th className="px-4 py-3 font-medium">Ativa</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{c.name}</td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Prioridade de ${c.name}`}
                      value={String(Number(c.priority))}
                      disabled={busy}
                      onChange={(e) => run(() => updateCategory(c.id, { priority: Number(e.target.value) }))}
                      className={`${inputClass} max-w-[8rem]`}
                    >
                      {PRIORITIES.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Categoria ${c.name} ativa`}
                      checked={c.active}
                      disabled={busy}
                      onChange={(e) => run(() => updateCategory(c.id, { active: e.target.checked }))}
                      className="h-4 w-4 accent-brand-600"
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      variant="danger"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`Remover a categoria "${c.name}"?`)) void run(() => deleteCategory(c.id));
                      }}
                    >
                      Remover
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
    </>
  );
}
