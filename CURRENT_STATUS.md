# Comissio — Status atual

**Data:** 2026-12-19 · **Etapa:** Fase 1 em andamento — app web (casca, login, categorias, canais) pronto; falta ligar o garimpo.

Legenda: **Implementado** = código existe · **Testado** = testes automatizados passam · **Validado** = conferido em condições reais · **Pendente**.

## Funcionalidades

| Item | Implementado | Testado | Validado | Evidência / observação |
|---|:-:|:-:|:-:|---|
| Motor de pontuação 0–100 (`src/lib/scoring`) | ✅ | ✅ | ❌ | 25 testes. Só dados sintéticos. |
| Migration 1 (24 tabelas, RLS, FKs compostas, fila de jobs) | ✅ | ✅ | ✅ | Aplicada no Supabase real; verificação do usuário retornou 8/8 `true`. |
| Migration 2 (canal público + mídia aprovada, status `rejected`, `clicks` diário) | ✅ | ✅ | ❌ | 46 verificações SQL passam. **Não confirmada no Supabase real**: usar *Configurações → Verificar migrations* no app. |
| App web: TanStack Start + React 19 + Tailwind, build para Cloudflare Workers | ✅ | ⚠️ | ❌ | `vite build` e `tsc` passam; servidor sobe e entrega todas as páginas (HTTP 200). **Interface nunca foi aberta em navegador por mim.** |
| Login (Supabase Auth, e-mail e senha) e proteção das rotas | ✅ | ❌ | ❌ | Código pronto; sem teste automatizado de login. Nunca exercitado contra o Supabase real. |
| Menu lateral com os 13 itens, responsivo (celular com botão Menu) | ✅ | ❌ | ❌ | Seções sem módulo mostram "Em desenvolvimento" com a fase prevista; sem botões de enfeite. |
| Visão geral com dados reais do banco | ✅ | ❌ | ❌ | Contagens e somas reais; zeros enquanto não houver dados. |
| Garimpo: categorias (adicionar, remover, prioridade, ativar; 12 iniciais) | ✅ | ⚠️ só funções puras | ❌ | Slug e lista inicial testados; telas não. |
| Canais: cadastro com "público" e "mídia aprovada", ativar/pausar | ✅ | ⚠️ só regra de elegibilidade | ❌ | A regra espelha o trigger do banco, que é testado em SQL. |
| Central de aprovação (aprovar, rejeitar, descartar) | ✅ | ❌ | ❌ | Vazia por não haver ofertas ainda. |
| Configurações: verificação das migrations no banco real | ✅ | ❌ | ❌ | Serve para validar o item de cima. |
| Garimpo automático (conector do Mercado Livre) | ❌ | ❌ | ❌ | Bloqueado: ver "Spike". |
| CI (GitHub Actions: typecheck, testes, build, testes SQL) | ✅ | ❌ | ❌ | Resultado na aba Actions **ainda não conferido**. |

## Spike da API do Mercado Livre
- Executado pelo usuário em 2026-12-19, **sem credenciais**: busca, item, categorias e tendências retornaram **HTTP 403 "UNAUTHORIZED"**. Conclusão: a API não aceita chamadas sem token de aplicação.
- O app **Comissio Eduardo** (Client ID 4914801413761317) foi criado e está **Em revisão**; a Secret Key só deve aparecer depois da aprovação.
- **Pendente:** repetir o spike com credenciais após a aprovação.

## Testes realizados
- `npm test` → **38/38** (25 do motor + 13 de funções do app).
- `npx tsc --noEmit` → sem erros · `npx vite build` → ok.
- `npm run test:db` → 46/46 (última execução, antes do app; o SQL não mudou depois).
- Smoke test do servidor: `/login`, `/`, `/garimpo`, `/canais`, `/logo.png` respondem 200.

## Ainda NÃO existe
- Conectores (Mercado Livre, Telegram, CSV/manual), worker `tick`, agendamento, coleta de preços.
- Motor de IA, publicação, lançamento de vendas/comissões/cliques, relatórios, painel de custos, rate limiting, alertas.
- Cadastro manual de produtos (precisa de função de servidor com chave de serviço, porque `price_history` é só do backend).

## Mudanças de rumo (2026-12-19, regras do programa informadas pelo usuário)
- Redirecionador de cliques descartado; link de afiliado manual, só após aprovação; scraping proibido; só canais públicos e aprovados; aviso de publicidade obrigatório. Detalhes em `docs/EXTERNAL_DEPENDENCIES.md`.

## Problemas conhecidos / riscos
1. **Fonte de preços indefinida** até o app ser aprovado e o spike com credenciais rodar. É o maior risco do projeto.
2. Regras do programa vêm de fontes secundárias; conferir nos Termos oficiais.
3. **Partida a frio:** sem ≥ 14 dias de histórico não há desconto comprovado.
4. **Senha do banco do Supabase foi exposta no chat** (não está em nenhum arquivo do repositório). Recomendado redefini-la.
5. A página de Visão geral soma cliques e comissões no navegador (limite de 50.000 linhas); mover para o banco quando houver volume.
6. O app exige o usuário criado manualmente no Supabase e o cadastro público desligado.
7. Dependências npm: 0 vulnerabilidades no `npm install` de 2026-12-19; sem auditoria contínua.

## Próxima tarefa
1. Usuário: criar o `.env`, aplicar a migration 2 se ainda não aplicou, criar o usuário no Supabase e testar o login (`npm run dev`).
2. Usuário: aguardar aprovação do app no Mercado Livre e repetir o spike com credenciais.
3. Claude: conforme o resultado do spike, construir o conector de catálogo e o job de coleta de preços (`tick`) — ou o modo curadoria manual.
