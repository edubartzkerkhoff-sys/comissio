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

do $$ begin raise notice '=== TODOS OS TESTES DE BANCO PASSARAM ==='; end $$;

rollback;
