# Comissio

Plataforma de garimpo de ofertas e marketing de afiliados (Mercado Livre Brasil). **Status:** Fase 1 em andamento — motor de pontuação, banco de dados e **app web com login, categorias, canais, produtos (manual/CSV) com histórico de preços, avaliação de ofertas, Central de aprovação, links de afiliado e comissões**. A busca automática de ofertas ainda não está conectada (depende da aprovação do app no Mercado Livre Developers). Veja `CURRENT_STATUS.md` e `ROADMAP.md`.

Worker automático: `docs/WORKER.md`.

Documentação: `PROJECT_CONTEXT.md` · `ARCHITECTURE.md` · `BUSINESS_RULES.md` · `ROADMAP.md` · `CURRENT_STATUS.md` · `docs/EXTERNAL_DEPENDENCIES.md`.

## Requisitos
- Node.js 20+ (testado com 22) e npm
- Um projeto Supabase **só do Comissio** (nunca reutilize o de outra aplicação)
- Para os testes de banco: PostgreSQL 15+ local **descartável** e o cliente `psql`

## Instalação e execução local
```bash
npm install
cp .env.example .env     # preencha VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev              # http://localhost:3000
```
1. No Supabase, aplique as 5 migrations de `supabase/migrations/` na ordem (SQL Editor ou `supabase db push`).
2. Crie o seu usuário: Supabase → Authentication → Users → **Add user** (e-mail + senha, marque "Auto Confirm User").
3. Desative o cadastro público: Authentication → Sign In / Providers → desligue **Allow new users to sign up**.
4. Entre em `http://localhost:3000/login`. Em **Configurações → Verificar migrations** você confere se o banco está completo.

## Variáveis de ambiente
Ver `.env.example`. O frontend usa só `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` (públicas por desenho). A `SUPABASE_SERVICE_ROLE_KEY` é **somente backend**, nunca com prefixo `VITE_`. Nunca commite o `.env`.

## Comandos
```bash
npm test             # Vitest: motor de pontuação + funções do app
npm run typecheck    # TypeScript estrito
npm run build        # build de produção (também gera src/routeTree.gen.ts)

# Banco (RLS, integridade, fila de jobs). Cria e apaga um banco próprio:
export PGHOST=localhost PGPORT=5432 PGUSER=postgres   # use um Postgres de teste, NUNCA o de produção
npm run test:db
```
O teste de banco usa um *shim* mínimo de Supabase (`supabase/tests/00_supabase_shim.sql`); ele não substitui a verificação no projeto real (use **Configurações → Verificar migrations** no app).

## Deploy (futuro)
O projeto já está configurado para Cloudflare Workers (`wrangler.jsonc`, plugin do Vite). `npm run deploy` exige login no Cloudflare (`npx wrangler login`) e as variáveis `VITE_*` definidas no build.

## Uso do motor de pontuação
```ts
import { scoreOffer } from "./src/lib/scoring";

const result = scoreOffer({
  now: new Date().toISOString(),
  currentPriceCents: 80_000,
  priceHistory: [/* observações coletadas pelo sistema */],
  available: true,
});
// result.score (0–100), result.bandKey, result.components, result.discount, result.flags
```
Valores monetários são sempre **centavos inteiros**.
