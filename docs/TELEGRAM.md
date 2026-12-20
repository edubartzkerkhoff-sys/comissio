# Publicação no Telegram

O Comissio publica **uma oferta por vez, só depois de aprovada e com o link de afiliado colado**, pelo bot oficial do Telegram.
Nada sai sozinho: você escolhe a oferta, confere o texto e clica em **Publicar no Telegram agora**.

## Como funciona (e por que é seguro)
- O navegador **nunca** vê o token do bot. Ele fica como segredo da função `telegram-publish` no Supabase.
- A função usa o seu login (as regras de acesso do banco valem) e confere de novo:
  canal do Telegram, modo automático, ativo, **público e com mídia aprovada**; oferta aprovada; link ativo no texto;
  aviso de publicidade; máximo de 4096 caracteres; **no máximo 10 posts em 24 h e 30 min entre posts** (ajustável em `channel_settings`).
- A mesma oferta não é publicada duas vezes no mesmo canal (índice único no banco).
- Falhas do Telegram ficam registradas na publicação como `failed`, sem incluir o token.
- O texto numérico (preços e porcentagens) é validado no app antes de liberar o botão; a função não refaz essa conta.

## Instalação (uma vez)
1. Crie o canal **público** e o bot (veja o passo a passo no chat). Adicione o bot como administrador do canal, só com "Postar mensagens".
2. No terminal, dentro da pasta do projeto:
   ```bash
   npx supabase login
   npx supabase link --project-ref SEU_PROJECT_REF      # o código que aparece antes de .supabase.co na sua URL
   npx supabase functions deploy telegram-publish --use-api
   ```
3. Guarde o token **sem digitá-lo no chat**. Opção A (painel): Supabase → Edge Functions → Secrets → *Add new secret*
   com nome `TELEGRAM_BOT_TOKEN`. Opção B (terminal, sem aparecer na tela):
   ```bash
   read -rs TOKEN; npx supabase secrets set TELEGRAM_BOT_TOKEN="$TOKEN"; unset TOKEN
   ```
4. No Comissio → **Canais**: cadastre o canal (tipo Telegram, link `https://t.me/NomeDoCanal`, público, mídia aprovada, publicação automática) e **ative-o** (ele nasce pausado).

## Uso
**Publicações** → escolha a oferta e o canal → confira o texto → **Publicar no Telegram agora**.

## Estado
- Implementado e testado em unidade (regras de bloqueio, limites, falhas) com banco e Telegram simulados.
- **Não validado de ponta a ponta:** a função ainda não foi implantada nem chamada contra o Telegram real.
- Pendente: publicação programada (agendar 5 posts por dia) e métricas de crescimento do canal.
