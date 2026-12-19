# Dependências externas, limitações e credenciais

> **Aviso de verificação:** nesta sessão as páginas oficiais do Mercado Livre (afiliados e developers) **não puderam ser lidas** (recusaram a requisição). Tudo abaixo sobre capacidades da plataforma é **premissa a confirmar**, não fato verificado. A Fase 1 começa com um *spike* para confirmar com a conta real. A arquitetura de conectores foi desenhada para funcionar nos dois cenários.

## Mercado Livre — o que precisa ser confirmado
| Pergunta | Se SIM | Se NÃO |
|---|---|---|
| API oficial permite buscar itens/ofertas por categoria? (exige app + token?) | Conector `mercadolivre_api` automático | Entrada por CSV/manual + coleta de preços de URLs informadas por você |
| Há API oficial para gerar link de afiliado? | `affiliate_links.origin = 'official_api'` | Fluxo assistido: você gera no painel de afiliados e importa (`manual_import`) |
| Relatório de comissões é exportável (CSV) ou há API? | Importador CSV/API na Fase 5 | — (sem relatório, não há comissão confirmada) |
| Quais regras de divulgação o programa impõe (canais, encurtadores, identificação)? | Incorporar em `BUSINESS_RULES.md` | — |
| Taxas de comissão por categoria vigentes | Cadastrar em `system_settings` | Comissão fica "desconhecida" (penalidade neutra no score) |

Páginas oficiais a consultar (indicadas pela busca; abrir manualmente):
- Programa de afiliados e criadores: https://mercadolivre.com.br/l/afiliados-home
- Gerar link: https://www.mercadolivre.com.br/l/afiliados-gerar-link
- Boas práticas para compartilhar: https://www.mercadolivre.com.br/l/boas-praticas-links
- Documentação para desenvolvedores (itens e buscas, autenticação): https://developers.mercadolivre.com.br/

## Canais (a confirmar antes da Fase 4; conhecimento geral, não verificado aqui)
- **Telegram (Bot API):** adequado para postar em canal/grupo próprio via bot. Primeiro canal automático.
- **WhatsApp:** a API oficial (Business) é voltada a mensagens para contatos com consentimento/modelos aprovados, não a postagem livre em grupos. Tratar como **assistido**.
- **Instagram/Facebook (Graph API):** exigem conta profissional/página, app e, em geral, revisão de permissões. Pós-MVP; assistido até lá.

## Limitações de projeto
- **Histórico de preços** só existe a partir da primeira coleta do próprio sistema. Até acumular ≥ 5 observações em ≥ 14 dias, ofertas ficam sem desconto comprovado.
- **Cliques** só são medidos via redirecionador próprio; o painel do ML pode ter números diferentes (documentar a diferença na UI).
- **Cloudflare Workers** têm limites de tempo/CPU por execução: jobs devem ser pequenos e paginados.
- **Supabase plano gratuito:** pausa por inatividade e limites de armazenamento/linhas; `price_history` cresce rápido — prever retenção/agregação.

## Contas e credenciais que você precisará fornecer
| Item | Quando | Observação |
|---|---|---|
| Projeto **Supabase novo** (URL, anon key, service_role key) | Fase 1 | Não reutilizar o do OrbiRumo |
| Conta **Cloudflare** (Workers/Cron) | Fase 1 | Plano gratuito deve bastar no início |
| Repositório **GitHub** (criar e conceder acesso/push) | Fase 0/1 | O repositório local já existe; falta publicar |
| Conta de **afiliado do Mercado Livre** + tag | Fase 1 | Necessária para o spike |
| App de desenvolvedor ML (App ID/Secret), se a API for exigida | Fase 1 | Conforme resultado do spike |
| Chave de **LLM** (Anthropic ou OpenAI) com teto de gasto | Fase 3 | Definir `LLM_MONTHLY_BUDGET_USD` |
| **Bot do Telegram** (token via BotFather) + canal/grupo próprio | Fase 4 | |
| Domínio/subdomínio para redirecionador (opcional) | Fase 4 | Para medir cliques |
| Relatórios oficiais de comissão (CSV) | Fase 5 | Baixados do painel do afiliado |

Segredos nunca entram no repositório: ver `.env.example`.
