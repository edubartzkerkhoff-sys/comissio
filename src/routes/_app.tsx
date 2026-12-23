import { Link, Outlet, createFileRoute, redirect, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { Card, ErrorBox } from "@/components/ui";
import { friendlyError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";

export const Route = createFileRoute("/_app")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await getSupabase().auth.getSession();
    if (!data.session) throw redirect({ to: "/login" });
    return { user: { id: data.session.user.id, email: data.session.user.email ?? "" } };
  },
  errorComponent: SetupError,
  component: AppLayout,
});

function SetupError({ error }: ErrorComponentProps) {
  return (
    <main className="mx-auto max-w-xl px-6 py-20">
      <Card>
        <h1 className="text-lg font-semibold">Não foi possível iniciar o painel</h1>
        <div className="mt-3">
          <ErrorBox message={friendlyError(error)} />
        </div>
        <a href="/login" className="mt-4 inline-block text-sm text-brand-600 underline">
          Ir para o login
        </a>
      </Card>
    </main>
  );
}

const linkBase =
  "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-brand-100/75 transition hover:bg-white/10 hover:text-white";
const linkActive = { className: "bg-white/12 text-white shadow-[inset_3px_0_0_var(--color-signal)]" };

function AppLayout() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  async function signOut() {
    await getSupabase().auth.signOut();
    await router.navigate({ to: "/login" });
  }

  const section = (slug: string, label: string, icon: string) => (
    <Link to="/$section" params={{ section: slug }} onClick={close} className={linkBase} activeProps={linkActive}>
      <Icon name={icon} /> {label}
    </Link>
  );
  const heading = (text: string) => <p className="px-3 pb-1 pt-5 text-xs font-semibold text-brand-100/45">{text}</p>;

  return (
    <div className="min-h-screen md:flex">
      {/* Barra superior (celular) */}
      <header className="sticky top-0 z-30 flex items-center justify-between bg-brand-900 px-4 py-3 text-white md:hidden">
        <span className="flex items-center gap-2 font-semibold">
          <img src="/logo.png" alt="" className="h-7 w-7 rounded-md" /> Comissio
        </span>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="Abrir menu"
          aria-expanded={open}
          className="rounded-md px-3 py-1.5 text-sm ring-1 ring-white/30"
        >
          Menu
        </button>
      </header>

      <aside
        className={`${open ? "block" : "hidden"} fixed inset-x-0 top-[52px] bottom-0 z-20 overflow-y-auto bg-brand-900 p-4 md:sticky md:top-0 md:block md:h-screen md:w-64 md:shrink-0 md:overflow-y-auto`}
      >
        <div className="mb-6 hidden items-center gap-2 px-2 text-lg font-semibold text-white md:flex">
          <img src="/logo.png" alt="" className="h-8 w-8 rounded-lg" /> Comissio
        </div>
        <nav className="space-y-0.5" aria-label="Menu principal">
          <Link to="/" activeOptions={{ exact: true }} onClick={close} className={linkBase} activeProps={linkActive}>
            <Icon name="home" /> Visão geral
          </Link>
          {heading("Encontrar")}
          <Link to="/garimpo" onClick={close} className={linkBase} activeProps={linkActive}>
            <Icon name="search" /> Garimpo de ofertas
          </Link>
          {section("produtos", "Produtos", "box")}
          {section("promocoes", "Promoções", "tag")}
          {heading("Divulgar")}
          <Link to="/aprovacao" onClick={close} className={linkBase} activeProps={linkActive}>
            <Icon name="check" /> Central de aprovação
          </Link>
          {section("links", "Links de afiliados", "link")}
          {section("publicacoes", "Publicações", "send")}
          <Link to="/fila" onClick={close} className={linkBase} activeProps={linkActive}>
            <Icon name="clock" /> Fila de publicação
          </Link>
          <Link to="/descobertas" onClick={close} className={linkBase} activeProps={linkActive}>
            <Icon name="search" /> Descobertas
          </Link>
          <Link to="/canais" onClick={close} className={linkBase} activeProps={linkActive}>
            <Icon name="radio" /> Canais
          </Link>
          {heading("Resultados")}
          {section("comissoes", "Comissões", "coins")}
          {section("relatorios", "Relatórios", "chart")}
          {heading("Sistema")}
          {section("ia", "Inteligência artificial", "spark")}
          {section("automacoes", "Automações", "bolt")}
          <Link to="/configuracoes" onClick={close} className={linkBase} activeProps={linkActive}>
            <Icon name="cog" /> Configurações
          </Link>
        </nav>
        <button
          type="button"
          onClick={signOut}
          className="mt-6 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-brand-100/70 hover:bg-white/10 hover:text-white"
        >
          <Icon name="out" /> Sair
        </button>
      </aside>

      <main className="min-w-0 flex-1 p-4 md:p-10">
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
