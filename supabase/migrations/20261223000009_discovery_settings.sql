-- Comissio — migration 9: configuração da descoberta automática (ex.: Pelando) por usuário.
-- Nasce sempre DESLIGADA (enabled = false); o usuário liga pela tela "Descobertas".
create table public.discovery_settings (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  source      text not null default 'pelando' check (source in ('pelando')),
  listing_url text not null default 'https://www.pelando.com.br/c/tech-lover' check (listing_url ~ '^https://www\.pelando\.com\.br/'),
  enabled     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger trg_discovery_settings_updated before update on public.discovery_settings
  for each row execute function public.set_updated_at();

alter table public.discovery_settings enable row level security;

create policy discovery_settings_select on public.discovery_settings
  for select to authenticated using (user_id = auth.uid());
create policy discovery_settings_insert on public.discovery_settings
  for insert to authenticated with check (user_id = auth.uid());
create policy discovery_settings_update on public.discovery_settings
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.discovery_settings from anon;
grant select, insert, update on public.discovery_settings to authenticated;
grant select, insert, update, delete on public.discovery_settings to service_role;
-- service_role já enxerga todas as linhas (grant direto, sem RLS no caminho de service_role do Supabase);
-- o worker simplesmente faz "select * from discovery_settings where enabled = true".
