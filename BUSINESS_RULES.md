# Comissio — Regras de Negócio

Fonte da verdade do código: `src/lib/scoring/*`. Parâmetros padrão em `config.ts`; em produção ficam em `system_settings` (chave `scoring.config`).

## 1. Verificação de desconto (determinística)
Um desconto só é **comprovado** quando todas as condições valem:
1. Há ao menos **5 observações** de preço do próprio sistema na janela de **90 dias**.
2. Essas observações cobrem ao menos **14 dias**.
3. A queda do preço atual sobre a **mediana** histórica é de pelo menos **5%**.

- Percentual comprovado = `(mediana − atual) / mediana`, em %, 2 casas.
- O preço "de" da página é **informativo**. Se ele exceder em mais de 10% o maior preço já observado, a oferta recebe a flag `listed_original_price_unsupported`.
- Sem histórico suficiente: desconto = 0 pontos, flag `discount_unverified` e `insufficient_price_history`. O sistema **não** assume que o desconto é real.
- "Preço anterior" só aparece na Central de Aprovação como **comprovado** quando vier da mediana histórica.

## 2. Pontuação de oportunidade (0–100, inteiro)
| Componente | Peso | Regra |
|---|---|---|
| Desconto comprovado | 25 | linear até 40% de desconto = pontuação máxima |
| Proximidade da mínima histórica | 15 | 100% se ≤ mínima; cai linearmente até 20% acima dela; 0 sem histórico |
| Popularidade | 15 | escala log de vendas; 10.000 vendas = máximo; desconhecido = 0 + flag |
| Avaliações | 10 | média com prior bayesiano (média 3,5; peso 10); mapeia 3,5→0 e 5,0→máx |
| Comissão | 10 | 12% = máximo; **desconhecida = 30% do peso** + flag `commission_unknown` |
| Qualidade dos dados | 10 | fração de 8 campos disponíveis (imagem, título, categoria, nota, nº avaliações, vendas, comissão, histórico suficiente) |
| Categoria | 5 | prioridade definida pelo usuário (0–1) |
| Concorrência | 5 | `1 / (1 + 0,25 × nº de ofertas concorrentes)` |
| Preço | 5 | faixa ideal R$ 30–1.500; fora dela decai proporcionalmente |

- **Produto indisponível: pontuação 0** e flag `unavailable`.
- Pesos devem somar 100 (a validação rejeita configuração inválida).

## 3. Faixas (configuráveis)
| Pontos | Faixa |
|---|---|
| 90–100 | Oportunidade excelente |
| 75–89 | Muito boa |
| 60–74 | Interessante |
| 40–59 | Mediana |
| 0–39 | Descartar / observar |

Regras de configuração: deve existir faixa com mínimo 0; mínimos não podem repetir; valores entre 0 e 100.

## 4. Comissão
- `offers.commission_rate_pct` / `estimated_commission_cents` são **estimativas** e sempre rotuladas assim na interface.
- **Comissão real** = somente linhas de `commissions`, vindas de relatório oficial (CSV/API) e ligadas a uma `sale`.
- Taxas por categoria **não são embutidas no código**: devem ser cadastradas/conferidas pelo usuário a partir da tabela oficial vigente (`system_settings`, chave `commission.rates_by_category`).
- Estados: venda `pending/confirmed/rejected/cancelled/returned`; comissão `pending/approved/paid/rejected/cancelled`.
- Mapeamento do painel do ML: Em revisão = `pending` · Aprovada = `confirmed`/`approved` · Recusada = `rejected` · Cancelada = `cancelled`. A validação pode levar até 60 dias.
- Atribuição: a compra precisa ocorrer em até 24 h após o clique. Compra pelos próprios links não gera comissão.
- Cliques: agregados diários do painel (`clicks`), nunca contados como vendas.
- Importação idempotente: mesmo arquivo (hash) ou mesmo pedido (`external_order_id`) não duplica.
- KPIs nunca somam estimado com confirmado.

## 5. Divulgação
- Toda oferta passa por **aprovação humana** até que o usuário habilite `auto_publish` por canal/categoria/pontuação mínima.
- **Dedupe:** a mesma oferta não pode estar agendada/publicada duas vezes no mesmo canal (índice único no banco).
- **Limites por canal:** máximo diário, intervalo mínimo, janela de horário (padrão 08h–22h, fuso de São Paulo), pausa/retomada.
- Canais sem API oficial adequada (WhatsApp, Instagram, Facebook no início) operam em modo **assistido**.
- **Somente canais públicos e com mídia aprovada** no programa: o banco recusa agendar/publicar fora disso (grupo privado/fechado, mensagem individual e lista de transmissão não são elegíveis).
- **Aviso de publicidade:** todo texto publicado indica que é publicidade/link de afiliado.
- **Link intocável:** sem encurtador, sem redirecionamento, sem alterar parâmetros.
- **Sem scraping** do site do Mercado Livre; sem bots simulando cliques/compradores.
- (Regras do programa informadas pelo usuário; conferir nos Termos oficiais.)
- **Proibido:** disparo em massa/indiscriminado, mensagens não solicitadas, identidades falsas, burla de limites de plataforma.
- Links publicados são **exatamente** os de afiliado obtidos por via oficial/importação; nunca editados.

## 6. Textos gerados por IA
- Nunca inventar: preço, desconto, característica, avaliação, estoque, garantia ou condição comercial.
- O validador compara valores monetários e percentuais do texto com os dados da oferta; divergência ⇒ geração rejeitada (`rejected_by_validator`).
- Cálculos e decisões financeiras não passam pela IA.
- Respeitar limite mensal de custo; reaproveitar saídas em cache.


## Entrada manual de preços (migration 3)
- Toda observação de preço é gravada com a data do servidor (`now()`); não existe data retroativa. Isso impede fabricar histórico para forjar um desconto.
- O preço “de” digitado é apenas informativo; o desconto só é comprovado pelas observações do próprio sistema (regras de `src/lib/scoring`).
- Ofertas só vão à Central de aprovação com produto disponível e pontuação ≥ 60; aprovar continua sendo decisão manual.

## Links, vendas e comissões (migration 4)
- Link de afiliado: só HTTPS do Mercado Livre (mercadolivre.com.br / meli.la), colado como veio do gerador oficial; encurtadores externos são recusados.
- Status do painel: Em revisão → pendente · Aprovada → aprovada · Recusada → recusada · Cancelada → cancelada. Texto desconhecido é recusado na importação (não se adivinha status).
- “Paga” é a única receita realizada; “em revisão” e “aprovada” são sempre mostradas separadas.
- Reimportar o mesmo pedido atualiza o status (idempotente); o mesmo arquivo (hash) não é importado duas vezes.
- Observação de preço idêntica em menos de 6 horas não gera nova linha (impede inflar a contagem de evidências).
