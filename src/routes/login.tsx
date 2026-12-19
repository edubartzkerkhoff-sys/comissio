import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Button, ErrorBox, inputClass } from "@/components/ui";
import { friendlyError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";

export const Route = createFileRoute("/login")({
  // A sessão vive no navegador; renderizar só no cliente evita divergência com o servidor.
  ssr: false,
  beforeLoad: async () => {
    try {
      const { data } = await getSupabase().auth.getSession();
      if (data.session) throw redirect({ to: "/" });
    } catch (e) {
      // Sem chaves no .env: a própria tela de login mostra o aviso ao tentar entrar.
      if (e instanceof Error && e.message === "CONFIG_AUSENTE") return;
      throw e;
    }
  },
  component: LoginPage,
});

function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { error: authError } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
      if (authError) throw authError;
      await router.navigate({ to: "/" });
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-900 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        <img src="/logo.png" alt="" className="mx-auto h-14 w-14 rounded-xl" />
        <h1 className="mt-4 text-center text-xl font-semibold text-slate-900">Entrar no Comissio</h1>
        <p className="mt-1 text-center text-sm text-slate-500">Acesso restrito ao administrador.</p>

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="mb-1 block text-sm font-medium text-slate-700">
              E-mail
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="password" className="mb-1 block text-sm font-medium text-slate-700">
              Senha
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
            />
          </div>
          {error ? <ErrorBox message={error} /> : null}
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? "Entrando…" : "Entrar"}
          </Button>
        </form>
      </div>
    </main>
  );
}
