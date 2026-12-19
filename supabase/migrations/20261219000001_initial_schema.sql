-- =============================================================================
-- Comissio — migration inicial
-- PostgreSQL 15+ / Supabase. Independente do OrbiRumo (projeto Supabase próprio).
--
-- Convenções:
--   * Valores monetários: bigint em CENTAVOS (BRL). Nunca float.
--   * Toda tabela de negócio tem user_id; RLS garante acesso apenas aos próprios dados.
--   * Relações entre tabelas usam FK COMPOSTA (user_id, id) para impedir, no nível do
--     banco, que uma linha de um usuário aponte para dados de outro usuário.
--   * Credenciais/tokens de terceiros: somente criptografados (aplicação) e ilegíveis
--     para o papel `authenticated` (privilégios por coluna). Escrita só via service_role.
--   * Comissão ESTIMADA (offers.estimated_*) é separada de comissão CONFIRMADA (commissions).
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Funções utilitárias
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- profiles (1:1 com auth.users)
-- -----------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  role         text not null default 'owner' check (role in ('owner', 'admin', 'member')),
  timezone     text not null default 'America/Sao_Paulo',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- Catálogo: categorias, fontes, produtos, histórico de preços
-- -----------------------------------------------------------------------------
create table public.product_categories (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  slug       text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name       text not null check (length(name) between 1 and 80),
  priority   numeric(3, 2) not null default 0.50 check (priority between 0 and 1),
  active     boolean not null default true,
  external_ref text,                       -- id da categoria na fonte (ex.: MLB1648)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, slug),
  unique (user_id, id)
);
create trigger trg_categories_updated before update on public.product_categories
  for each row execute function public.set_updated_at();

create table public.product_sources (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  key        text not null check (key ~ '^[a-z0-9_]+$'),   -- ex.: mercadolivre_api
  name       text not null,
  kind       text not null check (kind in ('api', 'feed', 'csv', 'manual')),
  enabled    boolean not null default true,
  config     jsonb not null default '{}'::jsonb,           -- nunca guardar segredos aqui
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, key),
  unique (user_id, id)
);
create trigger trg_sources_updated before update on public.product_sources
  for each row execute function public.set_updated_at();

create table public.products (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  source_id           uuid not null,
  category_id         uuid,
  external_id         text not null,                       -- id do item na fonte (ex.: MLB123...)
  title               text not null check (length(title) > 0),
  permalink           text,
  image_url           text,
  seller_name         text,
  current_price_cents bigint check (current_price_cents is null or current_price_cents > 0),
  currency            char(3) not null default 'BRL',
  available           boolean not null default true,
  rating_average      numeric(2, 1) check (rating_average is null or rating_average between 0 and 5),
  rating_count        integer check (rating_count is null or rating_count >= 0),
  sold_count          integer check (sold_count is null or sold_count >= 0),
  first_seen_at       timestamptz not null default now(),
  last_seen_at        timestamptz not null default now(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (user_id, source_id, external_id),
  unique (user_id, id),
  foreign key (user_id, source_id)   references public.product_sources (user_id, id),
  foreign key (user_id, category_id) references public.product_categories (user_id, id)
);
create index idx_products_user_category on public.products (user_id, category_id);
create index idx_products_user_seen on public.products (user_id, last_seen_at desc);
create trigger trg_products_updated before update on public.products
  for each row execute function public.set_updated_at();

create table public.price_history (
  id                          bigint generated always as identity primary key,
  user_id                     uuid not null references auth.users (id) on delete cascade,
  product_id                  uuid not null,
  price_cents                 bigint not null check (price_cents > 0),
  listed_original_price_cents bigint check (listed_original_price_cents is null or listed_original_price_cents > 0),
  available                   boolean not null default true,
  observed_at                 timestamptz not null default now(),
  foreign key (user_id, product_id) references public.products (user_id, id) on delete cascade
);
create index idx_price_history_product_time on public.price_history (product_id, observed_at desc);
create index idx_price_history_user on public.price_history (user_id);

-- -----------------------------------------------------------------------------
-- Ofertas e pontuação
-- -----------------------------------------------------------------------------
create table public.offers (
  id                          uuid primary key default gen_random_uuid(),
  user_id                     uuid not null references auth.users (id) on delete cascade,
  product_id                  uuid not null,
  status                      text not null default 'discovered' check (status in (
                                'discovered', 'scored', 'pending_approval', 'approved', 'rejected',
                                'discarded', 'queued', 'published', 'expired')),
  price_cents                 bigint not null check (price_cents > 0),        -- preço no momento da oferta
  reference_price_cents       bigint check (reference_price_cents is null or reference_price_cents > 0),
  verified_discount_pct       numeric(5, 2) check (verified_discount_pct is null or verified_discount_pct between 0 and 100),
  -- ESTIMATIVA (não é receita). Receita real fica em `commissions`.
  commission_rate_pct         numeric(5, 2) check (commission_rate_pct is null or commission_rate_pct between 0 and 100),
  estimated_commission_cents  bigint check (estimated_commission_cents is null or estimated_commission_cents >= 0),
  latest_score                smallint check (latest_score is null or latest_score between 0 and 100),
  approved_at                 timestamptz,
  expires_at                  timestamptz,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, product_id) references public.products (user_id, id) on delete cascade
);
-- Evita ofertas "abertas" duplicadas para o mesmo produto.
create unique index uq_offers_one_open_per_product on public.offers (user_id, product_id)
  where status in ('discovered', 'scored', 'pending_approval', 'approved', 'queued');
create index idx_offers_user_status_score on public.offers (user_id, status, latest_score desc);
create trigger trg_offers_updated before update on public.offers
  for each row execute function public.set_updated_at();

create table public.offer_scores (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references auth.users (id) on delete cascade,
  offer_id       uuid not null,
  score          smallint not null check (score between 0 and 100),
  band_key       text not null,
  components     jsonb not null,                        -- pontos por componente (auditável)
  flags          text[] not null default '{}',
  config_version text not null default 'default',
  scored_at      timestamptz not null default now(),
  foreign key (user_id, offer_id) references public.offers (user_id, id) on delete cascade
);
create index idx_offer_scores_offer_time on public.offer_scores (offer_id, scored_at desc);

-- -----------------------------------------------------------------------------
-- Afiliados
-- -----------------------------------------------------------------------------
create table public.affiliate_accounts (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users (id) on delete cascade,
  program               text not null check (program in ('mercadolivre')),   -- extensível (amazon, shopee...)
  affiliate_tag         text not null,                                        -- identificação pública do afiliado
  status                text not null default 'active' check (status in ('active', 'paused', 'revoked')),
  encrypted_credentials text,                                                 -- criptografado pela aplicação
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (user_id, program, affiliate_tag),
  unique (user_id, id)
);
create trigger trg_aff_accounts_updated before update on public.affiliate_accounts
  for each row execute function public.set_updated_at();

create table public.affiliate_links (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  product_id       uuid not null,
  account_id       uuid not null,
  original_url     text not null,
  affiliate_url    text not null,        -- sempre fornecido pelo mecanismo oficial ou importado; nunca fabricado
  origin           text not null check (origin in ('official_api', 'manual_import')),
  status           text not null default 'active' check (status in ('pending', 'active', 'expired', 'invalid')),
  last_validated_at timestamptz,
  expires_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (user_id, id),
  unique (account_id, product_id, affiliate_url),
  foreign key (user_id, product_id) references public.products (user_id, id) on delete cascade,
  foreign key (user_id, account_id) references public.affiliate_accounts (user_id, id)
);
create index idx_aff_links_product on public.affiliate_links (user_id, product_id);
create trigger trg_aff_links_updated before update on public.affiliate_links
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Canais e publicação
-- -----------------------------------------------------------------------------
create table public.channels (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users (id) on delete cascade,
  kind                  text not null check (kind in ('telegram', 'whatsapp', 'instagram', 'facebook', 'site')),
  name                  text not null,
  status                text not null default 'paused' check (status in ('active', 'paused')),
  -- 'auto' = publica por API oficial; 'assisted' = gera o conteúdo e o usuário envia manualmente.
  publish_mode          text not null default 'assisted' check (publish_mode in ('auto', 'assisted')),
  encrypted_credentials text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (user_id, id)
);
create trigger trg_channels_updated before update on public.channels
  for each row execute function public.set_updated_at();

create table public.channel_settings (
  channel_id           uuid primary key,
  user_id              uuid not null references auth.users (id) on delete cascade,
  max_posts_per_day    smallint not null default 10 check (max_posts_per_day between 1 and 200),
  min_interval_minutes smallint not null default 30 check (min_interval_minutes >= 1),
  window_start_hour    smallint not null default 8 check (window_start_hour between 0 and 23),
  window_end_hour      smallint not null default 22 check (window_end_hour between 1 and 24),
  timezone             text not null default 'America/Sao_Paulo',
  min_score            smallint not null default 60 check (min_score between 0 and 100),
  auto_publish         boolean not null default false,   -- publicação sem aprovação individual (opt-in)
  updated_at           timestamptz not null default now(),
  check (window_end_hour > window_start_hour),
  foreign key (user_id, channel_id) references public.channels (user_id, id) on delete cascade
);
create trigger trg_channel_settings_updated before update on public.channel_settings
  for each row execute function public.set_updated_at();

create table public.channel_categories (
  user_id     uuid not null references auth.users (id) on delete cascade,
  channel_id  uuid not null,
  category_id uuid not null,
  primary key (channel_id, category_id),
  foreign key (user_id, channel_id)  references public.channels (user_id, id) on delete cascade,
  foreign key (user_id, category_id) references public.product_categories (user_id, id) on delete cascade
);

create table public.publications (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  offer_id         uuid not null,
  channel_id       uuid not null,
  affiliate_link_id uuid,
  content          text not null,
  status           text not null default 'draft' check (status in (
                     'draft', 'awaiting_approval', 'scheduled', 'publishing', 'published', 'failed', 'cancelled')),
  scheduled_for    timestamptz,
  published_at     timestamptz,
  external_post_id text,
  last_error       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, offer_id)          references public.offers (user_id, id),
  foreign key (user_id, channel_id)        references public.channels (user_id, id),
  foreign key (user_id, affiliate_link_id) references public.affiliate_links (user_id, id)
);
-- Prevenção de duplicidade: a mesma oferta não pode estar ativa/publicada duas vezes no mesmo canal.
create unique index uq_publications_no_duplicates on public.publications (channel_id, offer_id)
  where status in ('scheduled', 'publishing', 'published');
create index idx_publications_user_status_time on public.publications (user_id, status, scheduled_for);
create trigger trg_publications_updated before update on public.publications
  for each row execute function public.set_updated_at();

create table public.publication_queue (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  publication_id uuid not null unique,
  run_at         timestamptz not null default now(),
  status         text not null default 'pending' check (status in ('pending', 'processing', 'done', 'failed', 'dead')),
  attempts       smallint not null default 0,
  max_attempts   smallint not null default 5,
  locked_until   timestamptz,
  locked_by      text,
  last_error     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (user_id, publication_id) references public.publications (user_id, id) on delete cascade
);
create index idx_pub_queue_ready on public.publication_queue (status, run_at);
create trigger trg_pub_queue_updated before update on public.publication_queue
  for each row execute function public.set_updated_at();

create table public.publication_logs (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references auth.users (id) on delete cascade,
  publication_id uuid not null,
  level          text not null check (level in ('debug', 'info', 'warn', 'error')),
  message        text not null,
  detail         jsonb,
  created_at     timestamptz not null default now(),
  foreign key (user_id, publication_id) references public.publications (user_id, id) on delete cascade
);
create index idx_pub_logs_pub_time on public.publication_logs (publication_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Resultados: cliques, vendas, comissões (valores REAIS, vindos de relatórios/API)
-- -----------------------------------------------------------------------------
create table public.import_batches (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  source      text not null check (source in ('csv_import', 'api')),
  filename    text,
  file_sha256 text,
  row_count   integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, file_sha256)          -- impede importar o mesmo arquivo duas vezes
);

create table public.clicks (
  id                bigint generated always as identity primary key,
  user_id           uuid not null references auth.users (id) on delete cascade,
  affiliate_link_id uuid not null,
  publication_id    uuid,
  occurred_at       timestamptz not null default now(),
  source            text not null default 'redirect' check (source in ('redirect', 'report_import')),
  foreign key (user_id, affiliate_link_id) references public.affiliate_links (user_id, id) on delete cascade,
  foreign key (user_id, publication_id)    references public.publications (user_id, id)
);
create index idx_clicks_link_time on public.clicks (affiliate_link_id, occurred_at desc);
create index idx_clicks_user_time on public.clicks (user_id, occurred_at desc);

create table public.sales (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  external_order_id   text not null,
  import_batch_id     uuid,
  product_id          uuid,
  affiliate_link_id   uuid,
  publication_id      uuid,
  channel_id          uuid,
  sale_amount_cents   bigint not null check (sale_amount_cents >= 0),
  status              text not null default 'pending' check (status in ('pending', 'confirmed', 'cancelled', 'returned')),
  occurred_at         timestamptz not null,
  raw                 jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, external_order_id),            -- idempotência de importação
  foreign key (user_id, import_batch_id)   references public.import_batches (user_id, id),
  foreign key (user_id, product_id)        references public.products (user_id, id),
  foreign key (user_id, affiliate_link_id) references public.affiliate_links (user_id, id),
  foreign key (user_id, publication_id)    references public.publications (user_id, id),
  foreign key (user_id, channel_id)        references public.channels (user_id, id)
);
create index idx_sales_user_time on public.sales (user_id, occurred_at desc);
create trigger trg_sales_updated before update on public.sales
  for each row execute function public.set_updated_at();

create table public.commissions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  sale_id      uuid not null,
  amount_cents bigint not null check (amount_cents >= 0),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'paid', 'cancelled')),
  approved_at  timestamptz,
  paid_at      timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (sale_id),
  foreign key (user_id, sale_id) references public.sales (user_id, id) on delete cascade
);
create index idx_commissions_user_status on public.commissions (user_id, status);
create trigger trg_commissions_updated before update on public.commissions
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- IA: gerações com cache e custo
-- -----------------------------------------------------------------------------
create table public.ai_generations (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  offer_id       uuid not null,
  channel_kind   text not null,
  provider       text not null,
  model          text not null,
  prompt_hash    text not null,                       -- cache: mesma entrada => reaproveita saída
  output         jsonb not null,
  input_tokens   integer not null default 0 check (input_tokens >= 0),
  output_tokens  integer not null default 0 check (output_tokens >= 0),
  cost_micro_usd bigint not null default 0 check (cost_micro_usd >= 0),
  status         text not null default 'ok' check (status in ('ok', 'rejected_by_validator', 'error')),
  created_at     timestamptz not null default now(),
  foreign key (user_id, offer_id) references public.offers (user_id, id) on delete cascade,
  unique (offer_id, channel_kind, prompt_hash, model)
);
create index idx_ai_gen_user_time on public.ai_generations (user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Automação: fila persistente de jobs
-- -----------------------------------------------------------------------------
create table public.automation_jobs (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  type            text not null,                   -- ex.: discover_products, refresh_prices, score_offers
  payload         jsonb not null default '{}'::jsonb,
  status          text not null default 'pending' check (status in ('pending', 'running', 'succeeded', 'failed', 'dead')),
  idempotency_key text,
  run_at          timestamptz not null default now(),
  attempts        smallint not null default 0,
  max_attempts    smallint not null default 5,
  locked_until    timestamptz,
  locked_by       text,
  last_error      text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, idempotency_key)
);
create index idx_jobs_ready on public.automation_jobs (status, run_at);
create trigger trg_jobs_updated before update on public.automation_jobs
  for each row execute function public.set_updated_at();

create table public.automation_logs (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  job_id     uuid,
  level      text not null check (level in ('debug', 'info', 'warn', 'error')),
  message    text not null,
  detail     jsonb,
  created_at timestamptz not null default now(),
  foreign key (user_id, job_id) references public.automation_jobs (user_id, id) on delete cascade
);
create index idx_auto_logs_user_time on public.automation_logs (user_id, created_at desc);

-- Reivindica um job de forma atômica e segura contra concorrência (FOR UPDATE SKIP LOCKED).
-- Jobs "running" com lock expirado (worker caiu/reiniciou) voltam a ser elegíveis => recuperação após falhas.
create or replace function public.claim_automation_job(p_worker text, p_lock_seconds integer default 300)
returns setof public.automation_jobs
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with next_job as (
    select id
    from public.automation_jobs
    where attempts < max_attempts
      and (
        (status in ('pending', 'failed') and run_at <= now())
        or (status = 'running' and locked_until < now())
      )
    order by run_at
    limit 1
    for update skip locked
  )
  update public.automation_jobs j
     set status = 'running',
         attempts = j.attempts + 1,
         locked_by = p_worker,
         locked_until = now() + make_interval(secs => p_lock_seconds)
    from next_job
   where j.id = next_job.id
  returning j.*;
end;
$$;
revoke all on function public.claim_automation_job(text, integer) from public, anon, authenticated;
grant execute on function public.claim_automation_job(text, integer) to service_role;

-- -----------------------------------------------------------------------------
-- Configurações e auditoria
-- -----------------------------------------------------------------------------
create table public.system_settings (
  user_id    uuid not null references auth.users (id) on delete cascade,
  key        text not null,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);
create trigger trg_settings_updated before update on public.system_settings
  for each row execute function public.set_updated_at();

create table public.audit_logs (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  actor      text not null,                  -- 'user', 'system', nome do worker
  action     text not null,                  -- ex.: affiliate_link.updated
  entity     text not null,
  entity_id  text,
  before     jsonb,
  after      jsonb,
  created_at timestamptz not null default now()
);
create index idx_audit_user_time on public.audit_logs (user_id, created_at desc);

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================
do $$
declare
  t text;
  full_crud text[] := array[
    'product_categories', 'product_sources', 'products', 'offers', 'affiliate_accounts',
    'affiliate_links', 'channels', 'channel_settings', 'channel_categories', 'publications',
    'import_batches', 'sales', 'commissions', 'system_settings'
  ];
  -- Tabelas escritas apenas pelo backend (service_role); o usuário só lê as próprias linhas.
  read_only text[] := array[
    'price_history', 'offer_scores', 'publication_queue', 'publication_logs', 'clicks',
    'ai_generations', 'automation_jobs', 'automation_logs', 'audit_logs'
  ];
begin
  foreach t in array full_crud loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_delete_own', t);
  end loop;

  foreach t in array read_only loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_select_own', t);
  end loop;
end
$$;

-- profiles: id = auth.uid()
alter table public.profiles enable row level security;
create policy profiles_select_own on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- o papel (role) não pode ser alterado pelo próprio usuário:
revoke update on public.profiles from authenticated;
grant update (display_name, timezone) on public.profiles to authenticated;

-- Tabelas escritas só pelo backend: remove privilégios de escrita do papel authenticated/anon.
revoke insert, update, delete on
  public.price_history, public.offer_scores, public.publication_queue, public.publication_logs,
  public.clicks, public.ai_generations, public.automation_jobs, public.automation_logs, public.audit_logs
from authenticated, anon;

-- Credenciais: ilegíveis e não graváveis pelo cliente (privilégios por coluna).
revoke all on public.affiliate_accounts from authenticated, anon;
grant select (id, user_id, program, affiliate_tag, status, created_at, updated_at) on public.affiliate_accounts to authenticated;
grant insert (user_id, program, affiliate_tag, status) on public.affiliate_accounts to authenticated;
grant update (affiliate_tag, status) on public.affiliate_accounts to authenticated;
grant delete on public.affiliate_accounts to authenticated;

revoke all on public.channels from authenticated, anon;
grant select (id, user_id, kind, name, status, publish_mode, created_at, updated_at) on public.channels to authenticated;
grant insert (user_id, kind, name, status, publish_mode) on public.channels to authenticated;
grant update (name, status, publish_mode) on public.channels to authenticated;
grant delete on public.channels to authenticated;

-- anon não tem acesso a nenhuma tabela de negócio.
revoke all on all tables in schema public from anon;
