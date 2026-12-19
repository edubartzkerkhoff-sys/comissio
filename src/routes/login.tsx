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
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-brand-900 p-12 text-white lg:flex">
        <div className="flex items-center gap-3 text-xl font-extrabold">
          <img src="/logo.png" alt="" className="h-10 w-10 rounded-xl" /> Comissio
        </div>
        <div>
          <p className="max-w-md text-4xl font-extrabold leading-tight tracking-tight">Só divulga o que o histórico de preço comprova.</p>
          <p className="mt-4 max-w-md text-brand-100/75">Ofertas pontuadas por regras claras, textos conferidos contra os dados reais e comissões separadas por situação.</p>
        </div>
        <div className="flex gap-1.5" aria-hidden="true">
          {[1, 2, 3].map((i) => (
            <span key={i} className="h-1.5 w-10 rounded-sm bg-signal" style={{ opacity: 0.4 + i * 0.2 }} />
          ))}
        </div>
      </section>
      <section className="flex items-center justify-center bg-paper px-6 py-12">
        <div className="w-full max-w-sm">
          <img src="/logo.png" alt="" className="h-12 w-12 rounded-xl lg:hidden" />
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-ink lg:mt-0">Entrar no Comissio</h1>
          <p className="mt-1 text-sm text-slate-600">Acesso restrito ao administrador.</p>
          <form onSubmit={onSubmit} className="mt-8 space-y-4">
            <div>
              <label htmlFor="email" className="mb-1 block text-sm font-medium text-slate-700">E-mail</label>
              <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor="password" className="mb-1 block text-sm font-medium text-slate-700">Senha</label>
              <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
            </div>
            {error ? <ErrorBox message={error} /> : null}
            <Button type="submit" disabled={loading} className="w-full">{loading ? "Entrando…" : "Entrar"}</Button>
          </form>
        </div>
      </section>
    </main>
  );
}
