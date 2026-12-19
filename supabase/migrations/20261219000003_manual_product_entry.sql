-- =============================================================================
-- Comissio — Migration 3: entrada manual de produtos/preços e avaliação de ofertas
-- Motivo: price_history e offer_scores são só-leitura para o usuário (integridade da
-- evidência). Estas funções são a ÚNICA porta de escrita a partir do app logado:
-- SECURITY DEFINER, sempre restritas a auth.uid(), sem aceitar user_id do cliente,
-- sem permitir preço retroativo (observed_at é sempre now()).
-- =============================================================================

-- Fonte "manual" por usuário (idempotente).
create or replace function public.ensure_manual_source()
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  sid uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select id into sid from public.product_sources where user_id = uid and key = 'manual';
  if sid is null then
    insert into public.product_sources (user_id, key, name, kind)
    values (uid, 'manual', 'Cadastro manual', 'manual')
    on conflict (user_id, key) do nothing
    returning id into sid;
    if sid is null then
      select id into sid from public.product_sources where user_id = uid and key = 'manual';
    end if;
  end if;
  return sid;
end;
$$;

-- Registra (ou atualiza) um produto e grava UMA observação de preço feita agora.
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
    title               = excluded.title,
    category_id         = coalesce(excluded.category_id, pr.category_id),
    permalink           = coalesce(excluded.permalink, pr.permalink),
    image_url           = coalesce(excluded.image_url, pr.image_url),
    seller_name         = coalesce(excluded.seller_name, pr.seller_name),
    current_price_cents = excluded.current_price_cents,
    available           = excluded.available,
    rating_average      = coalesce(excluded.rating_average, pr.rating_average),
    rating_count        = coalesce(excluded.rating_count, pr.rating_count),
    sold_count          = coalesce(excluded.sold_count, pr.sold_count),
    last_seen_at        = now()
  returning id into pid;

  insert into public.price_history (user_id, product_id, price_cents, listed_original_price_cents, available, observed_at)
  values (uid, pid, p_price_cents, p_listed_original_price_cents, coalesce(p_available, true), now());

  return pid;
end;
$$;

-- Grava a avaliação (score calculado pelo motor determinístico) e abre/atualiza a oferta.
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
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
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
    -- Ofertas já aprovadas/enfileiradas mantêm o status (a decisão é do usuário).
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

-- Somente usuários logados executam; anon e público não.
revoke all on function public.ensure_manual_source() from public, anon;
revoke all on function public.register_price_observation(text, text, bigint, boolean, text, text, text, uuid, bigint, numeric, integer, integer) from public, anon;
revoke all on function public.submit_offer_evaluation(uuid, integer, text, jsonb, text[], bigint, numeric, numeric, text, integer) from public, anon;
grant execute on function public.ensure_manual_source() to authenticated;
grant execute on function public.register_price_observation(text, text, bigint, boolean, text, text, text, uuid, bigint, numeric, integer, integer) to authenticated;
grant execute on function public.submit_offer_evaluation(uuid, integer, text, jsonb, text[], bigint, numeric, numeric, text, integer) to authenticated;
