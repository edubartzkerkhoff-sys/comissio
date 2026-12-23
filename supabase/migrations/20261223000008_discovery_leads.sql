-- Comissio — migration 8: candidatos de descoberta (ex.: Pelando).
--
-- Importante: isto NUNCA publica nada sozinho. Um "lead" é só um apontamento ("essa oferta pode valer
-- a pena, vem com este link do Mercado Livre"). Para virar uma oferta de verdade, o fluxo é sempre:
-- usuário abre o link do ML -> captura com o favorito -> motor de pontuação com histórico de preço ->
-- aprovação manual. Nenhuma tabela aqui participa do cálculo de desconto nem pula a curadoria.
create table public.discovery_leads (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  source        text not null check (source in ('pelando')),
  source_ref    text not null check (length(source_ref) > 0),     -- ex.: slug da página /d/... do Pelando
  source_url    text not null check (source_url ~ '^https://'),
  title         text not null check (length(title) > 0),
  ml_url        text check (ml_url is null or ml_url ~ '^https://'),
  external_id   text,                                              -- MLB... extraído do ml_url, se houver
  listed_price_cents bigint check (listed_price_cents is null or listed_price_cents > 0), -- só informativo
  status        text not null default 'new' check (status in ('new', 'dismissed', 'captured')),
  discovered_at timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, source, source_ref)
);
create index idx_discovery_leads_user_status on public.discovery_leads (user_id, status, discovered_at desc);
create trigger trg_discovery_leads_updated before update on public.discovery_leads
  for each row execute function public.set_updated_at();

alter table public.discovery_leads enable row level security;

create policy discovery_leads_select on public.discovery_leads
  for select to authenticated using (user_id = auth.uid());
-- Só o status pode ser trocado pelo próprio usuário (dispensar/marcar como usada); o resto é read-only.
create policy discovery_leads_update on public.discovery_leads
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.discovery_leads from anon, authenticated;

grant select on public.discovery_leads to authenticated;
-- Column-level grant: um UPDATE que tente tocar qualquer outra coluna já é recusado pelo Postgres
-- (privilégio por coluna), sem precisar de trigger extra — mesmo padrão usado em profiles/channels.
grant update (status) on public.discovery_leads to authenticated;
grant select, insert, update, delete on public.discovery_leads to service_role;
