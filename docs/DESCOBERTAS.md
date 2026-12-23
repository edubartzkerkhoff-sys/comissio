# Descobertas (garimpo automático via Pelando)

## O que é
Lê, algumas vezes por dia, uma página **pública** de ofertas da Pelando (sem login) e guarda como
**candidato para revisão** cada oferta cujo link de saída aponte direto para um produto do Mercado Livre.
Isso **nunca publica nada sozinho** e **nunca pula** o motor de pontuação/histórico de preço: o candidato só
diz "pode valer a pena olhar". Para virar uma oferta de verdade, o caminho continua o mesmo de sempre: abrir
o link do Mercado Livre → capturar pelo favorito → avaliação automática → aprovar na Central de aprovação.

## Por que a Pelando (e não outras fontes)
- **API do Mercado Livre**: hoje devolve `403 PA_UNAUTHORIZED_RESULT_FROM_POLICIES` em todo endpoint de
  leitura, mesmo com o app aprovado — inutilizável por enquanto (ver `CURRENT_STATUS.md`).
- **Promobit**: os Termos de Uso proíbem explicitamente crawlers/bots/extração automatizada sem
  consentimento do dono do conteúdo (cláusula 2.3). Descartado por completo.
- **Pelando**: Termos de Uso e Código de Conduta não têm essa proibição, e o `robots.txt` deles libera
  `User-agent: *` para páginas públicas (só bloqueia páginas de conta do próprio usuário: `/postar`,
  `/meus-alertas`, `/configuracoes` etc., e bots de SEO nomeados). É a única fonte considerada legítima hoje.

## Como funciona por dentro
1. Para cada usuário com a descoberta **ligada**, lê 1 vez a página de categoria configurada
   (ex.: `https://www.pelando.com.br/c/tech-lover`) e extrai os links de cada oferta (`/d/<slug>-<id>`).
2. Ignora as que já foram vistas antes (não gasta requisição à toa).
3. Para até **10 ofertas novas por rodada** (o resto fica para a próxima vez — a função roda poucas vezes ao
   dia), abre a página de detalhe da oferta, com uma pausa de ~1,5 s entre cada uma.
4. Em cada página de detalhe, procura o link de saída para a loja. O botão "Ir para loja" da Pelando não é um
   link direto — é um redirecionador próprio deles (`https://dpl.pelando.com.br/r/<token>`), cujo token é um
   JWT (JSON assinado em base64). O destino real (com o código MLB, quando a loja é o Mercado Livre) vem
   dentro do payload desse token — só é preciso **ler** o payload (ele é só base64, não precisa de senha),
   nunca "quebrar" nada. Isso é o mesmo dado que qualquer navegador já recebe ao abrir a página.
5. Só grava como candidato as ofertas cujo destino decodificado seja mesmo um produto do Mercado Livre com
   código MLB. As outras (Shopee, Amazon, AliExpress etc. — a maioria) são descartadas sem guardar nada.
6. A tela **Descobertas** mostra os candidatos: título, preço informado pela Pelando (não conferido — é só
   indicativo), link para abrir no Mercado Livre, e "Dispensar".

## Identificação educada
A função se identifica no cabeçalho `User-Agent` como `ComissioBot/1.0` com um contato (o canal do
Telegram), para qualquer administrador do site conseguir identificar e, se quiser, pedir para parar.

## Instalar
1. No SQL Editor do Supabase, aplique as migrations `20261223000008_discovery_leads.sql` e
   `20261223000009_discovery_settings.sql` (nessa ordem).
2. Crie o segredo da função (uma senha longa, só para você):
   ```bash
   openssl rand -hex 24
   ```
   Guarde em **Supabase → Edge Functions → Secrets** como `DISCOVERY_SECRET` (nunca cole no chat).
3. Implante a função:
   ```bash
   supabase functions deploy pelando-discovery --no-verify-jwt --use-api
   ```
4. Crie um Cron Job no Supabase (Database → Cron Jobs) chamando a função 2 ou 3 vezes ao dia, por exemplo:
   ```sql
   select cron.schedule(
     'pelando-discovery',
     '0 11,16,21 * * *', -- horários em UTC; ajuste para cobrir ~08h, ~13h, ~18h de Brasília
     $$
     select net.http_post(
       url := 'https://SEU-PROJETO.supabase.co/functions/v1/pelando-discovery',
       headers := jsonb_build_object('content-type', 'application/json', 'x-discovery-secret', 'A_SENHA_DO_PASSO_2'),
       body := '{}'::jsonb
     );
     $$
   );
   ```
5. Na tela **Descobertas**, clique em "Ligar" (confirma o que a função vai fazer) e confira/ajuste a URL da
   categoria se quiser acompanhar outra página do Pelando.

## Teste manual (sem esperar o Cron)
```bash
curl -X POST https://SEU-PROJETO.supabase.co/functions/v1/pelando-discovery \
  -H "x-discovery-secret: A_SENHA_DO_PASSO_2"
```
A resposta traz, por usuário: quantas ofertas achou na listagem, quantas já conhecia, quantas não eram do
Mercado Livre (descartadas) e quantas virou candidato novo — útil para eu ajustar o parser se os números
vierem estranhos (ex.: 0 candidatos sempre pode indicar que a estrutura real da página mudou).

## O que NÃO está validado ainda
- **O parser nunca rodou contra o HTML de verdade da Pelando.** A estrutura foi inferida a partir de uma
  leitura (não do HTML bruto) da página `https://www.pelando.com.br/c/tech-lover` e de uma oferta sua
  (vendida por Mercado Livre). Em especial, o formato exato do JSON dentro do token JWT do redirecionador
  **não foi confirmado** — o código tenta vários nomes de campo comuns e, se não achar, varre todos os
  valores do objeto. Se o primeiro teste real não encontrar nenhum link do Mercado Livre apesar de existirem
  ofertas de lá na página, é esse ponto que precisa de ajuste (me mande o resultado do teste manual acima).
- A página pode carregar mais ofertas dinamicamente (rolagem infinita); por enquanto só lemos o que vem na
  carga inicial da página — está dentro do esperado para uma leitura de baixa frequência.
- Preço mostrado é só o que a Pelando informa, nunca tratado como comprovado — o motor de desconto continua
  exigindo o histórico de verdade, registrado depois da captura.
