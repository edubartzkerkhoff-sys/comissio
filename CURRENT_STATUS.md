# Comissio — Status atual

**Data:** 2026-12-19 · **Etapa:** Fase 1 em andamento — app web com login, categorias, canais, **cadastro manual e por CSV de produtos/preços, avaliação de ofertas, links de afiliado e lançamento/importação de vendas e comissões** e Central de aprovação; falta ligar o garimpo automático.

Legenda: **Implementado** = código existe · **Testado** = testes automatizados passam · **Validado** = conferido em condições reais · **Pendente**.

## Funcionalidades

| Item | Implementado | Testado | Validado | Evidência / observação |
|---|:-:|:-:|:-:|---|
| Motor de pontuação 0–100 (`src/lib/scoring`) | ✅ | ✅ | ❌ | 25 testes. Só dados sintéticos. |
| Migration 1 (24 tabelas, RLS, FKs compostas, fila de jobs) | ✅ | ✅ | ✅ | Aplicada no Supabase real; verificação do usuário retornou 8/8 `true`. |
| Migration 2 (canal público + mídia aprovada, status `rejected`, `clicks` diário) | ✅ | ✅ | ✅ | Verificação de Configurações no Supabase real: OK (print do usuário). |
| Migration 3 (funções `register_price_observation` e `submit_offer_evaluation`, SECURITY DEFINER) | ✅ | ✅ | ⚠️ existência confirmada | 17 verificações SQL novas. Aplicada pelo usuário; existência da função confirmada em Configurações (9/9 OK); fluxo completo ainda não exercitado. |
| Produtos: cadastro manual, novo preço (sempre com a data de agora, sem retroativo), avaliar oferta, remover | ✅ | ⚠️ funções puras (parser de preço, ID do ML, montagem do histórico) + SQL | ❌ | Telas nunca abertas por mim; dependem da migration 3 no banco real. |
| Promoções: lista de ofertas com score, desconto comprovado e alertas | ✅ | ❌ | ❌ | |
| Migration 4 (`import_sales` idempotente + trava de observações repetidas < 6 h) | ✅ | ✅ | ❌ | 14 verificações SQL novas (77 no total). Existência da função confirmada em Configurações (9/9 OK, print do usuário); fluxo completo ainda não exercitado. |
| Importar produtos por CSV (colunas flexíveis pt/en, erros por linha) | ✅ | ✅ leitor/validador | ❌ | Tela nunca aberta por mim. |
| Links de afiliados: conta (só apelido), fila de ofertas aprovadas, colar link do gerador oficial (valida https + domínio ML, bloqueia encurtadores externos; guarda o link sem alterar) | ✅ | ✅ validador | ❌ | Não verifico se o link é realmente seu/rastreável: isso só o painel do ML confirma. |
| Publicações (fluxo assistido): texto determinístico só com fatos verificados (título, preço atual, desconto comprovado, link, aviso de publicidade), validador que recusa valor/porcentagem inventados, só canais públicos e aprovados, registro da publicação feita à mão | ✅ | ✅ gerador e validador (6) | ❌ | Sem IA e sem envio automático. Tela nunca aberta por mim. |
| Relatórios (período 7/30/90 dias/tudo; por mês e por produto; taxa pedidos/cliques; status de comissão separados) + registro de cliques do painel por link e dia | ✅ | ✅ cálculo (4) | ❌ | Telas nunca abertas por mim. Por canal não é possível enquanto o relatório do painel não identificar a origem. |
| Comissões: lançar venda, importar relatório CSV com conferência de colunas, status separados (em revisão / aprovada / paga / recusada) | ✅ | ✅ parser, status, datas | ❌ | **O formato real do CSV do painel do ML é desconhecido**; por isso a tela deixa você mapear as colunas e só aceita status que reconhece. Teste com um relatório real. |
| App web: TanStack Start + React 19 + Tailwind, build para Cloudflare Workers | ✅ | ⚠️ | ❌ | `vite build` e `tsc` passam; servidor sobe e entrega todas as páginas (HTTP 200). **Interface nunca foi aberta em navegador por mim.** |
| Login (Supabase Auth, e-mail e senha) e proteção das rotas | ✅ | ❌ | ✅ | Usuário entrou no app real em 2026-12-19; tela Configurações mostrou migrations 1 e 2 como OK (print do usuário). Sem teste automatizado de login. |
| Menu lateral agrupado (Encontrar/Divulgar/Resultados/Sistema) com ícones, responsivo (celular com botão Menu) | ✅ | ❌ | ⚠️ renderização conferida por mim em captura de tela (Chromium, dados simulados, desktop e celular) | Seções sem módulo mostram "Em desenvolvimento" com a fase prevista. Fonte Manrope não pôde ser carregada no meu ambiente; vista com fonte substituta. |
| Visão geral como painel do dia: tarefas (registrar preço, decidir ofertas, colar link, publicar), medidor de prova de desconto por produto, funil e comissões separadas | ✅ | ✅ lógica das tarefas e da evidência (8) | ⚠️ layout conferido em captura com dados simulados; dados reais ainda não vistos | Medidor também aparece em Produtos. |
| Garimpo: categorias (adicionar, remover, prioridade, ativar; 12 iniciais) | ✅ | ⚠️ só funções puras | ❌ | Slug e lista inicial testados; telas não. |
| Canais: cadastro com "público" e "mídia aprovada", ativar/pausar | ✅ | ⚠️ só regra de elegibilidade | ❌ | A regra espelha o trigger do banco, que é testado em SQL. |
| Central de aprovação: seleção e decisão em lote (só altera ofertas ainda pendentes), ordenação, filtro "desconto comprovado", bloqueio de oferta cujo preço mudou desde a avaliação, aviso ao aprovar sem desconto comprovado, detalhes da nota por componente e gráfico dos preços observados | ✅ | ✅ lógica (5) | ⚠️ layout conferido em captura com dados simulados; fluxo com dados reais não exercitado | Descartar em lote pede confirmação. |
| Configurações: verificação das migrations no banco real | ✅ | ❌ | ❌ | Serve para validar o item de cima. |
| Garimpo automático (conector do Mercado Livre) | ❌ | ❌ | ❌ | Bloqueado: ver "Spike". |
| Migration 5 (funções do worker `service_*`, núcleo compartilhado de observação/avaliação, só service_role) | ✅ | ✅ 14 verificações SQL novas (inclui: navegador e anon recusados, isolamento entre usuários, refatoração não quebrou as funções do usuário) | ❌ | **Ainda não aplicada no Supabase real.** Depois de aplicar, Configurações → Verificar migrations mostra a linha 5. |
| Conector do Mercado Livre (token, itens em lote, busca, destaques, categorias; retentativas, Retry-After, 401 renova token, mensagens sem segredo) | ✅ | ✅ com respostas simuladas (conversão de preço, parsers, cliente) | ❌ | **Nunca falou com o Mercado Livre real**: formato das respostas segue a documentação pública; ajustar no primeiro teste com credenciais. |
| Worker automático (cron 07:00 e 19:00 de Brasília): atualizar preços, descobrir candidatos por categoria, avaliar produtos com histórico suficiente; nunca altera oferta aprovada | ✅ | ✅ lógica com banco e API simulados; empacotamento (wrangler --dry-run) ok | ❌ | **Não implantado.** Depende do app do ML aprovado, da conta Cloudflare e dos segredos. Adaptador Supabase (`worker/src/supabase-db.ts`) não testado contra banco real. Guia: `docs/WORKER.md`. |
| Captura rápida por favorito do navegador (`/captura`): com o anúncio aberto, um clique envia ao Comissio título, preço, preço “de” riscado, nota, avaliações, vendidos, disponibilidade e imagem (lê os dados estruturados da página e, se faltar, o texto); a tela confere, registra e já avalia a oferta (com botão de curadoria manual se a nota for < 60) | ✅ | ✅ leitura de parâmetros e sintaxe; ✅ leitura simulada em páginas de teste que EU montei (não são páginas reais do ML) | ❌ | Não testado em páginas reais do ML: os seletores (JSON-LD, classes `ui-pdp-*`) podem precisar de ajuste; o que não for lido vira aviso e campo manual. A política de segurança da página pode bloquear favoritos. |
| Cadastro em lote em Produtos (“Colar vários produtos”): linhas com link do anúncio + preço (+ título opcional); nada é buscado na internet, o preço vem do que o usuário cola; links sem código MLB (afiliado/encurtados) são recusados | ✅ | ✅ leitura das linhas | ❌ | Não testado com links reais do ML; título tirado do link pode vir sem acentos (a tela avisa para conferir). |
| Curadoria manual (“Enviar à aprovação mesmo assim”): decisão explícita do usuário leva à aprovação uma oferta abaixo da nota 60 (produto disponível); nota real, avisos e marca “Curadoria manual” ficam gravados; o texto só cita desconto se o histórico provar | ✅ | ✅ regra no banco (96 checks) + rótulo + texto sem desconto | ❌ | Se o worker reavaliar o produto depois, a oferta pode voltar para “pontuada” (comportamento atual da função). |
| Preços de hoje em Produtos: fila dos produtos sem registro há mais de 20 h, com “Registrar” e “Continua igual” | ✅ | ❌ sem teste automatizado de tela (conferido por captura com dados simulados) | ❌ | — |
| Texto do post cita o “de/por” do anúncio, atribuído (“informado pelo anúncio”), com % calculado em código; “desconto comprovado” continua só com histórico; o validador recusa valores/porcentagens fora dos dados | ✅ | ✅ 5 testes | ❌ | O preço “de” é do vendedor e pode ser inflado: a decisão de citá-lo é do usuário (pode editar o texto antes de publicar). |
| Suporte a duas lojas (Mercado Livre e Shopee): reconhece o produto pelo link (MLB… ou -i.LOJA.ITEM), valida o link de afiliado por loja (domínios da Shopee: shopee.com.br, s.shopee.com.br, shope.ee, shp.ee), conta de afiliado separada por loja, selo da loja em Produtos/Aprovação/Links, lote aceita links das duas lojas. Migration 6 libera a conta da Shopee | ✅ | ✅ 12 testes de app + 3 checks de banco (migration 6 em PostgreSQL local) | ❌ | **Nada foi testado com a Shopee real.** Não sei o formato exato do link de afiliado gerado pela Shopee nem a estrutura da página do produto (o favorito só tenta dados estruturados/meta tags; o que faltar vira campo manual). Não há API da Shopee confirmada para o Brasil; o fluxo é manual, como no ML. Importação de relatório de comissões da Shopee: não existe (formato desconhecido). **A migration 6 precisa ser aplicada no Supabase.** |
| Publicação no Telegram (função `telegram-publish` + botão “Publicar no Telegram agora”): confere canal público/aprovado/ativo, oferta aprovada, link e aviso no texto, 4096 caracteres, limites 10/dia e 30 min, sem duplicar; token só como segredo da função | ✅ | ✅ 15 testes de unidade com banco/Telegram simulados | ❌ | **Não implantada nem chamada contra o Telegram real.** O número de posts por dia/intervalo usa o padrão (10/30 min) se não houver `channel_settings`. Publica na hora; o agendamento por horários é a fila (docs/FILA.md). Ver docs/TELEGRAM.md. |
| Fila de publicação com horários fixos (5/dia): migration 7, função `telegram-scheduler` (Cron de 5 em 5 min), tela “Fila de publicação”, botão “Colocar na fila”; confere canal/oferta/link/aviso/preço antes de cada post, 1 post por horário (trava no banco), tolerância de 90 min, 3 tentativas de envio, cancela item com preço mudado e tenta o próximo | ✅ | ✅ 17 testes de unidade (horários/fuso, agendador, preço velho, falhas) + 21 checks de banco em PostgreSQL local (fila, horário já atendido, permissões, RLS) + tela conferida com dados simulados | 🟡 **Parcial:** em 2026-12-22 o usuário implantou a função, criou o Cron e ligou a fila; o primeiro post automático (monitor LG, link meli.la, “de/por” atribuído, aviso de publicidade) apareceu no canal às 09:30 (prints do Telegram do usuário). | **Ainda não validado:** vários dias seguidos, os outros horários, falha do Telegram, item cancelado por preço mudado e limites diários em produção. O preço conferido é o que o Comissio conhece (não consulta o ML na hora de postar): filas longas podem postar preço já alterado no site. Um post manual conta como horário atendido. Passo a passo em docs/FILA.md. A migration 7 foi aplicada pelo usuário. |
| Automação em Configurações (última rodada, falhas em texto simples) e verificação da migration 5 | ✅ | ✅ texto do resumo | ❌ | |
| CI (GitHub Actions: typecheck, testes, build, testes SQL) | ✅ | ✅ | ✅ | Conferido via `gh run list` em 2026-12-19: as últimas 5 execuções em `main` terminaram com sucesso. |

## Spike da API do Mercado Livre
- Executado pelo usuário em 2026-12-19, **sem credenciais**: busca, item, categorias e tendências retornaram **HTTP 403 "UNAUTHORIZED"**. Conclusão: a API não aceita chamadas sem token de aplicação.
- O app **Comissio Eduardo** (Client ID 4914801413761317) foi criado e está **Em revisão**; a Secret Key só deve aparecer depois da aprovação.
- Em 2026-12-22 o app foi **aprovado** (aba Produção, “Aplicativo não certificado”). Spike repetido pelo usuário **com credenciais**: token `client_credentials` **OK (HTTP 200)**; busca, item (`/items/MLB…`), categorias e tendências retornaram **HTTP 403 `PA_UNAUTHORIZED_RESULT_FROM_POLICIES`** (bloqueio de política: falta de permissão funcional). A tela de permissões do app só oferece recursos de vendedor (publicação, faturamento, vendas, mensagens…); nenhuma é claramente de leitura de catálogo. **Conclusão: a API não é utilizável hoje; o worker não deve ser instalado.** Próximo passo: chamado no DevCenter perguntando quais recursos de leitura existem para app de afiliado não certificado (alterar a configuração do app o reenvia para revisão).

## Testes realizados
- `npm test` → **185/185** (25 motor + 13 app + 26 avaliação/preço/ID + 16 CSV/importações/link + 6 texto/validador + 4 relatórios + 8 tarefas do dia + 5 aprovação + 19 conector/automação + 6 captura/status + 10 cadastro em lote/curadoria + 5 captura ampliada/preço “de” + 10 título/lojas + 15 Telegram + 17 fila/agendador).
- `npx tsc --noEmit` → sem erros · `npx vite build` → ok.
- `npm run test:db` → **120/120** (migrations 1–7, RLS, fila de jobs, funções das migrations 3 e 4, curadoria manual, Shopee, fila de publicação) em PostgreSQL 16 local com shim.
- Smoke test do servidor: `/login`, `/`, `/garimpo`, `/canais`, `/logo.png` respondem 200.

## Ainda NÃO existe
- Conectores (Mercado Livre, Telegram, CSV/manual), worker `tick`, coleta de preços.
- Motor de IA, publicação, lançamento de vendas/comissões/cliques, relatórios, painel de custos, rate limiting, alertas.

## Mudanças de rumo (2026-12-19, regras do programa informadas pelo usuário)
- Redirecionador de cliques descartado; link de afiliado manual, só após aprovação; scraping proibido; só canais públicos e aprovados; aviso de publicidade obrigatório. Detalhes em `docs/EXTERNAL_DEPENDENCIES.md`.

## Limites conhecidos do cadastro manual
- Pontuação calculada no app e gravada pela função do banco (a função valida dono, faixa 0–100 e produto, mas não recalcula o score). Aceitável para um sistema de um único usuário; no worker (Fase 2) o cálculo passa para o servidor.
- Comissão sempre “desconhecida” até existir lançamento do painel do afiliado; por isso toda avaliação traz o alerta e perde parte da pontuação de comissão.
- O histórico só cresce com observações reais registradas (sem data retroativa): comprovar desconto leva ≥ 14 dias.

## Problemas conhecidos / riscos
1. **Fonte de preços indefinida** até o app ser aprovado e o spike com credenciais rodar. É o maior risco do projeto.
2. Regras do programa vêm de fontes secundárias; conferir nos Termos oficiais.
3. **Partida a frio:** sem ≥ 14 dias de histórico não há desconto comprovado.
4. **Senha do banco do Supabase foi exposta no chat** (não está em nenhum arquivo do repositório). Recomendado redefini-la.
5. A página de Visão geral soma cliques e comissões no navegador (limite de 50.000 linhas); mover para o banco quando houver volume.
6. O app exige o usuário criado manualmente no Supabase e o cadastro público desligado.
7. Dependências npm: 0 vulnerabilidades no `npm install` de 2026-12-19; sem auditoria contínua.

## Próxima tarefa
1. Usuário: aplicar `supabase/migrations/20261219000005_service_automation_functions.sql` no SQL Editor; conferir em Configurações → Verificar migrations (10 linhas OK).
2. Usuário: aguardar aprovação do app no Mercado Livre e repetir o spike com credenciais.
3. Claude: conforme o resultado do spike, construir o conector de catálogo e o job de coleta de preços (`tick`) — ou o modo curadoria manual.
