import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Badge, Button, Card, ErrorBox, PageHeader } from "@/components/ui";
import { buildBookmarklet } from "@/lib/bookmarklet";
import { checkDatabase, getLastWorkerRun, type DbCheck } from "@/lib/data";
import { describeRun } from "@/lib/worker-status";
import { useAsync } from "@/lib/use-async";
import { friendlyError } from "@/lib/errors";

export const Route = createFileRoute("/_app/configuracoes")({ component: SettingsPage });

function SettingsPage() {
  const { user } = Route.useRouteContext();
  const [checks, setChecks] = useState<DbCheck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const lastRun = useAsync(getLastWorkerRun);
  const [copied, setCopied] = useState(false);
  const bookmarklet = typeof window === "undefined" ? "" : buildBookmarklet(window.location.origin);
  const run = lastRun.data ? describeRun(lastRun.data.after) : null;

  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "";
  let host = "não configurado";
  try {
    host = new URL(supabaseUrl).host;
  } catch {
    /* mantém o texto padrão */
  }

  async function verify() {
    setError(null);
    setRunning(true);
    try {
      setChecks(await checkDatabase());
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <PageHeader title="Configurações" subtitle="Conta, conexão com o banco e verificação das migrations." />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="font-medium text-slate-900">Conta</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">E-mail</dt>
              <dd className="font-medium text-slate-900">{user.email}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Projeto Supabase</dt>
              <dd className="font-medium text-slate-900">{host}</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-slate-500">
            Dica de segurança: no painel do Supabase, desative “Allow new users to sign up” (Authentication). Este é um sistema de
            um único administrador.
          </p>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-medium text-slate-900">Banco de dados</h2>
            <Button variant="secondary" onClick={verify} disabled={running}>
              {running ? "Verificando…" : "Verificar migrations"}
            </Button>
          </div>
          {error ? <div className="mt-3"><ErrorBox message={error} /></div> : null}
          {checks ? (
            <ul className="mt-3 space-y-2 text-sm">
              {checks.map((c) => (
                <li key={c.label} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-700">{c.label}</span>
                  <Badge tone={c.ok ? "green" : "red"}>{c.ok ? "OK" : "Faltando"}</Badge>
                  {!c.ok && c.detail ? <span className="basis-full text-xs text-red-700">{c.detail}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-500">Clique para conferir se as migrations (1 a 5) estão aplicadas neste banco. A migration 6 (conta da Shopee) não tem verificação aqui: o app avisa ao salvar a conta, se faltar.</p>
          )}
        </Card>

        <Card>
          <h2 className="font-medium text-slate-900">Automação de preços e ofertas</h2>
          {lastRun.loading ? <p className="mt-3 text-sm text-slate-500">Carregando…</p> : null}
          {lastRun.error ? <div className="mt-3"><ErrorBox message={lastRun.error} /></div> : null}
          {!lastRun.loading && !lastRun.error && !lastRun.data ? (
            <p className="mt-3 text-sm text-slate-600">O worker automático ainda não rodou. Veja o passo a passo em docs/WORKER.md (precisa da aprovação do app no Mercado Livre para consultar preços).</p>
          ) : null}
          {lastRun.data && run ? (
            <div className="mt-3 text-sm">
              <p className="text-slate-500">Última rodada: {new Date(lastRun.data.created_at).toLocaleString("pt-BR")} <Badge tone={run.ok ? "green" : "red"}>{run.ok ? "sem falhas" : "com falhas"}</Badge></p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
                {run.lines.map((l) => <li key={l}>{l}</li>)}
              </ul>
            </div>
          ) : null}
        </Card>

        <Card>
          <h2 className="font-medium text-slate-900">Captura rápida pelo navegador</h2>
          <p className="mt-2 text-sm text-slate-600">
            Em uma página de produto, um clique envia título, preço e link para o Comissio conferir e registrar. Para instalar: crie um favorito novo no Brave, dê o nome “Capturar no Comissio” e cole o código abaixo no campo do endereço (URL).
          </p>
          <textarea readOnly value={bookmarklet} className="mt-3 h-24 w-full rounded-lg border border-slate-300 bg-slate-50 p-2 font-mono text-xs" aria-label="Código do favorito de captura" />
          <Button
            variant="secondary"
            className="mt-2"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(bookmarklet);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? "Copiado" : "Copiar código"}
          </Button>
          <p className="mt-2 text-xs text-slate-500">Funciona só quando você clica. O favorito aponta para este endereço do Comissio ({typeof window === "undefined" ? "" : window.location.origin}); se você publicar o app em outro endereço, copie o código de novo por lá.</p>
        </Card>
      </div>
    </>
  );
}
