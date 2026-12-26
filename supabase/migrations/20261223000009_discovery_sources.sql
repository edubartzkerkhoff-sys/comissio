-- Comissio — migration 9: fontes de descoberta automática (ex.: várias categorias do Pelando) por usuário.
-- Um usuário pode ter várias linhas (uma por categoria/página que quiser acompanhar), cada uma
-- ligada/desligada independente. Nasce sem nenhuma linha; o usuário adiciona pela tela "Descobertas".
create table public.discovery_sources (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  source      text not null default 'pelando' check (source in ('pelando')),
  label       text not null check (length(label) between 1 and 60),
  listing_url text not null check (listing_url ~ '^https://www\.pelando\.com\.br/'),
  enabled     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, listing_url)
);
create index idx_discovery_sources_enabled on public.discovery_sources (user_id) where enabled = true;
create trigger trg_discovery_sources_updated before update on public.discovery_sources
  for each row execute function public.set_updated_at();

alter table public.discovery_sources enable row level security;

create policy discovery_sources_select on public.discovery_sources
  for select to authenticated using (user_id = auth.uid());
create policy discovery_sources_insert on public.discovery_sources
  for insert to authenticated with check (user_id = auth.uid());
create policy discovery_sources_update on public.discovery_sources
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy discovery_sources_delete on public.discovery_sources
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.discovery_sources from anon;
grant select, insert, update, delete on public.discovery_sources to authenticated;
grant select, insert, update, delete on public.discovery_sources to service_role;
-- service_role já enxerga todas as linhas de todo mundo (grant direto, sem RLS no caminho de service_role
-- do Supabase); o worker simplesmente faz "select * from discovery_sources where enabled = true".
