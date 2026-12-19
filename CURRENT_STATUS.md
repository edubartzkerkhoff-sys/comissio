# Comissio — Status atual

**Data:** 2026-12-19 · **Etapa:** Fase 0 — Fundação (núcleo concluído; itens de publicação/CI pendentes)

Legenda: **Implementado** = código existe · **Testado** = testes automatizados passam · **Validado** = fluxo conferido em condições reais · **Pendente**.

## Funcionalidades

| Item | Implementado | Testado | Validado | Evidência / observação |
|---|:-:|:-:|:-:|---|
| Motor de pontuação 0–100 (`src/lib/scoring`) | ✅ | ✅ | ❌ | 25 testes Vitest passando + `tsc` sem erros. Só dados sintéticos; nunca rodou com dados reais do ML. |
| Verificação de desconto por histórico | ✅ | ✅ | ❌ | Idem. Cobre histórico insuficiente, janela de dias, preço "de" inflado, lookback. |
| Faixas e pesos configuráveis + validação | ✅ | ✅ | ❌ | Testes de configuração inválida. Ainda não ligado a `system_settings`. |
| Migration inicial (24 tabelas, RLS, FKs compostas, privilégios) | ✅ | ✅ | ⚠️ parcial | 36 verificações SQL passando em PostgreSQL 16.15 com **shim** de Supabase. **Não aplicada em um projeto Supabase real.** |
| Isolamento entre usuários (RLS) | ✅ | ✅ | ⚠️ parcial | Testado com papéis `authenticated`/`anon`/`service_role`; faltam testes via API real do Supabase. |
| Credenciais ilegíveis ao cliente | ✅ | ✅ | ⚠️ parcial | Privilégios por coluna; mesma ressalva do shim. |
| Fila de jobs (claim atômico, recuperação após queda, limite de tentativas) | ✅ | ✅ | ❌ | Testado em SQL (2 "workers", lock expirado, tentativas esgotadas). Nenhum worker real ainda. |
| Prevenção de duplicidade (publicação, oferta aberta, pedido, arquivo) | ✅ | ✅ | ❌ | Índices/constraints únicas testados. |
| Documentação base | ✅ | — | — | Este conjunto de arquivos. |

## Testes realizados
- `npm test` → 25/25 (Vitest).
- `npx tsc --noEmit` → sem erros.
- `npm run test:db` → 36/36 na última execução (3 execuções em bancos descartáveis, sempre sem falhas; as duas primeiras tinham 34 verificações, as 2 guardas estruturais foram adicionadas depois).
- Uma falha ocorreu durante o desenvolvimento (teste com histórico de 7 dias, abaixo do mínimo de 14): era erro do **teste**, corrigido; o motor estava correto ao recusar.

## Ainda NÃO existe (pendente)
- Aplicativo web (TanStack Start), login, painel, Central de Aprovação.
- Qualquer conector (Mercado Livre, CSV, Telegram), worker `tick`, agendamento.
- Motor de IA, publicação, redirecionador de cliques, importação financeira, relatórios.
- RLS testada contra Supabase real (projeto `comissio-dev` criado; migration ainda não aplicada); resultado do CI no GitHub ainda não conferido.
- Painel de custos, rate limiting, alertas.

## Problemas conhecidos / riscos
1. **Capacidades do Mercado Livre não verificadas** (as páginas oficiais recusaram leitura). Ver `docs/EXTERNAL_DEPENDENCIES.md`.
2. **Partida a frio:** sem ≥ 14 dias de histórico não há desconto comprovado.
3. **Shim ≠ Supabase real:** diferenças de privilégios padrão/`auth` podem exigir ajuste. Mitigação: guardas estruturais no teste (RLS em toda tabela; `anon` sem privilégio) e validação no projeto real logo na Fase 1.
4. Migrations futuras precisam repetir `revoke`/`grant` explícitos em tabelas novas (o teste estrutural acusa se faltar RLS ou se `anon` ganhar acesso).
5. Dependências npm não auditadas; sem lockfile revisado.
6. `price_history` crescerá rápido: definir retenção/agregação antes de produção.

## Próxima tarefa
1. Você: criar o repositório no GitHub (e me dar acesso para publicar) e criar um **projeto Supabase novo** (independente do OrbiRumo).
2. Spike do Mercado Livre com a conta de afiliado (o que a API/painel permitem).
3. Scaffold do app TanStack Start + login + aplicar a migration no Supabase real e repetir os testes de RLS lá.
