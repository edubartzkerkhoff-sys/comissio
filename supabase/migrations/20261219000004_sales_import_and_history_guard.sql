-- =============================================================================
-- Comissio — Migration 4: importação/lançamento de vendas e comissões (idempotente)
-- + proteção do histórico de preços contra observações repetidas em curto intervalo.
-- =============================================================================

-- 1) Observação repetida (mesmo preço e disponibilidade em menos de 6 h) não vira nova linha:
--    evita "inflar" a contagem de observações que sustenta a prova de desconto.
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
  last_obs record;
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

  select price_cents, available, observed_at into last_obs
  from public.price_history where product_id = pid and user_id = uid
  order by observed_at desc, id desc limit 1;

  if last_obs is null
     or last_obs.price_cents <> p_price_cents
     or last_obs.available is distinct from coalesce(p_available, true)
     or last_obs.observed_at < now() - interval '6 hours' then
    insert into public.price_history (user_id, product_id, price_cents, listed_original_price_cents, available, observed_at)
    values (uid, pid, p_price_cents, p_listed_original_price_cents, coalesce(p_available, true), now());
  end if;

  return pid;
end;
$$;

-- 2) Importa/atualiza vendas + comissões a partir de linhas já normalizadas pelo app.
--    Cada linha: external_order_id, occurred_at, sale_amount_cents, commission_cents,
--    status (pending|confirmed|rejected|cancelled|returned), commission_status
--    (pending|approved|paid|rejected|cancelled), external_item_id (opcional), raw (opcional).
--    Reimportar atualiza status/valores do mesmo pedido (idempotente por external_order_id).
--    Se p_file_sha256 já foi importado antes, falha com 23505 (mesmo arquivo duas vezes).
create or replace function public.import_sales(
  p_rows jsonb,
  p_filename text default null,
  p_file_sha256 text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  batch uuid := null;
  r jsonb;
  oid text;
  amount bigint;
  comm bigint;
  s_status text;
  c_status text;
  occurred timestamptz;
  prod uuid;
  sid uuid;
  existed boolean;
  inserted_n int := 0;
  updated_n int := 0;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'linhas inválidas' using errcode = '22023'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'máximo de 5000 linhas por importação' using errcode = '22023'; end if;

  if p_file_sha256 is not null then
    insert into public.import_batches (user_id, source, filename, file_sha256, row_count)
    values (uid, 'csv_import', p_filename, p_file_sha256, jsonb_array_length(p_rows))
    returning id into batch;   -- falha com 23505 se o arquivo já foi importado
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    oid := btrim(coalesce(r->>'external_order_id', ''));
    if oid = '' then raise exception 'pedido sem identificador' using errcode = '22023'; end if;
    amount := (r->>'sale_amount_cents')::bigint;
    comm := coalesce((r->>'commission_cents')::bigint, 0);
    if amount is null or amount < 0 or comm < 0 then
      raise exception 'valor inválido no pedido %', oid using errcode = '22023';
    end if;
    s_status := coalesce(r->>'status', 'pending');
    c_status := coalesce(r->>'commission_status', 'pending');
    occurred := (r->>'occurred_at')::timestamptz;
    if occurred is null then raise exception 'data ausente no pedido %', oid using errcode = '22023'; end if;

    prod := null;
    if coalesce(r->>'external_item_id', '') <> '' then
      select id into prod from public.products
      where user_id = uid and external_id = btrim(r->>'external_item_id') limit 1;
    end if;

    select id into sid from public.sales where user_id = uid and external_order_id = oid;
    existed := sid is not null;

    if existed then
      update public.sales set
        sale_amount_cents = amount, status = s_status, occurred_at = occurred,
        product_id = coalesce(prod, product_id), raw = coalesce(r->'raw', raw)
      where id = sid and user_id = uid;
      updated_n := updated_n + 1;
    else
      insert into public.sales (user_id, external_order_id, import_batch_id, product_id,
        sale_amount_cents, status, occurred_at, raw)
      values (uid, oid, batch, prod, amount, s_status, occurred, r->'raw')
      returning id into sid;
      inserted_n := inserted_n + 1;
    end if;

    insert into public.commissions (user_id, sale_id, amount_cents, status, approved_at, paid_at)
    values (uid, sid, comm, c_status,
            case when c_status in ('approved', 'paid') then now() end,
            case when c_status = 'paid' then now() end)
    on conflict (sale_id) do update set
      amount_cents = excluded.amount_cents,
      status = excluded.status,
      approved_at = case when excluded.status in ('approved', 'paid')
                         then coalesce(public.commissions.approved_at, now()) else null end,
      paid_at = case when excluded.status = 'paid'
                     then coalesce(public.commissions.paid_at, now()) else null end;
  end loop;

  return jsonb_build_object('inserted', inserted_n, 'updated', updated_n, 'batch_id', batch);
end;
$$;

revoke all on function public.import_sales(jsonb, text, text) from public, anon;
grant execute on function public.import_sales(jsonb, text, text) to authenticated;
