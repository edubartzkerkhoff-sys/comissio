# Comissio — Roadmap

Regra de avanço: uma fase só é "concluída" quando houver código, testes passando, fluxo principal validado, docs atualizadas e nenhuma pendência crítica escondida.

## MVP = Fases 0–5. Meta: primeira comissão real confirmada.

### Fase 0 — Fundação *(em andamento; núcleo pronto)*
- [x] Repositório Git, documentação base
- [x] Migration inicial com RLS, FKs compostas, fila de jobs
- [x] Testes SQL de isolamento/integridade/fila
- [x] Motor de pontuação determinístico + testes
- [x] Repositório no GitHub criado e publicado (edubartzkerkhoff-sys/comissio)
- [x] CI (testes TS + testes SQL) configurado em .github/workflows/ci.yml — resultado a conferir na aba Actions
**Conclusão:** `npm test` e `npm run test:db` verdes em CI.

### Fase 1 — App, autenticação e coleta de dados
- [x] Criar app TanStack Start (React 19) + login Supabase + layout do painel
- **Spike da API pública de catálogo do ML** (`scripts/spike-ml-api.mjs`, rodado por você): confirmar se busca/itens/preços podem ser consultados oficialmente. Resultado decide entre descoberta automática e modo curadoria manual
- [x] Cadastro de canais com marcação "público" e "mídia aprovada"
- [x] Cadastro manual de produtos + observações de preço + avaliação de ofertas (migration 3; telas Produtos e Promoções)
- [x] Importação de produtos por CSV; links de afiliado manuais (colar do gerador oficial); lançamento/importação de vendas e comissões (migration 4)
- [x] Publicações assistidas: texto verificado + registro manual (sem IA, sem envio automático)
- [x] Relatórios básicos (período, mês, produto) e cliques informados do painel
- [x] Conector ML + worker (preços, descoberta, avaliação) + captura por favorito — implementados, aguardam credenciais para validar (docs/WORKER.md)
- Interface `SourceConnector`; conectores: ML API (se viável), CSV/manual
- [x] CRUD de categorias (adicionar/remover/priorizar)
- Worker `tick` + job `refresh_prices` gravando `price_history` (**iniciar coleta cedo**: o histórico leva semanas para ficar útil)
**Conclusão:** produtos reais entrando no banco, preços sendo observados periodicamente, sem intervenção.

### Fase 2 — Ofertas, aprovação e links
- Job `score_offers` usando o motor; tela Produtos/Promoções
- Central de Aprovação (aprovar/rejeitar/editar/lote)
- Fila de "ofertas aprovadas sem link": tela que mostra a URL do produto, você gera o link no gerador do ML e cola de volta; validação de formato (o link nunca é alterado)
**Conclusão:** ofertas pontuadas, aprovadas por você e com link de afiliado válido.

### Fase 3 — IA para textos
- Abstração de provedor, limite de gasto mensal, registro de custo
- Geração por canal + **validador** (preços/descontos do texto = dados da oferta; rejeita invenção)
- Cache por `prompt_hash`
**Conclusão:** textos por canal gerados, validados e com custo registrado.

### Fase 4 — Publicação
- Conector Telegram (Bot API), fila, agenda, limites, dedupe, reprocessamento
- Fluxo assistido (copiar/abrir) para WhatsApp/Instagram/Facebook
- Aviso de publicidade/afiliado obrigatório no texto (validador); bloqueio de canal não aprovado/privado
**Conclusão:** ofertas aprovadas publicadas em canal público aprovado, sem duplicidade e com aviso de publicidade. *(Redirecionador de cliques descartado: viola regras do programa.)*

### Fase 5 — Financeiro e painel
- Entrada manual (e CSV, se o painel oferecer) de vendas, comissões e cliques; conciliação com produtos/links/publicações; acompanhamento dos status até 60 dias
- KPIs reais (estimado × confirmado separados), relatórios por produto/categoria/canal
**Conclusão:** primeira comissão real conciliada e exibida no painel.

## Pós-MVP
- **Fase 6 — Endurecimento:** rate limiting, auditoria completa, alertas de falha, painel de custos, publicação automática opt-in por categoria/pontuação.
- **Fase 7 — Expansão:** Instagram/Facebook via API (se viável), site público de ofertas, outros programas (Amazon, Shopee), múltiplos usuários, SaaS.

## Fora do MVP (de propósito)
Aplicativo mobile, comparador entre lojas, múltiplos programas, multiusuário real, automação avançada de campanhas.
