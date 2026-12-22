# Fila de publicação (horários fixos)

Você coloca as ofertas na **fila** e o Comissio posta **uma por vez**, nos horários do canal (padrão: 09:00, 12:30, 15:00, 18:30 e 21:00, horário de Brasília).
Quem posta é a função `telegram-scheduler`, chamada pelo Cron do Supabase de 5 em 5 minutos.

## Como funciona
1. Em **Publicações**, escolha a oferta e o canal e clique em **Colocar na fila**. O texto fica salvo junto com o preço do momento.
2. Em **Fila de publicação**, ligue a fila do canal (nasce **desligada**) e ajuste os horários.
3. A cada 5 minutos a função vê se há um horário vencido (até **90 minutos** de tolerância) ainda não atendido. Se houver, pega o **item mais antigo** da fila e posta.

## O que é conferido antes de cada post
- Canal do Telegram, modo automático, **ativo**, **público**, **mídia aprovada**, link `https://t.me/NomeDoCanal`.
- Limite diário e intervalo mínimo do canal (padrão 10 posts/24 h e 30 min).
- Oferta ainda **aprovada**; link de afiliado **ativo** e igual ao do texto; aviso de **publicidade** no texto; até 4096 caracteres.
- **Preço:** o preço que o Comissio conhece hoje (`products.current_price_cents`) tem que ser **igual** ao de quando a oferta entrou na fila, e a última observação não pode estar “indisponível”. Se mudou, o item é **cancelado com o motivo** e o próximo da fila é tentado. Você vê em “Não saíram”.
- Nunca dois posts no mesmo horário: o banco recusa um segundo item para um horário já atendido (inclusive por post manual).
- Se o Telegram recusar o envio, o item volta à fila e é tentado de novo no próximo ciclo (até 3 tentativas; depois vira “Falhou”). Um erro **não** gasta o resto da fila.

### Limite importante
O Comissio **não consulta o Mercado Livre na hora de postar**. Ele só conhece os preços que você registrou (favorito de captura, “Preços de hoje”) ou que o worker coletar no futuro. Uma fila de vários dias pode postar um preço que já mudou no site sem que o Comissio saiba. Por isso: **registre os preços de hoje antes** (Produtos → “Preços de hoje”) e prefira filas curtas (1 a 2 dias).

## Instalação (uma vez)
Pré-requisitos já feitos: função `telegram-publish` implantada, segredo `TELEGRAM_BOT_TOKEN`, canal cadastrado e ativo em **Canais**.

1. **Migration 7:** Supabase (projeto do Comissio) → SQL Editor → New query → cole o conteúdo de `supabase/migrations/20261222000007_publication_schedule.sql` → Run.
2. **Implantar a função** (terminal, na pasta do projeto, depois de `git pull`):
   ```bash
   supabase functions deploy telegram-scheduler --no-verify-jwt --use-api
   ```
   `--no-verify-jwt` é necessário porque quem chama é o relógio, não uma pessoa logada. A proteção é o segredo do passo 3.
3. **Segredo do agendador.** Gere uma senha longa no terminal (ela só aparece na tela; **não cole no chat**):
   ```bash
   openssl rand -hex 24
   ```
   No Supabase → Edge Functions → Secrets → *Add new secret*: nome `SCHEDULER_SECRET`, valor = o texto gerado. Guarde-o também no seu gerenciador de senhas: você vai usá-lo no passo 4.
4. **Cron de 5 em 5 minutos.** Supabase → Integrations → **Cron** (ou Database → Cron Jobs) → criar job:
   - nome: `telegram-scheduler`; agenda: `*/5 * * * *`
   - tipo: **Supabase Edge Function**; função: `telegram-scheduler`; método: `POST`
   - cabeçalho HTTP: `x-scheduler-secret` com o valor do passo 3.
   Os nomes dos botões podem variar um pouco na tela do Supabase.
5. No app: **Fila de publicação** → confira os horários → **Ligar a fila**.

`SUPABASE_SERVICE_ROLE_KEY` já existe no ambiente das funções do Supabase e fica só lá dentro (nunca no navegador nem no `.env`).

## Testar sem esperar o horário
Chame a função uma vez (use a variável; não digite o segredo na linha):
```bash
read -rs S; curl -s -X POST -H "x-scheduler-secret: $S" https://SEU_PROJECT_REF.supabase.co/functions/v1/telegram-scheduler; unset S
```
A resposta lista cada canal com o resultado: `posted`, `not_due` (fora de horário), `nothing_to_post` (fila vazia ou horário já atendido), `limit`, `interval`, `blocked` (com o motivo) ou `send_failed`. Se for um horário vencido e houver item na fila, **ele será postado de verdade**.

## Solução de problemas
| Resposta / sintoma | O que fazer |
|---|---|
| `401 Não autorizado` | O cabeçalho `x-scheduler-secret` do Cron não é igual ao segredo `SCHEDULER_SECRET`. |
| `500 … SCHEDULER_SECRET não está configurado` | Crie o segredo (mínimo 16 caracteres). |
| `blocked: o canal está pausado` / sem link público | Corrija em **Canais**. |
| Item “Cancelada: o preço mudou…” | Revise o texto em Publicações e coloque na fila de novo. |
| Nada posta e a resposta é `not_due` | Conferir se o horário caiu nos últimos 90 min e o fuso (padrão America/Sao_Paulo). |

## O que NÃO está validado
Tudo isto está testado só com banco local e Telegram simulado. **Falta validar na prática:** o Cron do Supabase chamando a função, o envio real pelo agendador e a data/hora dos horários em produção.
