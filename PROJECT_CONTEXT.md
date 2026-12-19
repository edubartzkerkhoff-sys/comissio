# Comissio — Contexto do Projeto

## Objetivo
Operação automatizada de marketing de afiliados, inicialmente no **Mercado Livre Brasil**: encontrar ofertas, verificar se o desconto é real, gerar links e textos, distribuir por canais legítimos e medir comissões **reais**. Meta comercial: renda extra com custo operacional mínimo.

## Visão do produto
Garimpo → Pontuação → Link de afiliado → Texto (IA) → Aprovação → Publicação → Cliques/Vendas/Comissões → Aprendizado.
Começa **semiautomático** (toda oferta passa pela Central de Aprovação). Publicação automática é opt-in, por categoria e pontuação, em fase posterior.

## Independência
Comissio é totalmente separado do OrbiRumo: projeto Supabase novo, chaves novas, repositório próprio. Nada é compartilhado.

## Tecnologias (decisão atual)
| Camada | Escolha | Observação |
|---|---|---|
| Frontend/app | React 19 + TanStack Start + TypeScript | Fase 1 (ainda não criado) |
| Banco/Auth | Supabase (PostgreSQL 15+) com RLS | Migration inicial pronta |
| Execução | Cloudflare Workers + Cron Triggers | Cron chama o worker, que consome a fila no Postgres |
| Fila de jobs | Tabela `automation_jobs` + `claim_automation_job()` (`FOR UPDATE SKIP LOCKED`) | Sem serviço extra; recupera jobs após queda |
| IA | Camada de provedores intercambiáveis | Fase 3 |
| Testes | Vitest (TS) + SQL contra PostgreSQL real | `npm test`, `npm run test:db` |

## Regras fundamentais (não negociáveis)
1. **Dinheiro em centavos** (inteiros). Nunca float.
2. **Cálculos financeiros e verificação de preço são código determinístico.** IA só redige/auxilia.
3. **Desconto só é "real" se o histórico de preços coletado pelo sistema sustentar.** O preço "de" da página é apenas informativo.
4. **Comissão estimada ≠ comissão confirmada.** Estimativa vive em `offers`; receita real só em `commissions`, originada de relatório/API oficial.
5. **Clique ≠ venda; venda estimada ≠ comissão recebida.**
6. **Nunca fabricar links de afiliado** nem alterar parâmetros de rastreamento. Links vêm de mecanismo oficial ou de importação manual.
7. **Sem scraping frágil, sem contornar login/CAPTCHA/bloqueios.** Fontes: API oficial, feeds autorizados, CSV, entrada manual.
8. **Sem spam:** nada de disparo indiscriminado, mensagens não solicitadas ou burla de limites de plataforma. Canais sem API oficial usam fluxo **assistido**.
9. **A IA não inventa** preço, desconto, característica, avaliação, estoque ou garantia. Todo número no texto é validado contra os dados da oferta.
10. **Segredos só no backend**, criptografados; o cliente nem consegue ler as colunas de credenciais.
11. **Isolamento por usuário no banco** (RLS + FKs compostas), mesmo sendo hoje um sistema de usuário único.

## Decisões importantes
- **Pontuação 0–100 com pesos e faixas configuráveis** (`src/lib/scoring`). Sem histórico suficiente, o componente de desconto vale 0 e a oferta recebe a flag `discount_unverified`.
- **FKs compostas `(user_id, id)`** em todas as relações: impede no nível do banco que uma linha aponte para dados de outro usuário, mesmo com bug na aplicação.
- **Credenciais por privilégio de coluna** (`affiliate_accounts`, `channels`): `authenticated` não lê nem grava `encrypted_credentials`.
- **Fila no Postgres** em vez de serviço externo: custo zero e consistência transacional; migrar para fila dedicada só se houver necessidade comprovada.
- **WhatsApp, Instagram e Facebook entram como canais assistidos** até que se confirme viabilidade de API oficial para o caso de uso (ver `docs/EXTERNAL_DEPENDENCIES.md`). **Telegram** (Bot API) é o primeiro canal automático.
- **Cliques** só são mensuráveis se o tráfego passar por um redirecionador nosso (Worker em `/r/:id`) que encaminha ao link de afiliado **sem alterá-lo**. Previsto na Fase 4.

## Pontos críticos levantados (crítica ao escopo original)
1. **Partida a frio do histórico:** com o mínimo de 14 dias de observações, quase nada será "desconto comprovado" nas duas primeiras semanas. A coleta de preços precisa começar o quanto antes (Fase 1). O mínimo é configurável, mas reduzi-lo enfraquece a garantia.
2. **Premissas sobre o Mercado Livre não verificadas** (API de busca, geração de link, relatórios). Ver `docs/EXTERNAL_DEPENDENCIES.md`. A Fase 1 começa com um *spike* para confirmar com a conta real.
3. **"24/7 com mínima intervenção" × conformidade:** o desenho prioriza durabilidade e sustentabilidade da conta de afiliado (aprovação humana no início) em vez de volume.
4. **Escopo grande:** o MVP foi cortado (ver `ROADMAP.md`) para chegar a *primeira comissão real* o mais cedo possível.
