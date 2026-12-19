import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Badge, Button, Card, ErrorBox, PageHeader } from "@/components/ui";
import { checkDatabase, type DbCheck } from "@/lib/data";
import { friendlyError } from "@/lib/errors";

export const Route = createFileRoute("/_app/configuracoes")({ component: SettingsPage });

function SettingsPage() {
  const { user } = Route.useRouteContext();
  const [checks, setChecks] = useState<DbCheck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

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
            <p className="mt-3 text-sm text-slate-500">Clique para conferir se as migrations 1 e 2 estão aplicadas neste banco.</p>
          )}
        </Card>
      </div>
    </>
  );
}
