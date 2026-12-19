# Comissio — Arquitetura

## Visão em camadas
```
┌────────────────────────── Cloudflare ───────────────────────────┐
│  App web (TanStack Start, SSR)        Worker "tick" (Cron)        │
│  - Painel admin / Central de aprovação  - autentica com           │
│  - Server functions (usa JWT do         CRON_SHARED_SECRET        │
│    usuário; nunca service_role)         - claim_automation_job()  │
│                                         - executa handlers        │
│  (sem redirecionador: links de afiliado nunca são alterados)      │
└──────────────┬──────────────────────────────┬────────────────────┘
               │ JWT do usuário (RLS)          │ service_role (só backend)
               ▼                               ▼
┌──────────────────────────── Supabase ────────────────────────────┐
│ Auth │ PostgreSQL (RLS, FKs compostas, fila de jobs, histórico)   │
└───────────────────────────────────────────────────────────────────┘
        ▲ conectores (interfaces independentes)
        │ Fontes: ML API (se viável) · CSV · manual · feeds autorizados
        │ Canais: Telegram (auto) · WhatsApp/Instagram/Facebook (assistido) · Site
        │ IA: provedores LLM intercambiáveis
```

## Componentes

| Componente | Responsabilidade | Estado |
|---|---|---|
| `src/lib/scoring` | Verificação de desconto por histórico + pontuação 0–100, determinístico | **Implementado e testado** |
| `supabase/migrations` | Esquema, RLS, privilégios, fila de jobs | **Implementado e testado** (PostgreSQL 16 + shim) |
| `src/lib/connectors/*` | Interface `SourceConnector` / `ChannelConnector` | Planejado (Fase 1/4) |
| Worker `tick` | Consome `automation_jobs`, executa rotinas | Planejado (Fase 1) |
| Motor de IA | Geração + validador anti-invenção + registro de custo | Planejado (Fase 3) |
| Distribuição | Fila de publicação, limites, dedupe, logs | Planejado (Fase 4) |
| Financeiro | Importação CSV, conciliação, KPIs | Planejado (Fase 5) |

## Fluxo de dados principal
1. **Descoberta:** job `discover_products` → conector da fonte → upsert em `products` + linha em `price_history` (uma observação por coleta).
2. **Avaliação:** job `score_offers` → `scoreOffer()` com histórico → grava `offer_scores` (componentes e flags auditáveis) e atualiza `offers.latest_score`.
3. **Monetização (após aprovação):** oferta aprovada sem link ativo → fila "links pendentes" → o usuário gera o link no gerador/barra de afiliados do ML (não há API) e cola no sistema → `affiliate_links` (`origin = 'manual_import'`). O link é guardado e publicado exatamente como veio.
4. **Texto:** job `generate_copy` → IA → validador (números do texto == dados da oferta) → `ai_generations` (cacheado por `prompt_hash`).
5. **Aprovação:** Central de Aprovação (`offers.status`: `pending_approval` → `approved`/`rejected`).
6. **Publicação:** `publications` + `publication_queue` → conector do canal; limites por canal (`channel_settings`); índice único impede duplicar oferta no canal.
7. **Resultados:** números do painel do afiliado (entrada manual; CSV só se existir) → `import_batches` (hash impede reimportar o mesmo arquivo) → `sales` (idempotente por `external_order_id`) → `commissions`; cliques diários em `clicks`. Status do painel: Em revisão/Aprovada/Recusada/Cancelada (validação até 60 dias).

## Fila de jobs e resiliência
- `claim_automation_job(worker, lock_seconds)` reivindica atomicamente (`FOR UPDATE SKIP LOCKED`): dois workers nunca pegam o mesmo job.
- Job `running` com `locked_until` vencido volta a ser elegível → **recuperação após reinicialização/queda** (testado).
- `attempts` / `max_attempts` limitam retentativas; ao esgotar, o job deixa de ser reivindicado (candidato a `dead`, tratado pelo worker).
- `idempotency_key` único por usuário evita criar o mesmo job duas vezes.
- Falha em um job não afeta os demais: cada job roda isolado e registra em `automation_logs`.

## Segurança em camadas
1. **RLS** em todas as tabelas; teste estrutural falha se alguma tabela nova ficar sem RLS.
2. **FKs compostas** (`user_id`, `id`): isolamento também na integridade referencial.
3. **Privilégios por coluna** em tabelas com credenciais; `anon` sem acesso algum.
4. Tabelas operacionais (`automation_*`, `publication_queue/logs`, `price_history`, `offer_scores`, `ai_generations`, `audit_logs`) são **somente leitura** para o cliente.
5. `claim_automation_job` executável apenas por `service_role`.
6. Chave `service_role` nunca no frontend (sem prefixo `VITE_`).
7. **Trigger de conformidade** (`enforce_channel_compliance`): publicação só pode ir a `scheduled/publishing/published` se o canal for público e tiver `media_approved_at`. Vale também para fluxos assistidos.

## Modelo de dados
Ver `supabase/migrations/20261219000001_initial_schema.sql` e `20261219000002_affiliate_program_compliance.sql` (canais aprovados/públicos, status `rejected`, `clicks` como agregado diário vindo do painel). Das 22 entidades pedidas, `users` é a tabela `auth.users` do Supabase e as outras 21 são tabelas em `public`. Foram acrescentadas `channel_categories`, `import_batches` e `audit_logs` (necessárias para N:N canal↔categoria, idempotência de importação e auditoria), totalizando 24 tabelas em `public`, todas com RLS.

## Estrutura de pastas
```
comissio/
├─ src/lib/scoring/        # motor de pontuação (feito)
├─ src/lib/connectors/     # interfaces de fontes/canais (Fase 1+)
├─ supabase/migrations/    # migrations versionadas
├─ supabase/tests/         # testes SQL (RLS, integridade, fila)
├─ tests/                  # testes TypeScript
├─ scripts/test-db.sh      # banco descartável + migrations + testes SQL
├─ docs/EXTERNAL_DEPENDENCIES.md
└─ *.md                    # documentação obrigatória na raiz
```
O app TanStack Start vive na mesma raiz: `src/routes/` (rotas por arquivo; `_app.tsx` é o layout protegido por login), `src/components/` (UI), `src/lib/` (dados, regras puras e cliente Supabase). As telas autenticadas usam `ssr: false` porque a sessão fica no navegador; os dados são protegidos pelo RLS, não pela tela.
