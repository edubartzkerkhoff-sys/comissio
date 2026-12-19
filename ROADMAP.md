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
- Criar app TanStack Start (React 19) + login Supabase + layout do painel
- **Spike com conta real do Mercado Livre:** confirmar o que a API oficial permite (busca/itens), geração de link e relatórios
- Interface `SourceConnector`; conectores: ML API (se viável), CSV/manual
- CRUD de categorias (adicionar/remover/priorizar)
- Worker `tick` + job `refresh_prices` gravando `price_history` (**iniciar coleta cedo**: o histórico leva semanas para ficar útil)
**Conclusão:** produtos reais entrando no banco, preços sendo observados periodicamente, sem intervenção.

### Fase 2 — Ofertas, aprovação e links
- Job `score_offers` usando o motor; tela Produtos/Promoções
- Central de Aprovação (aprovar/rejeitar/editar/lote)
- Fila de "produtos sem link" + importação assistida de link de afiliado + validação
**Conclusão:** ofertas pontuadas, aprovadas por você e com link de afiliado válido.

### Fase 3 — IA para textos
- Abstração de provedor, limite de gasto mensal, registro de custo
- Geração por canal + **validador** (preços/descontos do texto = dados da oferta; rejeita invenção)
- Cache por `prompt_hash`
**Conclusão:** textos por canal gerados, validados e com custo registrado.

### Fase 4 — Publicação
- Conector Telegram (Bot API), fila, agenda, limites, dedupe, reprocessamento
- Fluxo assistido (copiar/abrir) para WhatsApp/Instagram/Facebook
- Redirecionador de cliques (Worker) sem alterar o link de afiliado
**Conclusão:** ofertas aprovadas publicadas no Telegram sem duplicidade; cliques registrados.

### Fase 5 — Financeiro e painel
- Importação de CSV oficial, conciliação com produtos/links/publicações
- KPIs reais (estimado × confirmado separados), relatórios por produto/categoria/canal
**Conclusão:** primeira comissão real conciliada e exibida no painel.

## Pós-MVP
- **Fase 6 — Endurecimento:** rate limiting, auditoria completa, alertas de falha, painel de custos, publicação automática opt-in por categoria/pontuação.
- **Fase 7 — Expansão:** Instagram/Facebook via API (se viável), site público de ofertas, outros programas (Amazon, Shopee), múltiplos usuários, SaaS.

## Fora do MVP (de propósito)
Aplicativo mobile, comparador entre lojas, múltiplos programas, multiusuário real, automação avançada de campanhas.
