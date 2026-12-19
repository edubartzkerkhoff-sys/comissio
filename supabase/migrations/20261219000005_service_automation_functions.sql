-- =============================================================================
-- Comissio — Migration 5: funções para o worker automático (somente service_role)
-- O worker roda com a chave de serviço (nunca no navegador) e precisa gravar preços e avaliações
-- em nome do dono dos dados. As regras de integridade ficam NO BANCO e são compartilhadas com as
-- funções do usuário logado (migrations 3 e 4): sem data retroativa e sem observação repetida < 6 h.
-- =============================================================================

-- 1) Núcleo: grava uma observação de preço para um produto existente.
create or replace function public._record_observation(
  uid uuid,
  pid uuid,
  p_price_cents bigint,
  p_available boolean,
  p_listed_original_price_cents bigint default null,
  p_rating_average numeric default null,
  p_rating_count integer default null,
  p_sold_count integer default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  last_obs record;
  inserted boolean := false;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_price_cents is null or p_price_cents <= 0 then
    raise exception 'preço deve ser maior que zero' using errcode = '22023';
  end if;
  perform 1 from public.products where id = pid and user_id = uid;
  if not found then raise exception 'produto não encontrado' using errcode = '42501'; end if;

  update public.products set
    current_price_cents = p_price_cents,
    available           = coalesce(p_available, true),
    rating_average      = coalesce(p_rating_average, rating_average),
    rating_count        = coalesce(p_rating_count, rating_count),
    sold_count          = coalesce(p_sold_count, sold_count),
    last_seen_at        = now()
  where id = pid and user_id = uid;

  select price_cents, available, observed_at into last_obs
  from public.price_history where product_id = pid and user_id = uid
  order by observed_at desc, id desc limit 1;

  if last_obs is null
     or last_obs.price_cents <> p_price_cents
     or last_obs.available is distinct from coalesce(p_available, true)
     or last_obs.observed_at < now() - interval '6 hours' then
    insert into public.price_history (user_id, product_id, price_cents, listed_original_price_cents, available, observed_at)
    values (uid, pid, p_price_cents, p_listed_original_price_cents, coalesce(p_available, true), now());
    inserted := true;
  end if;
  return inserted;
end;
$$;

-- 2) register_price_observation (usuário logado) passa a reutilizar o núcleo.
create or replace function public.register_price_observation(
  p_external_id text,
  p_title text,
  p_price_cents bigint,
  p_available boolean default true,
  p_permalink text default null,
  p_image_url text default null,
  p_seller_name text default null,
  p_category_id uuid default null,
  p_listed_original_price_cents bigint default null,
  p_rating_average numeric default null,
  p_rating_count integer default null,
  p_sold_count integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  sid uuid;
  pid uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_external_id is null or length(btrim(p_external_id)) = 0 then
    raise exception 'external_id obrigatório' using errcode = '22023';
  end if;
  if p_title is null or length(btrim(p_title)) = 0 then
    raise exception 'título obrigatório' using errcode = '22023';
  end if;
  if p_price_cents is null or p_price_cents <= 0 then
    raise exception 'preço deve ser maior que zero' using errcode = '22023';
  end if;

  sid := public.ensure_manual_source();

  insert into public.products as pr (
    user_id, source_id, category_id, external_id, title, permalink, image_url, seller_name,
    current_price_cents, available, rating_average, rating_count, sold_count, last_seen_at
  ) values (
    uid, sid, p_category_id, btrim(p_external_id), btrim(p_title), nullif(btrim(p_permalink), ''),
    nullif(btrim(p_image_url), ''), nullif(btrim(p_seller_name), ''),
    p_price_cents, coalesce(p_available, true), p_rating_average, p_rating_count, p_sold_count, now()
  )
  on conflict (user_id, source_id, external_id) do update set
    title      = excluded.title,
    category_id = coalesce(excluded.category_id, pr.category_id),
    permalink  = coalesce(excluded.permalink, pr.permalink),
    image_url  = coalesce(excluded.image_url, pr.image_url),
    seller_name = coalesce(excluded.seller_name, pr.seller_name)
  returning id into pid;

  perform public._record_observation(uid, pid, p_price_cents, p_available,
    p_listed_original_price_cents, p_rating_average, p_rating_count, p_sold_count);
  return pid;
end;
$$;

-- 3) Núcleo da avaliação de ofertas (mesma regra da migration 3, agora com uid explícito).
create or replace function public._submit_offer_evaluation(
  uid uuid,
  p_product_id uuid,
  p_score integer,
  p_band_key text,
  p_components jsonb,
  p_flags text[],
  p_reference_price_cents bigint,
  p_verified_discount_pct numeric,
  p_commission_rate_pct numeric,
  p_config_version text,
  p_min_score integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  prod record;
  oid uuid;
  ost text;
  new_status text;
  est bigint;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_score is null or p_score not between 0 and 100 then
    raise exception 'score fora de 0..100' using errcode = '22023';
  end if;
  select id, current_price_cents, available into prod
  from public.products where id = p_product_id and user_id = uid;
  if not found then raise exception 'produto não encontrado' using errcode = '42501'; end if;
  if prod.current_price_cents is null then
    raise exception 'produto sem preço atual' using errcode = '22023';
  end if;

  new_status := case when prod.available and p_score >= p_min_score then 'pending_approval' else 'scored' end;
  est := case when p_commission_rate_pct is null then null
              else round(prod.current_price_cents * p_commission_rate_pct / 100) end;

  select id, status into oid, ost from public.offers
  where user_id = uid and product_id = p_product_id
    and status in ('discovered', 'scored', 'pending_approval', 'approved', 'queued')
  limit 1;

  if oid is null then
    insert into public.offers (user_id, product_id, status, price_cents, reference_price_cents,
      verified_discount_pct, commission_rate_pct, estimated_commission_cents, latest_score)
    values (uid, p_product_id, new_status, prod.current_price_cents, p_reference_price_cents,
      p_verified_discount_pct, p_commission_rate_pct, est, p_score)
    returning id into oid;
  else
    update public.offers set
      status = case when ost in ('approved', 'queued') then ost else new_status end,
      price_cents = prod.current_price_cents,
      reference_price_cents = p_reference_price_cents,
      verified_discount_pct = p_verified_discount_pct,
      commission_rate_pct = p_commission_rate_pct,
      estimated_commission_cents = est,
      latest_score = p_score
    where id = oid;
  end if;

  insert into public.offer_scores (user_id, offer_id, score, band_key, components, flags, config_version)
  values (uid, oid, p_score, p_band_key, coalesce(p_components, '{}'::jsonb), coalesce(p_flags, '{}'), p_config_version);
  return oid;
end;
$$;

create or replace function public.submit_offer_evaluation(
  p_product_id uuid,
  p_score integer,
  p_band_key text,
  p_components jsonb,
  p_flags text[],
  p_reference_price_cents bigint,
  p_verified_discount_pct numeric,
  p_commission_rate_pct numeric default null,
  p_config_version text default 'default',
  p_min_score integer default 60
)
returns uuid
language sql
security definer
set search_path = public, pg_temp
as $$
  select public._submit_offer_evaluation(auth.uid(), p_product_id, p_score, p_band_key, p_components, p_flags,
    p_reference_price_cents, p_verified_discount_pct, p_commission_rate_pct, p_config_version, p_min_score);
$$;

-- 4) Funções do worker (somente service_role).
create or replace function public.service_record_observation(
  p_user_id uuid,
  p_product_id uuid,
  p_price_cents bigint,
  p_available boolean default true,
  p_listed_original_price_cents bigint default null,
  p_rating_average numeric default null,
  p_rating_count integer default null,
  p_sold_count integer default null
)
returns boolean
language sql
security definer
set search_path = public, pg_temp
as $$
  select public._record_observation(p_user_id, p_product_id, p_price_cents, p_available,
    p_listed_original_price_cents, p_rating_average, p_rating_count, p_sold_count);
$$;

-- Candidato descoberto na fonte automática: cria/atualiza o produto (fonte mercadolivre_api) e registra a primeira observação.
create or replace function public.service_upsert_candidate(
  p_user_id uuid,
  p_external_id text,
  p_title text,
  p_price_cents bigint,
  p_available boolean default true,
  p_permalink text default null,
  p_image_url text default null,
  p_seller_name text default null,
  p_category_id uuid default null,
  p_listed_original_price_cents bigint default null,
  p_rating_average numeric default null,
  p_rating_count integer default null,
  p_sold_count integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  sid uuid;
  pid uuid;
begin
  if p_user_id is null then raise exception 'user obrigatório' using errcode = '22023'; end if;
  if p_external_id is null or btrim(p_external_id) = '' or p_title is null or btrim(p_title) = '' then
    raise exception 'dados do candidato incompletos' using errcode = '22023';
  end if;
  if p_price_cents is null or p_price_cents <= 0 then
    raise exception 'preço deve ser maior que zero' using errcode = '22023';
  end if;

  select id into sid from public.product_sources where user_id = p_user_id and key = 'mercadolivre_api';
  if sid is null then
    insert into public.product_sources (user_id, key, name, kind)
    values (p_user_id, 'mercadolivre_api', 'Mercado Livre (API oficial)', 'api')
    on conflict (user_id, key) do nothing;
    select id into sid from public.product_sources where user_id = p_user_id and key = 'mercadolivre_api';
  end if;

  insert into public.products as pr (
    user_id, source_id, category_id, external_id, title, permalink, image_url, seller_name,
    current_price_cents, available, rating_average, rating_count, sold_count, last_seen_at
  ) values (
    p_user_id, sid, p_category_id, btrim(p_external_id), btrim(p_title), nullif(btrim(p_permalink), ''),
    nullif(btrim(p_image_url), ''), nullif(btrim(p_seller_name), ''),
    p_price_cents, coalesce(p_available, true), p_rating_average, p_rating_count, p_sold_count, now()
  )
  on conflict (user_id, source_id, external_id) do update set
    title = excluded.title,
    category_id = coalesce(pr.category_id, excluded.category_id)
  returning id into pid;

  perform public._record_observation(p_user_id, pid, p_price_cents, p_available,
    p_listed_original_price_cents, p_rating_average, p_rating_count, p_sold_count);
  return pid;
end;
$$;

create or replace function public.service_submit_offer_evaluation(
  p_user_id uuid,
  p_product_id uuid,
  p_score integer,
  p_band_key text,
  p_components jsonb,
  p_flags text[],
  p_reference_price_cents bigint,
  p_verified_discount_pct numeric,
  p_commission_rate_pct numeric default null,
  p_config_version text default 'default',
  p_min_score integer default 60
)
returns uuid
language sql
security definer
set search_path = public, pg_temp
as $$
  select public._submit_offer_evaluation(p_user_id, p_product_id, p_score, p_band_key, p_components, p_flags,
    p_reference_price_cents, p_verified_discount_pct, p_commission_rate_pct, p_config_version, p_min_score);
$$;

-- 5) Permissões: núcleos e funções do worker NUNCA ficam acessíveis ao navegador.
revoke all on function public._record_observation(uuid, uuid, bigint, boolean, bigint, numeric, integer, integer) from public, anon, authenticated;
revoke all on function public._submit_offer_evaluation(uuid, uuid, integer, text, jsonb, text[], bigint, numeric, numeric, text, integer) from public, anon, authenticated;
revoke all on function public.service_record_observation(uuid, uuid, bigint, boolean, bigint, numeric, integer, integer) from public, anon, authenticated;
revoke all on function public.service_upsert_candidate(uuid, text, text, bigint, boolean, text, text, text, uuid, bigint, numeric, integer, integer) from public, anon, authenticated;
revoke all on function public.service_submit_offer_evaluation(uuid, uuid, integer, text, jsonb, text[], bigint, numeric, numeric, text, integer) from public, anon, authenticated;
grant execute on function public.service_record_observation(uuid, uuid, bigint, boolean, bigint, numeric, integer, integer) to service_role;
grant execute on function public.service_upsert_candidate(uuid, text, text, bigint, boolean, text, text, text, uuid, bigint, numeric, integer, integer) to service_role;
grant execute on function public.service_submit_offer_evaluation(uuid, uuid, integer, text, jsonb, text[], bigint, numeric, numeric, text, integer) to service_role;
-- as funções do usuário logado continuam como antes
grant execute on function public.register_price_observation(text, text, bigint, boolean, text, text, text, uuid, bigint, numeric, integer, integer) to authenticated;
grant execute on function public.submit_offer_evaluation(uuid, integer, text, jsonb, text[], bigint, numeric, numeric, text, integer) to authenticated;
