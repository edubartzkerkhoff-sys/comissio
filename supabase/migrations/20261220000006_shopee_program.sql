-- Comissio — migration 6: permite cadastrar a conta de afiliado da Shopee.
-- A coluna affiliate_accounts.program só aceitava 'mercadolivre'. Nada mais muda: produtos, ofertas, links,
-- publicações e comissões já são independentes de marketplace (o código do produto identifica a loja).

do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.affiliate_accounts'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%program%'
  loop
    execute format('alter table public.affiliate_accounts drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.affiliate_accounts
  add constraint affiliate_accounts_program_check check (program in ('mercadolivre', 'shopee'));
