-- Testes de integridade, RLS e fila de jobs. Rodam dentro de uma transação que é desfeita ao final.
-- Uso: psql -v ON_ERROR_STOP=1 -d <db> -f supabase/tests/01_rls_and_integrity.sql
-- Qualquer falha lança exceção e interrompe o script com código de saída != 0.
begin;

create schema t;

-- Executa `sql` como (role, uid) e exige que falhe com o SQLSTATE esperado.
create function t.expect_error(label text, p_role text, p_uid uuid, sql text, expected text) returns void
language plpgsql as $$
declare got text := null;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  execute format('set local role %I', p_role);
  begin
    execute sql;
  exception when others then
    got := sqlstate;
  end;
  reset role;
  if got is null then
    raise exception 'FAIL: % — esperava erro %, mas a operação foi permitida', label, expected;
  elsif got <> expected then
    raise exception 'FAIL: % — esperava %, obteve %', label, expected, got;
  end if;
  raise notice 'PASS: %', label;
end $$;

-- Executa `sql` (que devolve um inteiro) como (role, uid) e compara com o valor esperado.
create function t.expect_int(label text, p_role text, p_uid uuid, sql text, expected bigint) returns void
language plpgsql as $$
declare got bigint;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  execute format('set local role %I', p_role);
  execute sql into got;
  reset role;
  if got is distinct from expected then
    raise exception 'FAIL: % — esperava %, obteve %', label, expected, got;
  end if;
  raise notice 'PASS: %', label;
end $$;

grant usage on schema t to anon, authenticated, service_role;
grant execute on all functions in schema t to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Dados de teste (inseridos como superusuário, que ignora RLS)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a@example.com'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b@example.com');

insert into public.product_sources (id, user_id, key, name, kind) values
  ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'mercadolivre_api', 'ML API', 'api'),
  ('b1000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'mercadolivre_api', 'ML API', 'api');

insert into public.products (id, user_id, source_id, external_id, title, current_price_cents) values
  ('a2000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'MLB1', 'Produto do A', 10000),
  ('b2000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b1000000-0000-0000-0000-000000000001', 'MLB1', 'Produto do B', 20000);

insert into public.price_history (user_id, product_id, price_cents) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-000000000001', 10000),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b2000000-0000-0000-0000-000000000001', 20000);

insert into public.offers (id, user_id, product_id, price_cents, status) values
  ('a3000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-000000000001', 10000, 'pending_approval'),
  ('b3000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b2000000-0000-0000-0000-000000000001', 20000, 'pending_approval');

insert into public.affiliate_accounts (id, user_id, program, affiliate_tag, encrypted_credentials) values
  ('a4000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'mercadolivre', 'tag-a', 'ciphertext-a'),
  ('b4000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'mercadolivre', 'tag-b', 'ciphertext-b');

insert into public.channels (id, user_id, kind, name, encrypted_credentials, is_public, media_approved_at) values
  -- canal do A: público e com mídia aprovada (apto a publicar)
  ('a5000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'telegram', 'Canal A', 'tok-a', true, now()),
  ('b5000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'telegram', 'Canal B', 'tok-b', true, now()),
  -- canais do A sem aprovação / privado (para testar o bloqueio)
  ('a5000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'telegram', 'Canal A não aprovado', 'tok-a2', true, null),
  ('a5000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'whatsapp', 'Grupo A privado', null, false, now());

do $$ begin raise notice '--- Guardas estruturais (valem para migrations futuras) ---'; end $$;

select t.expect_int('TODA tabela do schema public tem RLS ativo', 'postgres', null,
  $q$select count(*) from pg_tables where schemaname = 'public' and not rowsecurity$q$, 0);
select t.expect_int('anon não tem privilégio algum em tabelas do schema public', 'postgres', null,
  $q$select count(*) from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'$q$, 0);

do $$ begin raise notice '--- Isolamento entre usuários (RLS) ---'; end $$;

select t.expect_int('A enxerga só os próprios produtos', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'select count(*) from public.products', 1);
select t.expect_int('B enxerga só os próprios produtos', 'authenticated', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  'select count(*) from public.products', 1);
select t.expect_int('A não enxerga produto do B por id', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from public.products where id = 'b2000000-0000-0000-0000-000000000001'$q$, 0);
select t.expect_int('A enxerga só o próprio histórico de preços', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'select count(*) from public.price_history', 1);
select t.expect_int('A enxerga só as próprias ofertas', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'select count(*) from public.offers', 1);

select t.expect_error('A não consegue inserir produto em nome do B', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.products (user_id, source_id, external_id, title) values
     ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b1000000-0000-0000-0000-000000000001', 'X', 'invasor')$q$, '42501');

select t.expect_int('A não consegue atualizar produto do B (0 linhas afetadas)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$with u as (update public.products set title = 'hackeado' where id = 'b2000000-0000-0000-0000-000000000001' returning 1) select count(*) from u$q$, 0);
select t.expect_int('A não consegue apagar produto do B (0 linhas afetadas)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$with d as (delete from public.products where id = 'b2000000-0000-0000-0000-000000000001' returning 1) select count(*) from d$q$, 0);

select t.expect_error('FK composta: A não consegue criar oferta apontando para produto do B', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.offers (user_id, product_id, price_cents) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'b2000000-0000-0000-0000-000000000001', 100)$q$, '23503');

select t.expect_error('anon não lê produtos', 'anon', null, 'select * from public.products', '42501');
select t.expect_int('usuário sem sessão (uid nulo) não vê nada', 'authenticated', null, 'select count(*) from public.products', 0);

do $$ begin raise notice '--- Segredos e privilégios ---'; end $$;

select t.expect_error('credenciais de afiliado ilegíveis para o cliente', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'select encrypted_credentials from public.affiliate_accounts', '42501');
select t.expect_error('select * em affiliate_accounts é bloqueado (inclui coluna secreta)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'select * from public.affiliate_accounts', '42501');
select t.expect_int('colunas públicas de affiliate_accounts continuam legíveis', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'select count(affiliate_tag) from public.affiliate_accounts', 1);
select t.expect_error('cliente não grava credenciais de afiliado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$update public.affiliate_accounts set encrypted_credentials = 'x'$q$, '42501');
select t.expect_error('credenciais de canal ilegíveis para o cliente', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'select encrypted_credentials from public.channels', '42501');
select t.expect_error('cliente não escreve em automation_jobs', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.automation_jobs (user_id, type) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x')$q$, '42501');
select t.expect_error('cliente não escreve em price_history', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.price_history (user_id, product_id, price_cents) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-000000000001', 1)$q$, '42501');
select t.expect_error('usuário não pode se promover a admin (profiles.role)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$update public.profiles set role = 'admin' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$q$, '42501');

do $$ begin raise notice '--- Constraints e prevenção de duplicidade ---'; end $$;

select t.expect_error('preço <= 0 é rejeitado', 'postgres', null,
  $q$insert into public.price_history (user_id, product_id, price_cents) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-000000000001', 0)$q$, '23514');
select t.expect_error('score fora de 0..100 é rejeitado', 'postgres', null,
  $q$insert into public.offer_scores (user_id, offer_id, score, band_key, components) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-000000000001', 101, 'x', '{}')$q$, '23514');
select t.expect_error('produto duplicado (mesma fonte + external_id) é rejeitado', 'postgres', null,
  $q$insert into public.products (user_id, source_id, external_id, title) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'MLB1', 'dup')$q$, '23505');
select t.expect_error('duas ofertas abertas para o mesmo produto são rejeitadas', 'postgres', null,
  $q$insert into public.offers (user_id, product_id, price_cents) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-000000000001', 9000)$q$, '23505');

insert into public.publications (id, user_id, offer_id, channel_id, content, status) values
  ('a6000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   'a3000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000001', 'texto', 'scheduled');
select t.expect_error('mesma oferta não pode ser agendada duas vezes no mesmo canal', 'postgres', null,
  $q$insert into public.publications (user_id, offer_id, channel_id, content, status) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-000000000001',
      'a5000000-0000-0000-0000-000000000001', 'outro texto', 'scheduled')$q$, '23505');
select t.expect_error('canal do B não pode ser usado em publicação do A (FK composta)', 'postgres', null,
  $q$insert into public.publications (user_id, offer_id, channel_id, content) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-000000000001',
      'b5000000-0000-0000-0000-000000000001', 'x')$q$, '23503');

do $$ begin raise notice '--- Conformidade com o programa de afiliados ---'; end $$;

select t.expect_error('não agenda publicação em canal sem mídia aprovada', 'postgres', null,
  $q$insert into public.publications (user_id, offer_id, channel_id, content, status) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-000000000001',
      'a5000000-0000-0000-0000-000000000002', 'x', 'scheduled')$q$, '23514');
select t.expect_error('não agenda publicação em grupo privado/fechado', 'postgres', null,
  $q$insert into public.publications (user_id, offer_id, channel_id, content, status) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-000000000001',
      'a5000000-0000-0000-0000-000000000003', 'x', 'published')$q$, '23514');
-- rascunho em canal não aprovado é permitido (só não pode ser agendado)
insert into public.publications (id, user_id, offer_id, channel_id, content, status) values
  ('a6000000-0000-0000-0000-000000000009', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
   'a3000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000002', 'x', 'draft');
select t.expect_error('rascunho em canal não aprovado não pode ser agendado depois', 'postgres', null,
  $q$update public.publications set status = 'scheduled' where id = 'a6000000-0000-0000-0000-000000000009'$q$, '23514');
select t.expect_error('não dá para mover publicação agendada para canal não aprovado', 'postgres', null,
  $q$update public.publications set channel_id = 'a5000000-0000-0000-0000-000000000002'
     where id = 'a6000000-0000-0000-0000-000000000001'$q$, '23514');

select t.expect_int('cliques: usuário registra e lê os próprios cliques do painel', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$with i as (insert into public.clicks (user_id, product_id, stat_date, click_count)
       values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-000000000001', '2026-12-18', 12) returning 1)
     select count(*) from i$q$, 1);
select t.expect_error('cliques: mesmo produto/dia/origem não duplica', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.clicks (user_id, product_id, stat_date, click_count)
     values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-000000000001', '2026-12-18', 99)$q$, '23505');
select t.expect_int('cliques: B não enxerga os cliques do A', 'authenticated', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  'select count(*) from public.clicks', 0);
select t.expect_error('cliques: não aceita contagem negativa', 'postgres', null,
  $q$insert into public.clicks (user_id, product_id, stat_date, click_count)
     values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-000000000001', '2026-12-17', -1)$q$, '23514');
select t.expect_error('cliques: exige link ou produto', 'postgres', null,
  $q$insert into public.clicks (user_id, stat_date, click_count)
     values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '2026-12-17', 1)$q$, '23514');

insert into public.sales (user_id, external_order_id, sale_amount_cents, occurred_at)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ORDER-1', 10000, now());
select t.expect_int('venda "Recusada" (rejected) é aceita', 'postgres', null,
  $q$with i as (insert into public.sales (user_id, external_order_id, sale_amount_cents, occurred_at, status)
       values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ORDER-REJ', 5000, now(), 'rejected') returning 1)
     select count(*) from i$q$, 1);
select t.expect_error('importar o mesmo pedido duas vezes é rejeitado (idempotência)', 'postgres', null,
  $q$insert into public.sales (user_id, external_order_id, sale_amount_cents, occurred_at)
     values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ORDER-1', 10000, now())$q$, '23505');
select t.expect_error('venda com status inválido é rejeitada', 'postgres', null,
  $q$insert into public.sales (user_id, external_order_id, sale_amount_cents, occurred_at, status)
     values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ORDER-2', 1, now(), 'estimada')$q$, '23514');

do $$ begin raise notice '--- Fila de jobs: concorrência e recuperação ---'; end $$;

insert into public.automation_jobs (id, user_id, type, run_at, max_attempts, idempotency_key) values
  ('a7000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'refresh_prices', now() - interval '1 minute', 2, 'refresh:2026-12-19');

select t.expect_error('job com mesma idempotency_key é rejeitado', 'postgres', null,
  $q$insert into public.automation_jobs (user_id, type, idempotency_key)
     values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'refresh_prices', 'refresh:2026-12-19')$q$, '23505');
select t.expect_error('authenticated não pode executar claim_automation_job', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select * from public.claim_automation_job('hacker')$q$, '42501');

select t.expect_int('worker 1 reivindica o job', 'service_role', null,
  $q$select count(*) from public.claim_automation_job('worker-1', 60)$q$, 1);
select t.expect_int('worker 2 não reivindica job já travado', 'service_role', null,
  $q$select count(*) from public.claim_automation_job('worker-2', 60)$q$, 0);

-- simula queda do worker 1: o lock expira
update public.automation_jobs set locked_until = now() - interval '1 second' where id = 'a7000000-0000-0000-0000-000000000001';
select t.expect_int('após lock expirar, outro worker retoma o job', 'service_role', null,
  $q$select count(*) from public.claim_automation_job('worker-2', 60)$q$, 1);
select t.expect_int('tentativas foram contadas (2) e dono atualizado', 'postgres', null,
  $q$select count(*) from public.automation_jobs where id = 'a7000000-0000-0000-0000-000000000001' and attempts = 2 and locked_by = 'worker-2'$q$, 1);

-- esgotou max_attempts (2): não deve mais ser reivindicado
update public.automation_jobs set locked_until = now() - interval '1 second' where id = 'a7000000-0000-0000-0000-000000000001';
select t.expect_int('job que esgotou as tentativas não é reivindicado de novo', 'service_role', null,
  $q$select count(*) from public.claim_automation_job('worker-3', 60)$q$, 0);

do $$ begin raise notice '--- Migration 3: entrada manual e avaliação de ofertas ---'; end $$;

select t.expect_int('A registra produto manual via função', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.register_price_observation('MANUAL-1', 'Notebook X', 250000, true, 'https://exemplo.com/x', null, null, null, 300000)) s$q$, 1);
select t.expect_int('produto manual criado para A', 'postgres', null,
  $q$select count(*) from public.products where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and external_id = 'MANUAL-1' and current_price_cents = 250000$q$, 1);
select t.expect_int('observação de preço gravada com data atual (sem retroativo)', 'postgres', null,
  $q$select count(*) from public.price_history h join public.products p on p.id = h.product_id
     where p.external_id = 'MANUAL-1' and p.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and h.observed_at > now() - interval '1 minute'$q$, 1);
select t.expect_int('segunda chamada atualiza o mesmo produto e soma observação', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.register_price_observation('MANUAL-1', 'Notebook X', 240000)) s$q$, 1);
select t.expect_int('continua 1 produto e agora 2 observações', 'postgres', null,
  $q$select (select count(*) from public.products where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and external_id = 'MANUAL-1') * 10
          + (select count(*) from public.price_history h join public.products p on p.id = h.product_id where p.external_id = 'MANUAL-1' and p.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$q$, 12);
select t.expect_error('preço zero na função é rejeitado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public.register_price_observation('MANUAL-2', 'Y', 0)$q$, '22023');
select t.expect_error('título vazio na função é rejeitado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public.register_price_observation('MANUAL-3', '  ', 1000)$q$, '22023');
select t.expect_error('anon não executa register_price_observation', 'anon', null,
  $q$select public.register_price_observation('MANUAL-9', 'Z', 1000)$q$, '42501');
select t.expect_int('B não enxerga produto manual do A', 'authenticated', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  $q$select count(*) from public.products where external_id = 'MANUAL-1'$q$, 0);

select t.expect_int('avaliação 80 abre oferta pendente de aprovação', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.submit_offer_evaluation(
       (select id from public.products where external_id = 'MANUAL-1'), 80, 'good', '{}'::jsonb, array['commission_unknown'], 300000, 12.5)) s$q$, 1);
select t.expect_int('oferta está pending_approval com score 80', 'postgres', null,
  $q$select count(*) from public.offers o join public.products p on p.id = o.product_id
     where p.external_id = 'MANUAL-1' and p.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and o.status = 'pending_approval' and o.latest_score = 80$q$, 1);
select t.expect_int('reavaliar com 50 não duplica oferta e volta para scored', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.submit_offer_evaluation(
       (select id from public.products where external_id = 'MANUAL-1'), 50, 'low', '{}'::jsonb, '{}', null, null)) s$q$, 1);
select t.expect_int('1 oferta aberta, status scored, 2 pontuações guardadas', 'postgres', null,
  $q$select (select count(*) from public.offers o join public.products p on p.id = o.product_id where p.external_id = 'MANUAL-1' and p.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and o.status = 'scored') * 10
          + (select count(*) from public.offer_scores s join public.offers o on o.id = s.offer_id join public.products p on p.id = o.product_id where p.external_id = 'MANUAL-1' and p.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$q$, 12);
select t.expect_error('score fora de 0..100 na função é rejeitado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public.submit_offer_evaluation((select id from public.products where external_id = 'MANUAL-1'), 101, 'x', '{}'::jsonb, '{}', null, null)$q$, '22023');
select t.expect_error('A não avalia produto do B', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public.submit_offer_evaluation('b2000000-0000-0000-0000-000000000001', 80, 'x', '{}'::jsonb, '{}', null, null)$q$, '42501');
select t.expect_error('anon não executa submit_offer_evaluation', 'anon', null,
  $q$select public.submit_offer_evaluation('b2000000-0000-0000-0000-000000000001', 80, 'x', '{}'::jsonb, '{}', null, null)$q$, '42501');

update public.offers set status = 'approved' where product_id = (select id from public.products where external_id = 'MANUAL-1' and user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select t.expect_int('oferta aprovada mantém o status ao reavaliar', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.submit_offer_evaluation((select id from public.products where external_id = 'MANUAL-1'), 90, 'great', '{}'::jsonb, '{}', null, null)) s$q$, 1);
select t.expect_int('status segue approved após reavaliação', 'postgres', null,
  $q$select count(*) from public.offers o join public.products p on p.id = o.product_id where p.external_id = 'MANUAL-1' and p.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and o.status = 'approved' and o.latest_score = 90$q$, 1);

do $$ begin raise notice '--- Migration 4: vendas importadas e proteção do histórico ---'; end $$;

select t.expect_int('registrar o mesmo preço de novo em seguida não cria observação extra', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.register_price_observation('MANUAL-1', 'Notebook X', 240000), public.register_price_observation('MANUAL-1', 'Notebook X', 240000)) s$q$, 1);
select t.expect_int('histórico do MANUAL-1 continua com 2 observações', 'postgres', null,
  $q$select count(*) from public.price_history h join public.products p on p.id = h.product_id where p.external_id = 'MANUAL-1' and p.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$q$, 2);
select t.expect_int('preço diferente é sempre registrado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.register_price_observation('MANUAL-1', 'Notebook X', 235000)) s$q$, 1);
select t.expect_int('agora 3 observações', 'postgres', null,
  $q$select count(*) from public.price_history h join public.products p on p.id = h.product_id where p.external_id = 'MANUAL-1' and p.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$q$, 3);

select t.expect_int('importa 2 vendas com comissões', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select (public.import_sales('[{"external_order_id":"ML-1","occurred_at":"2026-12-01T10:00:00Z","sale_amount_cents":10000,"commission_cents":800,"status":"pending","commission_status":"pending","external_item_id":"MANUAL-1"},
                                 {"external_order_id":"ML-2","occurred_at":"2026-12-02T10:00:00Z","sale_amount_cents":5000,"commission_cents":0,"status":"rejected","commission_status":"rejected"}]'::jsonb,
                                'rel.csv', 'sha-aaa')->>'inserted')::bigint$q$, 2);
select t.expect_int('2 vendas, 2 comissões e produto vinculado pelo item', 'postgres', null,
  $q$select (select count(*) from public.sales where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and external_order_id in ('ML-1','ML-2')) * 100
          + (select count(*) from public.commissions c join public.sales s on s.id = c.sale_id where s.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and s.external_order_id in ('ML-1','ML-2')) * 10
          + (select count(*) from public.sales where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and external_order_id = 'ML-1' and product_id is not null)$q$, 221);
select t.expect_error('mesmo arquivo importado duas vezes é rejeitado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public.import_sales('[]'::jsonb, 'rel.csv', 'sha-aaa')$q$, '23505');
select t.expect_int('novo relatório atualiza o status do mesmo pedido (sem duplicar)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select (public.import_sales('[{"external_order_id":"ML-1","occurred_at":"2026-12-01T10:00:00Z","sale_amount_cents":10000,"commission_cents":800,"status":"confirmed","commission_status":"approved"}]'::jsonb,
                                'rel2.csv', 'sha-bbb')->>'updated')::bigint$q$, 1);
select t.expect_int('ML-1 agora confirmada/aprovada, ainda 1 linha de cada', 'postgres', null,
  $q$select count(*) from public.sales s join public.commissions c on c.sale_id = s.id
     where s.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and s.external_order_id = 'ML-1' and s.status = 'confirmed' and c.status = 'approved' and c.approved_at is not null and c.paid_at is null$q$, 1);
select t.expect_error('valor negativo é rejeitado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public.import_sales('[{"external_order_id":"ML-9","occurred_at":"2026-12-01T10:00:00Z","sale_amount_cents":-1}]'::jsonb)$q$, '22023');
select t.expect_error('status inválido é rejeitado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public.import_sales('[{"external_order_id":"ML-9","occurred_at":"2026-12-01T10:00:00Z","sale_amount_cents":100,"status":"estimada"}]'::jsonb)$q$, '23514');
select t.expect_error('anon não executa import_sales', 'anon', null,
  $q$select public.import_sales('[]'::jsonb)$q$, '42501');
select t.expect_int('B não enxerga as vendas do A', 'authenticated', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  $q$select count(*) from public.sales where external_order_id like 'ML-%'$q$, 0);

do $$ begin raise notice '--- Migration 5: funções do worker ---'; end $$;

select t.expect_int('worker cria candidato na fonte mercadolivre_api', 'service_role', null,
  $q$select count(*) from (select public.service_upsert_candidate('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'MLB900', 'Produto Auto', 10000, true, 'https://x', null, null, null, null, 4.5, 10, 100)) s$q$, 1);
select t.expect_int('candidato gravado com fonte api e 1 observação', 'postgres', null,
  $q$select (select count(*) from public.products p join public.product_sources ps on ps.id = p.source_id
              where p.user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and p.external_id = 'MLB900' and ps.key = 'mercadolivre_api' and ps.kind = 'api') * 10
          + (select count(*) from public.price_history h join public.products p on p.id = h.product_id where p.external_id = 'MLB900')$q$, 11);
select t.expect_int('worker registra novo preço no produto (preço diferente)', 'service_role', null,
  $q$select count(*) from (select public.service_record_observation('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select id from public.products where external_id = 'MLB900' and user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 9000, true)) s where true$q$, 1);
select t.expect_int('mesma leitura repetida em seguida não duplica', 'service_role', null,
  $q$select case when public.service_record_observation('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select id from public.products where external_id = 'MLB900' and user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 9000, true) then 1 else 0 end$q$, 0);
select t.expect_int('produto atualizado para o preço novo e 2 observações', 'postgres', null,
  $q$select (select current_price_cents from public.products where external_id = 'MLB900' and user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') * 10
          + (select count(*) from public.price_history h join public.products p on p.id = h.product_id where p.external_id = 'MLB900')$q$, 90002);
select t.expect_error('worker não grava em produto de outro usuário', 'service_role', null,
  $q$select public.service_record_observation('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', (select id from public.products where external_id = 'MLB900' and user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 8000, true)$q$, '42501');
select t.expect_error('preço inválido é recusado', 'service_role', null,
  $q$select public.service_record_observation('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select id from public.products where external_id = 'MLB900' and user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 0, true)$q$, '22023');
select t.expect_int('worker avalia e abre oferta pendente', 'service_role', null,
  $q$select count(*) from (select public.service_submit_offer_evaluation('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select id from public.products where external_id = 'MLB900' and user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 77, 'good', '{}'::jsonb, '{}', null, null)) s$q$, 1);
select t.expect_int('oferta do MLB900 está pending_approval', 'postgres', null,
  $q$select count(*) from public.offers o join public.products p on p.id = o.product_id where p.external_id = 'MLB900' and o.status = 'pending_approval' and o.latest_score = 77$q$, 1);
select t.expect_error('usuário logado NÃO executa service_record_observation', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public.service_record_observation('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select id from public.products where external_id = 'MLB900' and user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 5000, true)$q$, '42501');
select t.expect_error('usuário logado NÃO executa service_upsert_candidate', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public.service_upsert_candidate('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'MLB901', 'X', 100)$q$, '42501');
select t.expect_error('usuário logado NÃO executa o núcleo _record_observation', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public._record_observation('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select id from public.products where external_id = 'MLB900' and user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 5000, true)$q$, '42501');
select t.expect_error('anon NÃO executa service_submit_offer_evaluation', 'anon', null,
  $q$select public.service_submit_offer_evaluation('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (select id from public.products where external_id = 'MLB900' and user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 50, 'x', '{}'::jsonb, '{}', null, null)$q$, '42501');
select t.expect_int('função do usuário continua funcionando após a refatoração', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.register_price_observation('MANUAL-77', 'Teste refator', 5000)) s$q$, 1);
select t.expect_int('curadoria manual: nota 38 abaixo do mínimo vira pending_approval com p_min_score = 0', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.submit_offer_evaluation(p_product_id => (select id from public.products where external_id = 'MANUAL-77'), p_score => 38, p_band_key => 'weak', p_components => '{}'::jsonb, p_flags => array['manual_curation'], p_reference_price_cents => null, p_verified_discount_pct => null, p_min_score => 0)) s$q$, 1);
select t.expect_int('oferta de curadoria manual guarda a nota real e o aviso', 'postgres', null,
  $q$select count(*) from public.offers o join public.products p on p.id = o.product_id where p.external_id = 'MANUAL-77' and o.status = 'pending_approval' and o.latest_score = 38 and o.verified_discount_pct is null$q$, 1);
select t.expect_int('sem curadoria manual, nota 38 não vai à aprovação (outro produto)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.register_price_observation('MANUAL-78', 'Outro', 4000)) s$q$, 1);
select t.expect_int('nota 38 sem override fica só pontuada', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from (select public.submit_offer_evaluation(p_product_id => (select id from public.products where external_id = 'MANUAL-78'), p_score => 38, p_band_key => 'weak', p_components => '{}'::jsonb, p_flags => '{}', p_reference_price_cents => null, p_verified_discount_pct => null)) s$q$, 1);
select t.expect_int('MANUAL-78 ficou scored', 'postgres', null,
  $q$select count(*) from public.offers o join public.products p on p.id = o.product_id where p.external_id = 'MANUAL-78' and o.status = 'scored'$q$, 1);
select t.expect_int('migration 6: usuário cadastra conta de afiliado da Shopee', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$with i as (insert into public.affiliate_accounts (user_id, program, affiliate_tag) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'shopee', 'meu-apelido-shopee') returning 1) select count(*) from i$q$, 1);
select t.expect_error('migration 6: programa desconhecido continua recusado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.affiliate_accounts (user_id, program, affiliate_tag) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'amazon', 'x')$q$, '23514');
select t.expect_error('migration 6: mesma conta Shopee duplicada é recusada', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.affiliate_accounts (user_id, program, affiliate_tag) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'shopee', 'meu-apelido-shopee')$q$, '23505');

-- ---------------------------------------------------------------------------
-- Migration 7: fila de publicação e horários
-- ---------------------------------------------------------------------------
do $$ begin raise notice '--- Fila de publicação (migration 7) ---'; end $$;

insert into public.channels (id, user_id, kind, name, is_public, media_approved_at) values
  ('a5000000-0000-0000-0000-000000000004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'telegram', 'Canal A fila', true, now());
insert into public.products (id, user_id, source_id, external_id, title, current_price_cents) values
  ('a2000000-0000-0000-0000-0000000000f1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'QUEUE-1', 'Fila 1', 9259),
  ('a2000000-0000-0000-0000-0000000000f2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'QUEUE-2', 'Fila 2', 5000),
  ('a2000000-0000-0000-0000-0000000000f3', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'QUEUE-3', 'Fila 3', 7000);
insert into public.offers (id, user_id, product_id, price_cents, status) values
  ('a3000000-0000-0000-0000-0000000000f1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-0000000000f1', 9259, 'approved'),
  ('a3000000-0000-0000-0000-0000000000f2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-0000000000f2', 5000, 'approved'),
  ('a3000000-0000-0000-0000-0000000000f3', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a2000000-0000-0000-0000-0000000000f3', 7000, 'approved');

select t.expect_int('usuário cria configuração do canal: fila nasce desligada com 5 horários padrão', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$with i as (insert into public.channel_settings (user_id, channel_id) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a5000000-0000-0000-0000-000000000004') returning queue_enabled, post_times)
     select count(*) from i where queue_enabled = false and array_length(post_times, 1) = 5 and post_times[1] = '09:00'$q$, 1);
select t.expect_error('horário inválido (25:00) é recusado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$update public.channel_settings set post_times = array['25:00'] where channel_id = 'a5000000-0000-0000-0000-000000000004'$q$, '23514');
select t.expect_error('lista de horários vazia é recusada', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$update public.channel_settings set post_times = '{}' where channel_id = 'a5000000-0000-0000-0000-000000000004'$q$, '23514');
select t.expect_int('usuário liga a fila e troca os horários', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$with u as (update public.channel_settings set queue_enabled = true, post_times = array['08:00', '20:15'] where channel_id = 'a5000000-0000-0000-0000-000000000004' returning 1) select count(*) from u$q$, 1);
select t.expect_error('não dá para criar configuração para canal de outro usuário', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.channel_settings (user_id, channel_id) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'b5000000-0000-0000-0000-000000000001')$q$, '23503');

select t.expect_int('usuário enfileira duas ofertas (com preço do momento)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$with i as (insert into public.publications (user_id, offer_id, channel_id, content, status, scheduled_for, queued_price_cents) values
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-0000000000f1', 'a5000000-0000-0000-0000-000000000004', 'texto 1', 'scheduled', now() - interval '2 hours', 9259),
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-0000000000f2', 'a5000000-0000-0000-0000-000000000004', 'texto 2', 'scheduled', now() - interval '1 hour', 5000)
     returning 1) select count(*) from i$q$, 2);
select t.expect_error('a mesma oferta não entra duas vezes na fila do canal', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.publications (user_id, offer_id, channel_id, content, status, scheduled_for, queued_price_cents) values
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-0000000000f1', 'a5000000-0000-0000-0000-000000000004', 'de novo', 'scheduled', now(), 9259)$q$, '23505');
select t.expect_error('não dá para enfileirar em canal sem mídia aprovada', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.publications (user_id, offer_id, channel_id, content, status, scheduled_for, queued_price_cents) values
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-0000000000f3', 'a5000000-0000-0000-0000-000000000002', 'x', 'scheduled', now(), 7000)$q$, '23514');
select t.expect_error('preço da fila zero é recusado', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$update public.publications set queued_price_cents = 0 where content = 'texto 1'$q$, '23514');
select t.expect_int('outro usuário não enxerga a fila do A', 'authenticated', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  $q$select count(*) from public.publications where channel_id = 'a5000000-0000-0000-0000-000000000004'$q$, 0);

select t.expect_error('usuário logado NÃO executa service_claim_next_publication', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select * from public.service_claim_next_publication('a5000000-0000-0000-0000-000000000004', now())$q$, '42501');
select t.expect_error('anon NÃO executa service_claim_next_publication', 'anon', null,
  $q$select * from public.service_claim_next_publication('a5000000-0000-0000-0000-000000000004', now())$q$, '42501');
select t.expect_error('usuário logado NÃO executa service_fail_stuck_publications', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select public.service_fail_stuck_publications()$q$, '42501');

select t.expect_int('agendador pega o item MAIS ANTIGO da fila e o marca como publishing', 'service_role', null,
  $q$select count(*) from public.service_claim_next_publication('a5000000-0000-0000-0000-000000000004', now() - interval '3 hours') c
      where c.content = 'texto 1' and c.queued_price_cents = 9259 and c.send_attempts = 0$q$, 1);
select t.expect_int('o item pego está publishing e o outro continua na fila', 'postgres', null,
  $q$select (select count(*) from public.publications where content = 'texto 1' and status = 'publishing') * 10
          + (select count(*) from public.publications where content = 'texto 2' and status = 'scheduled')$q$, 11);
select t.expect_int('mesmo horário já atendido: segunda chamada não pega nada (sem post duplo)', 'service_role', null,
  $q$select count(*) from public.service_claim_next_publication('a5000000-0000-0000-0000-000000000004', now() - interval '3 hours')$q$, 0);

update public.publications set status = 'published', published_at = now() - interval '30 minutes', external_post_id = '1' where content = 'texto 1';
select t.expect_int('horário novo (depois da última publicação): o próximo da fila sai', 'service_role', null,
  $q$select count(*) from public.service_claim_next_publication('a5000000-0000-0000-0000-000000000004', now() - interval '10 minutes') c where c.content = 'texto 2'$q$, 1);
select t.expect_int('fila vazia: nada a pegar em outro horário', 'service_role', null,
  $q$select count(*) from public.service_claim_next_publication('a5000000-0000-0000-0000-000000000004', now() + interval '1 hour')$q$, 0);

insert into public.publications (user_id, offer_id, channel_id, content, status, updated_at) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-0000000000f3', 'a5000000-0000-0000-0000-000000000004', 'travada', 'publishing', now() - interval '1 hour');
select t.expect_int('item publishing há mais de 15 min é marcado como falha', 'service_role', null,
  $q$select public.service_fail_stuck_publications()$q$, 1);
select t.expect_int('o item travado virou failed com motivo e liberou a oferta para nova fila', 'postgres', null,
  $q$select count(*) from public.publications where content = 'travada' and status = 'failed' and last_error like 'Interrompida%'$q$, 1);

do $$ begin raise notice '--- Descobertas (migration 8): candidatos de fontes externas ---'; end $$;

insert into public.discovery_leads (id, user_id, source, source_ref, source_url, title, ml_url, external_id, listed_price_cents) values
  ('a6000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pelando', 'roteador-dlink-dir859',
   'https://www.pelando.com.br/d/roteador-dlink-dir859', 'Roteador D-Link DIR-859',
   'https://produto.mercadolivre.com.br/MLB-1031720043-roteador', 'MLB1031720043', 14300),
  ('a6000000-0000-0000-0000-000000000002', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'pelando', 'outra-oferta-do-b',
   'https://www.pelando.com.br/d/outra-oferta-do-b', 'Oferta do usuário B', null, null, null);

select t.expect_error('anon não lê discovery_leads', 'anon', null,
  $q$select count(*) from public.discovery_leads$q$, '42501');
select t.expect_int('usuário A só vê o próprio candidato', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from public.discovery_leads$q$, 1);
select t.expect_int('usuário B só vê o próprio candidato', 'authenticated', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  $q$select count(*) from public.discovery_leads$q$, 1);
select t.expect_error('anon não cria discovery_leads', 'anon', null,
  $q$insert into public.discovery_leads (user_id, source, source_ref, source_url, title) values
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pelando', 'x', 'https://www.pelando.com.br/d/x', 'X')$q$, '42501');
select t.expect_error('usuário logado não cria discovery_leads (só o worker)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.discovery_leads (user_id, source, source_ref, source_url, title) values
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pelando', 'y', 'https://www.pelando.com.br/d/y', 'Y')$q$, '42501');
select t.expect_error('fonte desconhecida é recusada', 'service_role', null,
  $q$insert into public.discovery_leads (user_id, source, source_ref, source_url, title) values
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'promobit', 'z', 'https://www.promobit.com.br/d/z', 'Z')$q$, '23514');
select t.expect_error('o mesmo link do Pelando não entra duas vezes', 'service_role', null,
  $q$insert into public.discovery_leads (user_id, source, source_ref, source_url, title) values
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'pelando', 'roteador-dlink-dir859', 'https://www.pelando.com.br/d/roteador-dlink-dir859', 'Repetido')$q$, '23505');
select t.expect_int('usuário A dispensa o próprio candidato (só o status muda)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$update public.discovery_leads set status = 'dismissed' where id = 'a6000000-0000-0000-0000-000000000001' returning 1$q$, 1);
select t.expect_error('usuário A não pode editar o título do candidato', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$update public.discovery_leads set title = 'Outro título' where id = 'a6000000-0000-0000-0000-000000000001'$q$, '42501');
select t.expect_int('usuário A não enxerga nem altera o candidato do B', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$update public.discovery_leads set status = 'dismissed' where id = 'a6000000-0000-0000-0000-000000000002' returning 1$q$, null::bigint);

do $$ begin raise notice '--- Descobertas: fontes (categorias) por usuário (migration 9) ---'; end $$;

select t.expect_int('uma categoria cadastrada sem dizer "enabled" nasce desligada (padrão seguro)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.discovery_sources (user_id, label, listing_url) values
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tecnologia', 'https://www.pelando.com.br/c/tech-lover') returning (enabled = false)::int$q$, 1);
select t.expect_int('o app cadastra uma categoria já ligada (como a tela faz)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$update public.discovery_sources set enabled = true where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and label = 'Tecnologia' returning 1$q$, 1);
select t.expect_int('usuário A cadastra uma segunda categoria (Casa)', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.discovery_sources (user_id, label, listing_url) values
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Casa', 'https://www.pelando.com.br/c/casa') returning 1$q$, 1);
select t.expect_error('url de listagem fora do domínio da Pelando é recusada', 'authenticated', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  $q$insert into public.discovery_sources (user_id, label, listing_url) values
       ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'X', 'https://www.promobit.com.br/x')$q$, '23514');
select t.expect_error('a mesma categoria não entra duas vezes para o mesmo usuário', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.discovery_sources (user_id, label, listing_url) values
       ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tecnologia de novo', 'https://www.pelando.com.br/c/tech-lover')$q$, '23505');
select t.expect_error('usuário não cadastra categoria para outro usuário', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$insert into public.discovery_sources (user_id, label, listing_url) values
       ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Y', 'https://www.pelando.com.br/c/y')$q$, '42501');
select t.expect_int('usuário A enxerga as próprias duas categorias', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$select count(*) from public.discovery_sources where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$q$, 2);
select t.expect_int('usuário A desliga uma categoria sem mexer na outra', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$update public.discovery_sources set enabled = false where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and label = 'Casa' returning 1$q$, 1);
select t.expect_int('usuário B não vê nem altera as categorias do A', 'authenticated', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  $q$select count(*) from public.discovery_sources where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$q$, 0);
select t.expect_int('service_role enxerga as categorias ligadas de todo mundo', 'service_role', null,
  $q$select count(*) from public.discovery_sources where enabled = true$q$, 1);
select t.expect_int('usuário A remove uma categoria', 'authenticated', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  $q$delete from public.discovery_sources where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and label = 'Casa' returning 1$q$, 1);

do $$ begin raise notice '=== TODOS OS TESTES DE BANCO PASSARAM ==='; end $$;

rollback;
