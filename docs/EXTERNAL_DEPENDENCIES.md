# Dependências externas, limitações e credenciais

> **Origem das informações sobre o Mercado Livre:** as páginas oficiais não puderam ser lidas pelo Claude (recusaram a requisição). As regras abaixo foram **trazidas pelo usuário em 2026-12-19**, a partir de fontes secundárias (artigos, Reclame AQUI, blog de afiliados) que citam os Termos e Condições do programa (seções 1.8, 1.9, 1.10, 2.5.2, 3.1.2 e 4.3). **Conferir no texto oficial dos Termos antes de depender de qualquer item.** O sistema foi desenhado para ser conservador: na dúvida, bloqueia.

## O que o Mercado Livre oferece (conforme informado)
| Tema | Situação | Consequência no Comissio |
|---|---|---|
| API de afiliados (gerar link, consultar comissão) | **Não existe API pública** | Link gerado **manualmente** na barra de afiliados ou no gerador de links (URL + etiqueta); `affiliate_links.origin = 'manual_import'` |
| Relatório de desempenho | Painel mostra cliques, vendas, produtos, ganhos e status; **CSV/Excel não confirmado** | Entrada manual dos números (e CSV só se existir). Nada de leitura de sessão do navegador |
| Status de venda | Em revisão · Aprovada · Recusada · Cancelada (validação pode levar até 60 dias) | Mapeamento abaixo |
| API pública de itens/busca (dados do catálogo) | **A confirmar** (spike) | Define se a descoberta e o histórico de preços podem ser automáticos |

Mapeamento de status do painel → banco: Em revisão = `pending` · Aprovada = `confirmed` (venda) / `approved` (comissão) · Recusada = `rejected` · Cancelada = `cancelled`.

## Regras de divulgação (conforme informado)
- **Só vale divulgação em mídias cadastradas e aprovadas** na conta de afiliado. Fora delas não gera comissão.
- **Grupos de WhatsApp/Telegram:** só elegíveis se **públicos e abertos** (convite público) e informados como mídia. Grupo privado/fechado, mensagem individual e lista de transmissão **não** são elegíveis.
- **Proibido:** encurtar links com serviços externos; modificar o link de afiliado; usar redirecionamento para esconder o destino; simular cliques/compradores com bots; **scraping automatizado do site**.
- Comprar pelos próprios links não gera comissão.
- **Identificação publicitária obrigatória:** deixar claro que é publicidade/link de afiliado (CONAR).
- **Atribuição:** a compra precisa ocorrer em até **24 horas** após o clique.

### O que isso muda no projeto
1. **Sem redirecionador de cliques.** Ele foi removido do plano: redirecionar/encurtar pode ser interpretado como violação. Cliques vêm do painel do afiliado (entrada manual).
2. **Sem coleta de preços por scraping.** O histórico de preços só pode vir de fonte permitida (API oficial de catálogo, se o spike confirmar) ou de entrada manual/CSV. Se nenhuma servir, a "verificação automática de desconto" perde a base e o sistema opera em modo curadoria manual (ver `PROJECT_CONTEXT.md`).
3. **Canais:** o banco bloqueia agendar/publicar em canal que não esteja marcado como **público** e com **mídia aprovada** (migration 2). A marcação é declaração do usuário.
4. **Links:** o sistema só publica o link exatamente como foi gerado/importado; nunca o altera nem encurta.
5. **Texto:** todo conteúdo publicado deve conter aviso de publicidade/afiliado (validador, Fases 3–4).
6. **Geração de link só depois da aprovação** da oferta, para reduzir o trabalho manual (cada link exige passar pelo gerador).

## Canais
- **Telegram (Bot API):** adequado para postar em **canal/grupo público** próprio cadastrado como mídia. Primeiro canal automático.
- **WhatsApp:** sem API adequada para grupos; **assistido** (o sistema prepara o texto; você envia). Grupo precisa ser público e aprovado.
- **Instagram/Facebook:** pós-MVP; assistido até lá. Confirmar se as mídias podem ser cadastradas.

## Limitações de projeto
- **Histórico de preços** só existe a partir da primeira coleta permitida. Até ≥ 5 observações em ≥ 14 dias, não há desconto comprovado.
- **Cloudflare Workers:** limites de tempo/CPU por execução; jobs pequenos e paginados.
- **Supabase gratuito:** pausa por inatividade; `price_history` cresce rápido (prever retenção).
- O ambiente de desenvolvimento do Claude **não alcança** o Mercado Livre nem o banco do Supabase: testes contra eles são feitos por você (ex.: `scripts/spike-ml-api.mjs`) ou pelo CI/Worker.

## Contas e credenciais
| Item | Quando | Status |
|---|---|---|
| Repositório GitHub | Fase 0 | ✅ `edubartzkerkhoff-sys/comissio` |
| Projeto Supabase `comissio-dev` | Fase 0/1 | ✅ criado; migration 1 aplicada e verificada |
| Conta Cloudflare (Workers/Cron) | Fase 1 | Pendente |
| Conta de afiliado do ML + **mídias cadastradas/aprovadas** | Fase 1 | Existente (a confirmar quais mídias estão aprovadas) |
| App de desenvolvedor ML (App ID/Secret) | Spike | Pendente |
| Chave de LLM com teto de gasto | Fase 3 | Pendente |
| Bot do Telegram + canal **público** aprovado como mídia | Fase 4 | Pendente |
| Conta no Programa de Afiliados da **Shopee** (cadastro, perfil/canal público, e-mail de aprovação) | Shopee | Pendente (usuário ainda não tem canal nem cadastro) |
| Exemplo de link de afiliado gerado pela Shopee + página de um produto | Ajustar validação e captura da Shopee | Pendente |

Segredos nunca entram no repositório: ver `.env.example`.


## Shopee: o que NÃO está verificado
- Domínio exato do link de afiliado gerado pelo programa (o código aceita shopee.com.br, s.shopee.com.br, shope.ee, shp.ee; ajustar em `src/lib/affiliate-url.ts`).
- Regras do programa sobre divulgação em grupos, aviso de publicidade e uso de encurtadores (aplicamos as mesmas proteções do ML por precaução).
- Existência de API oficial de afiliados no Brasil; formato do relatório de comissões; estrutura da página do produto para o favorito.
- TikTok Shop: fora do escopo por enquanto (exige perfil com seguidores e divulga por vídeo/live; as fontes divergem no mínimo de seguidores).
