# Comissio — Status atual

**Data:** 2026-12-19 · **Etapa:** Fase 0 — Fundação (concluída no núcleo) → próxima: spike da API do ML + app web (Fase 1)

Legenda: **Implementado** = código existe · **Testado** = testes automatizados passam · **Validado** = conferido em condições reais · **Pendente**.

## Funcionalidades

| Item | Implementado | Testado | Validado | Evidência / observação |
|---|:-:|:-:|:-:|---|
| Motor de pontuação 0–100 (`src/lib/scoring`) | ✅ | ✅ | ❌ | 25 testes Vitest + `tsc` sem erros. Só dados sintéticos. |
| Verificação de desconto por histórico | ✅ | ✅ | ❌ | Idem. Depende de haver fonte permitida de preços (ver riscos). |
| Migration 1 (24 tabelas, RLS, FKs compostas, privilégios, fila de jobs) | ✅ | ✅ | ✅ parcial | Aplicada no Supabase real (`comissio-dev`) pelo usuário; consulta de verificação retornou **8/8 `true`** (24 tabelas, RLS em todas, `anon` sem acesso, credenciais ocultas, `claim_automation_job` bloqueada para clientes). |
| Migration 2 (conformidade com o programa) | ✅ | ✅ | ❌ | **Ainda NÃO aplicada no Supabase real.** Canal só publica se público + mídia aprovada; status `rejected`; `clicks` agregado por dia sem redirecionador. |
| Isolamento entre usuários (RLS) | ✅ | ✅ | ⚠️ parcial | Testado em PostgreSQL 16 com shim; a estrutura foi conferida no Supabase real, mas o isolamento via login real ainda não. |
| Fila de jobs (claim atômico, recuperação, limite de tentativas) | ✅ | ✅ | ❌ | Testado em SQL; sem worker real ainda. |
| Prevenção de duplicidade | ✅ | ✅ | ❌ | Constraints/índices únicos testados. |
| Script de spike da API do ML (`scripts/spike-ml-api.mjs`) | ✅ | ⚠️ só sintaxe | ❌ | **Não executado**: o ambiente do Claude não alcança o ML. Precisa ser rodado pelo usuário. |
| CI (GitHub Actions) | ✅ | ❌ | ❌ | Workflow publicado; resultado na aba Actions **ainda não conferido**. |

## Testes realizados
- `npm test` → 25/25 (Vitest) · `npx tsc --noEmit` → sem erros.
- `npm run test:db` → **46/46** (migrations 1+2 em banco descartável).
- Durante o desenvolvimento houve dois erros **de teste** (não do código), ambos corrigidos: histórico de 7 dias abaixo do mínimo de 14; e um `UPDATE` na mesma instrução do `INSERT` que não enxergava a linha nova.

## Ainda NÃO existe (pendente)
- App web (TanStack Start), login, painel, Central de Aprovação.
- Conectores (ML, CSV/manual, Telegram), worker `tick`, agendamento.
- Motor de IA, publicação, importação/entrada de resultados, relatórios, painel de custos, rate limiting, alertas.

## Mudanças de rumo (2026-12-19, regras do programa informadas pelo usuário)
- **Redirecionador de cliques descartado** (redirecionar/encurtar é proibido). Cliques = entrada manual do painel.
- **Link de afiliado 100% manual** (sem API); gerado só para ofertas aprovadas.
- **Scraping proibido:** preços só de fonte permitida. Se não houver, modo curadoria manual.
- **Só canais públicos e aprovados como mídia**; aviso de publicidade obrigatório.

## Problemas conhecidos / riscos
1. **Regras do programa vêm de fontes secundárias**; conferir nos Termos oficiais.
2. **Fonte de preços indefinida:** depende do spike da API de catálogo. É o maior risco do projeto.
3. **Partida a frio:** sem ≥ 14 dias de histórico não há desconto comprovado.
4. **Senha do banco do Supabase foi exposta no chat** (não está em nenhum arquivo do repositório). Recomendado redefini-la.
5. Migrations futuras precisam de `revoke`/`grant` explícitos; o teste estrutural acusa RLS ausente ou acesso de `anon`.
6. `price_history` crescerá rápido: definir retenção antes de produção.
7. Dependências npm não auditadas.

## Próxima tarefa
1. Usuário: aplicar a migration 2 no SQL Editor do Supabase e rodar a verificação.
2. Usuário: rodar `node scripts/spike-ml-api.mjs` (com App ID/Secret do ML) e colar o resumo.
3. Claude: com o resultado, escolher o modo de descoberta e criar o app TanStack Start + login.
