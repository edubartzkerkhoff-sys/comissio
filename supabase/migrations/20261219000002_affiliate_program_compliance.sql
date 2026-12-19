-- =============================================================================
-- Comissio — migration 2: conformidade com as regras do programa de afiliados
--
-- Motivos (informados pelo usuário a partir de fontes secundárias; confirmar nos Termos oficiais):
--   * Divulgação só vale em mídias cadastradas e aprovadas na conta de afiliado.
--   * Grupos de WhatsApp/Telegram só são elegíveis se PÚBLICOS e abertos.
--   * Redirecionar/encurtar/alterar links é proibido => o redirecionador de cliques foi descartado.
--     Cliques passam a ser registrados a partir do painel do afiliado (entrada manual/importação).
--   * Status de venda no painel: Em revisão, Aprovada, Recusada, Cancelada.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Canais: mídia aprovada + pública
-- -----------------------------------------------------------------------------
alter table public.channels
  add column is_public          boolean not null default false,
  add column media_approved_at  timestamptz,          -- declaração do usuário: mídia cadastrada e aprovada no programa
  add column public_invite_url  text;

grant select (is_public, media_approved_at, public_invite_url) on public.channels to authenticated;
grant insert (is_public, media_approved_at, public_invite_url) on public.channels to authenticated;
grant update (is_public, media_approved_at, public_invite_url) on public.channels to authenticated;

-- Uma publicação só pode ser agendada/enviada/marcada como publicada em canal público e aprovado.
create or replace function public.enforce_channel_compliance()
returns trigger
language plpgsql
as $$
declare
  ch record;
begin
  if new.status in ('scheduled', 'publishing', 'published') then
    select is_public, media_approved_at into ch
      from public.channels
     where id = new.channel_id and user_id = new.user_id;

    if not found or ch.media_approved_at is null then
      raise exception 'Canal sem mídia aprovada no programa de afiliados: publicação bloqueada.'
        using errcode = '23514';
    end if;
    if not ch.is_public then
      raise exception 'Canal não é público/aberto: não elegível para divulgação.'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_publications_channel_compliance
  before insert or update of status, channel_id on public.publications
  for each row execute function public.enforce_channel_compliance();

-- -----------------------------------------------------------------------------
-- 2) Status de vendas/comissões: inclui 'rejected' (Recusada)
--    Mapeamento do painel: Em revisão=pending · Aprovada=confirmed/approved · Recusada=rejected · Cancelada=cancelled
-- -----------------------------------------------------------------------------
alter table public.sales drop constraint sales_status_check;
alter table public.sales add constraint sales_status_check
  check (status in ('pending', 'confirmed', 'rejected', 'cancelled', 'returned'));

alter table public.commissions drop constraint commissions_status_check;
alter table public.commissions add constraint commissions_status_check
  check (status in ('pending', 'approved', 'paid', 'rejected', 'cancelled'));

-- -----------------------------------------------------------------------------
-- 3) Cliques: agregados diários vindos do painel do afiliado (sem redirecionador)
-- -----------------------------------------------------------------------------
drop table public.clicks;

create table public.clicks (
  id                bigint generated always as identity primary key,
  user_id           uuid not null references auth.users (id) on delete cascade,
  affiliate_link_id uuid,
  product_id        uuid,
  stat_date         date not null,
  click_count       integer not null check (click_count >= 0),
  source            text not null default 'manual' check (source in ('manual', 'report_import')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (affiliate_link_id is not null or product_id is not null),
  foreign key (user_id, affiliate_link_id) references public.affiliate_links (user_id, id) on delete cascade,
  foreign key (user_id, product_id)        references public.products (user_id, id) on delete cascade
);
-- Um registro por link/produto, dia e origem (reimportar o mesmo dia atualiza em vez de duplicar).
create unique index uq_clicks_per_day on public.clicks
  (user_id, coalesce(affiliate_link_id, product_id), stat_date, source);
create index idx_clicks_user_date on public.clicks (user_id, stat_date desc);
create trigger trg_clicks_updated before update on public.clicks
  for each row execute function public.set_updated_at();

alter table public.clicks enable row level security;
create policy clicks_select_own on public.clicks for select to authenticated using (user_id = (select auth.uid()));
create policy clicks_insert_own on public.clicks for insert to authenticated with check (user_id = (select auth.uid()));
create policy clicks_update_own on public.clicks for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy clicks_delete_own on public.clicks for delete to authenticated using (user_id = (select auth.uid()));

-- Supabase concede privilégios padrão a anon em tabelas novas: remover explicitamente.
revoke all on public.clicks from anon;
