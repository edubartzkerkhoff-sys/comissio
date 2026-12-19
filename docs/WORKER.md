# Worker automático (preços, descoberta e avaliação)

**Status: implementado e testado com simulações; NÃO validado contra o Mercado Livre nem contra o Supabase reais.**
Só funciona de verdade depois que o app do Mercado Livre for aprovado e você rodar o teste `scripts/spike-ml-api.mjs`.

## O que ele faz (2 vezes ao dia)
| Horário (Brasília) | O que roda |
|---|---|
| 07:00 | Atualiza o preço dos produtos com código `MLB…` → descobre candidatos (destaques/busca por categoria) → avalia |
| 19:00 | Atualiza preços → avalia |

- **Preços:** consulta a API oficial por lote de 20 anúncios e grava uma observação nova (a regra do banco impede registro repetido em menos de 6 h e data retroativa).
- **Descoberta:** casa as suas categorias com as do Mercado Livre pelo nome e registra os produtos em destaque como candidatos. Se o app não tiver acesso a destaques/busca, a categoria aparece como “indisponível” em Configurações (não há plano B por raspagem).
- **Avaliação:** só avalia produto com histórico suficiente (6 registros em 14+ dias). Reavalia ofertas abertas cujo preço mudou. **Nunca altera oferta já aprovada.** Quem aprova continua sendo você.
- O resultado de cada rodada aparece em **Configurações → Automação**.

## Instalar (uma vez)
Pré-requisitos: conta na Cloudflare (plano gratuito basta), migrations 1 a 5 aplicadas, app do Mercado Livre aprovado.

```bash
npx wrangler login
# segredos: o comando pede o valor no terminal; NUNCA cole em chat nem em arquivo do repositório
npx wrangler secret put SUPABASE_URL                --config worker/wrangler.jsonc
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY   --config worker/wrangler.jsonc
npx wrangler secret put ML_APP_ID                   --config worker/wrangler.jsonc
npx wrangler secret put ML_CLIENT_SECRET            --config worker/wrangler.jsonc
npm run worker:deploy
```
- `SUPABASE_SERVICE_ROLE_KEY` fica em Supabase → Project Settings → API (chave **service_role**, secreta). Ela ignora as regras de segurança: nunca vai no `.env` do app, no navegador, no GitHub ou no chat.
- Teste local sem esperar o horário: `npm run worker:dev` e, em outro terminal, `curl "http://localhost:8787/__scheduled?cron=0+10+*+*+*"`.

## Segurança
- As funções que o worker usa (`service_*`) só executam com a chave de serviço; o navegador é recusado (Configurações → “Migration 5” confere isso).
- Os erros gravados não incluem segredos nem parâmetros de busca.
- Sistema de um único administrador: o registro da rodada é gravado no usuário dono dos produtos.

## Limites conhecidos
- A API de itens do Mercado Livre não informa nota de avaliação: produtos descobertos ficam sem nota (o motor sinaliza e pontua menos).
- Comissão continua “desconhecida” até lançar dados do painel do afiliado.
- O formato exato das respostas de `/highlights` e `/sites/MLB/search` foi implementado conforme a documentação pública e pode precisar de ajuste no primeiro teste real.
