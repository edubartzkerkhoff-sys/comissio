-- Comissio — migration 7: fila de publicação com horários fixos por canal.
--
-- Modelo (reaproveita `publications`, sem tabela nova):
--   * item na fila  = publications.status = 'scheduled' (texto já salvo; scheduled_for = quando entrou na fila).
--   * horários      = channel_settings.post_times (ex.: 09:00, 12:30...), no fuso channel_settings.timezone.
--   * liga/desliga  = channel_settings.queue_enabled (nasce DESLIGADA).
--   * quem posta    = a Edge Function `telegram-scheduler` (service_role), chamada de 5 em 5 minutos.
-- O gatilho enforce_channel_compliance já impede 'scheduled'/'publishing'/'published' em canal que não seja
-- público e com mídia aprovada, então ninguém consegue enfileirar para um canal não elegível.

-- -----------------------------------------------------------------------------
-- 1) Horários e chave liga/desliga por canal
-- -----------------------------------------------------------------------------
create or replace function public.valid_post_times(t text[])
returns boolean
language sql
immutable
as $$
  select t is not null
     and coalesce(array_length(t, 1), 0) between 1 and 24
     and not exists (select 1 from unnest(t) x where x is null or x !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
$$;

alter table public.channel_settings
  add column queue_enabled boolean not null default false,
  add column post_times    text[]  not null default array['09:00', '12:30', '15:00', '18:30', '21:00'],
  add constraint channel_settings_post_times_valid check (public.valid_post_times(post_times));

-- -----------------------------------------------------------------------------
-- 2) Fila: preço no momento do enfileiramento e contador de tentativas de envio
-- -----------------------------------------------------------------------------
alter table public.publications
  add column queued_price_cents bigint check (queued_price_cents is null or queued_price_cents > 0),
  add column send_attempts      smallint not null default 0 check (send_attempts >= 0);

-- A fila é lida em ordem de chegada, por canal.
create index idx_publications_queue on public.publications (channel_id, scheduled_for)
  where status = 'scheduled';

-- -----------------------------------------------------------------------------
-- 3) Funções do agendador (só service_role)
-- -----------------------------------------------------------------------------

-- Pega o próximo item da fila de um canal e o marca como 'publishing', de forma atômica.
-- Devolve nenhuma linha se: a fila está vazia, ou o horário (p_slot_start) já foi atendido por outra
-- publicação (inclusive manual) — isso impede dois disparos do cron de postarem duas vezes no mesmo horário.
create or replace function public.service_claim_next_publication(p_channel_id uuid, p_slot_start timestamptz)
returns table (id uuid, user_id uuid, offer_id uuid, content text, queued_price_cents bigint, send_attempts smallint)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  -- serializa concorrência no mesmo canal até o fim da transação
  perform pg_advisory_xact_lock(hashtext(p_channel_id::text));

  if exists (
    select 1 from public.publications p
     where p.channel_id = p_channel_id
       and ((p.status = 'published' and p.published_at >= p_slot_start)
         or (p.status = 'publishing' and p.updated_at >= p_slot_start))
  ) then
    return;
  end if;

  select p.id into v_id
    from public.publications p
   where p.channel_id = p_channel_id and p.status = 'scheduled'
   order by p.scheduled_for nulls last, p.created_at
   limit 1
   for update skip locked;
  if v_id is null then
    return;
  end if;

  return query
    update public.publications p
       set status = 'publishing'
     where p.id = v_id
    returning p.id, p.user_id, p.offer_id, p.content, p.queued_price_cents, p.send_attempts;
end;
$$;

-- Itens que ficaram 'publishing' por mais de 15 minutos (função caiu no meio) viram 'failed', para não travar.
create or replace function public.service_fail_stuck_publications()
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  n integer;
begin
  update public.publications
     set status = 'failed',
         last_error = 'Interrompida: o envio não terminou. Confira o canal antes de enfileirar de novo.'
   where status = 'publishing' and updated_at < now() - interval '15 minutes';
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.service_claim_next_publication(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.service_fail_stuck_publications() from public, anon, authenticated;
grant execute on function public.service_claim_next_publication(uuid, timestamptz) to service_role;
grant execute on function public.service_fail_stuck_publications() to service_role;
