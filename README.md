# Comissio

Plataforma de garimpo de ofertas e marketing de afiliados (Mercado Livre Brasil). **Status:** Fase 0 — fundação (motor de pontuação + banco). O aplicativo web ainda não foi criado; veja `CURRENT_STATUS.md` e `ROADMAP.md`.

Documentação: `PROJECT_CONTEXT.md` · `ARCHITECTURE.md` · `BUSINESS_RULES.md` · `ROADMAP.md` · `CURRENT_STATUS.md` · `docs/EXTERNAL_DEPENDENCIES.md`.

## Requisitos
- Node.js 20+ (testado com 22) e npm
- Para os testes de banco: servidor PostgreSQL 15+ local **descartável** e o cliente `psql`
- Para produção (fases seguintes): projeto Supabase **novo** e conta Cloudflare

## Instalação
```bash
npm install
cp .env.example .env   # preencha somente o que a fase atual exige
```

## Variáveis de ambiente
Ver `.env.example`. Resumo: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (**só backend**), credenciais do Mercado Livre, provedor/chaves de LLM e teto mensal, token do Telegram, `TOKEN_ENCRYPTION_KEY`, `CRON_SHARED_SECRET`. Nunca commite `.env`.

## Testes
```bash
npm test          # motor de pontuação (Vitest)
npm run typecheck # TypeScript estrito

# Banco (RLS, integridade, fila de jobs). Cria e apaga um banco próprio.
export PGHOST=localhost PGPORT=5432 PGUSER=postgres   # use um Postgres de teste, NUNCA o de produção
npm run test:db
```
O teste de banco usa um *shim* mínimo de Supabase (roles e `auth.uid()`), definido em `supabase/tests/00_supabase_shim.sql`. Ele não substitui a validação no projeto Supabase real.

## Migrations
`supabase/migrations/` (versionadas por timestamp). Para aplicar em um projeto Supabase real: `supabase link` + `supabase db push` (Supabase CLI) — faça isso somente no projeto **do Comissio**.

## Uso do motor de pontuação
```ts
import { scoreOffer } from "./src/lib/scoring";

const result = scoreOffer({
  now: new Date().toISOString(),
  currentPriceCents: 80_000,
  priceHistory: [/* observações coletadas pelo sistema */],
  available: true,
  // ...demais campos opcionais
});
// result.score (0–100), result.bandKey, result.components, result.discount, result.flags
```
Valores monetários são sempre **centavos inteiros**.
