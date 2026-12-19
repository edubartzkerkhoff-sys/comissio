import { createFileRoute } from "@tanstack/react-router";
import { Badge, Card, PageHeader } from "@/components/ui";
import { SECTIONS } from "@/lib/sections";

export const Route = createFileRoute("/_app/$section")({ component: SectionPlaceholder });

/** Tela honesta para módulos que ainda não existem: sem botões de enfeite, dizendo a fase prevista. */
function SectionPlaceholder() {
  const { section } = Route.useParams();
  const info = SECTIONS[section];

  if (!info) {
    return <PageHeader title="Seção não encontrada" subtitle="Este endereço não existe no Comissio." />;
  }

  return (
    <>
      <PageHeader title={info.title} subtitle={info.description} />
      <Card>
        <div className="flex items-center gap-2">
          <Badge tone="amber">Em desenvolvimento</Badge>
          <span className="text-sm text-slate-600">Previsto para a {info.phase}.</span>
        </div>
        <p className="mt-4 text-sm font-medium text-slate-900">O que virá aqui</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
          {info.upcoming.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Card>
    </>
  );
}
