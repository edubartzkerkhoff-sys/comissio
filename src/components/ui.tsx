import type { ButtonHTMLAttributes, ReactNode } from "react";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-tight text-ink">{title}</h1>
        {subtitle ? <p className="mt-1 max-w-2xl text-sm text-slate-600">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-slate-200/80 bg-white p-5 ${className}`}>{children}</div>;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" };

export function Button({ variant = "primary", className = "", ...props }: ButtonProps) {
  const styles = {
    primary: "bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:bg-slate-300",
    secondary: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:text-slate-400",
    danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50 disabled:text-red-300",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center rounded-lg px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed ${styles} ${className}`}
    />
  );
}

export function Badge({ tone = "slate", children }: { tone?: "green" | "amber" | "red" | "slate" | "blue"; children: ReactNode }) {
  const styles = {
    green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
    amber: "bg-amber-50 text-amber-800 ring-amber-600/20",
    red: "bg-red-50 text-red-700 ring-red-600/20",
    blue: "bg-sky-50 text-sky-700 ring-sky-600/20",
    slate: "bg-slate-100 text-slate-700 ring-slate-500/20",
  }[tone];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${styles}`}>{children}</span>;
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      {message}
    </div>
  );
}

export function Loading({ label = "Carregando…" }: { label?: string }) {
  return (
    <div className="space-y-3 py-4" role="status" aria-label={label}>
      <div className="h-16 animate-pulse rounded-xl bg-slate-200/60" />
      <div className="h-16 animate-pulse rounded-xl bg-slate-200/40" />
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white/70 px-6 py-10 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {children ? <div className="mx-auto mt-2 max-w-xl text-sm text-slate-600">{children}</div> : null}
    </div>
  );
}

const inputBase =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20";

export const inputClass = inputBase;

/** Medidor de evidência: quanto falta para o histórico poder comprovar um desconto (observações e dias). */
export function EvidenceMeter({ observations, needObservations, spanDays, needSpanDays }: { observations: number; needObservations: number; spanDays: number; needSpanDays: number }) {
  const ready = observations >= needObservations && spanDays >= needSpanDays;
  return (
    <div className="w-full min-w-44" aria-label={`${observations} de ${needObservations} observações, ${spanDays} de ${needSpanDays} dias`}>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: needObservations }, (_, i) => (
          <span key={i} className={`h-2 flex-1 rounded-sm ${i < observations ? (ready ? "bg-brand-600" : "bg-signal") : "bg-slate-200"}`} />
        ))}
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
        <div className={`h-full rounded-full ${ready ? "bg-brand-600" : "bg-signal"}`} style={{ width: `${Math.min(100, (spanDays / needSpanDays) * 100)}%` }} />
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {ready ? "Histórico suficiente" : `${Math.min(observations, needObservations)}/${needObservations} registros · ${Math.min(spanDays, needSpanDays)}/${needSpanDays} dias`}
      </p>
    </div>
  );
}
