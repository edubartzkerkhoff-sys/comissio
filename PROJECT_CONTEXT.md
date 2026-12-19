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
7. **Sem scraping, sem contornar login/CAPTCHA/bloqueios** (e, segundo os termos do programa informados, scraping automatizado do site é proibido). Fontes: API oficial, feeds autorizados, CSV, entrada manual.
8. **Sem spam:** nada de disparo indiscriminado, mensagens não solicitadas ou burla de limites de plataforma. Canais sem API oficial usam fluxo **assistido**.
9. **A IA não inventa** preço, desconto, característica, avaliação, estoque ou garantia. Todo número no texto é validado contra os dados da oferta.
10. **Segredos só no backend**, criptografados; o cliente nem consegue ler as colunas de credenciais.
11. **Isolamento por usuário no banco** (RLS + FKs compostas), mesmo sendo hoje um sistema de usuário único.
12. **Só se divulga em canais cadastrados e aprovados no programa, e públicos.** O banco bloqueia agendar/publicar em canal sem `media_approved_at` ou não público.
13. **Links de afiliado são intocáveis:** sem encurtar, redirecionar ou modificar. Sem redirecionador de cliques.
14. **Toda divulgação identifica que é publicidade/link de afiliado.**

## Decisões importantes
- **Pontuação 0–100 com pesos e faixas configuráveis** (`src/lib/scoring`). Sem histórico suficiente, o componente de desconto vale 0 e a oferta recebe a flag `discount_unverified`.
- **FKs compostas `(user_id, id)`** em todas as relações: impede no nível do banco que uma linha aponte para dados de outro usuário, mesmo com bug na aplicação.
- **Credenciais por privilégio de coluna** (`affiliate_accounts`, `channels`): `authenticated` não lê nem grava `encrypted_credentials`.
- **Fila no Postgres** em vez de serviço externo: custo zero e consistência transacional; migrar para fila dedicada só se houver necessidade comprovada.
- **WhatsApp, Instagram e Facebook entram como canais assistidos** até que se confirme viabilidade de API oficial para o caso de uso (ver `docs/EXTERNAL_DEPENDENCIES.md`). **Telegram** (Bot API) é o primeiro canal automático.
- **Cliques** vêm do painel do afiliado (entrada manual, agregados por dia em `clicks`). O redirecionador próprio foi **descartado** em 2026-12-19 por risco de violar as regras do programa (redirecionamento/encurtamento).
- **Link só após aprovação:** como não há API de links, o link é gerado manualmente no gerador do ML; por isso só se gera link para ofertas já aprovadas.

## Pontos críticos levantados (crítica ao escopo original)
1. **Partida a frio do histórico:** com o mínimo de 14 dias de observações, quase nada será "desconto comprovado" nas duas primeiras semanas. A coleta de preços precisa começar o quanto antes (Fase 1). O mínimo é configurável, mas reduzi-lo enfraquece a garantia.
2. **Regras do programa informadas pelo usuário, ainda não conferidas no texto oficial dos Termos.** Não há API de afiliados (links e comissões são manuais) e scraping é proibido. Resta confirmar se a **API pública de catálogo** serve para descoberta e preços (`scripts/spike-ml-api.mjs`). Ver `docs/EXTERNAL_DEPENDENCIES.md`.
3. **"24/7 com mínima intervenção" × conformidade:** o desenho prioriza durabilidade e sustentabilidade da conta de afiliado (aprovação humana no início) em vez de volume.
4. **Escopo grande:** o MVP foi cortado (ver `ROADMAP.md`) para chegar a *primeira comissão real* o mais cedo possível.
5. **"24/7 sem intervenção" não é viável como foi imaginado:** a geração de link e o registro de resultados são manuais. O Comissio será um **assistente de curadoria**: automatiza descoberta (se a API permitir), pontuação, textos e fila; o humano aprova, gera o link e confere resultados. Se o spike mostrar que não há fonte permitida de preços, o sistema funciona em modo curadoria manual (você informa os produtos; ele pontua, escreve e organiza).
