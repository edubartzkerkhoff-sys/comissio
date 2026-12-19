import { describe, expect, it } from "vitest";
import { discoverCandidates, matchCategory } from "../src/lib/automation/discover";
import { refreshPrices } from "../src/lib/automation/refresh";
import { runCycle } from "../src/lib/automation/run";
import { scoreDue } from "../src/lib/automation/score";
import type { AutomationDb, ScoringCandidate } from "../src/lib/automation/types";
import { createMlClient, MlHttpError, type MlClient } from "../src/lib/connectors/ml-client";
import { parseHighlights, parseItemsMultiget, parseMlItem, toCents } from "../src/lib/connectors/ml-parse";
import type { CatalogItem } from "../src/lib/connectors/types";

const item = (o: Partial<CatalogItem> = {}): CatalogItem => ({
  externalId: "MLB1", title: "X", priceCents: 10000, listedOriginalPriceCents: null, available: true, permalink: null,
  imageUrl: null, sellerName: null, soldCount: null, ratingAverage: null, ratingCount: null, categoryRef: null, ...o,
});

describe("parse do Mercado Livre", () => {
  it("converte reais em centavos sem erro de ponto flutuante", () => {
    expect(toCents(3879)).toBe(387900);
    expect(toCents(19.9)).toBe(1990);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(0)).toBeNull();
    expect(toCents("10")).toBeNull();
  });
  it("lê um item completo e marca preço 'de' só se for maior que o atual", () => {
    const r = parseMlItem({ id: "MLB9", title: " Fone ", price: 100, original_price: 150, available_quantity: 5, sold_quantity: 20, status: "active", permalink: "https://p", thumbnail: "http://img/x.jpg", seller: { nickname: "loja" }, category_id: "MLB1" });
    expect(r).toMatchObject({ externalId: "MLB9", title: "Fone", priceCents: 10000, listedOriginalPriceCents: 15000, available: true, soldCount: 20, sellerName: "loja", imageUrl: "https://img/x.jpg", categoryRef: "MLB1" });
    expect(parseMlItem({ id: "MLB9", title: "a", price: 100, original_price: 90 })?.listedOriginalPriceCents).toBeNull();
  });
  it("sem estoque ou pausado = indisponível; sem id/título/preço = descartado", () => {
    expect(parseMlItem({ id: "MLB1", title: "a", price: 10, available_quantity: 0 })?.available).toBe(false);
    expect(parseMlItem({ id: "MLB1", title: "a", price: 10, status: "paused" })?.available).toBe(false);
    expect(parseMlItem({ id: "MLB1", title: "a" })).toBeNull();
    expect(parseMlItem(null)).toBeNull();
  });
  it("multiget separa sucessos e falhas; highlights só itens, por posição", () => {
    const r = parseItemsMultiget([{ code: 200, body: { id: "MLB1", title: "a", price: 5 } }, { code: 404, body: { id: "MLB2" } }]);
    expect(r.items).toHaveLength(1);
    expect(r.failedIds).toEqual(["MLB2"]);
    expect(parseHighlights({ content: [{ id: "MLB3", type: "ITEM", position: 2 }, { id: "MLB4", type: "ITEM", position: 1 }, { id: "P1", type: "PRODUCT", position: 0 }] })).toEqual(["MLB4", "MLB3"]);
  });
});

describe("cliente do Mercado Livre (fetch simulado)", () => {
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
  function client(handler: (url: string, init?: RequestInit) => Response, extra: { sleeps?: number[] } = {}) {
    const calls: string[] = [];
    const c = createMlClient({
      appId: "app", clientSecret: "SEGREDO",
      fetchFn: (async (u: string, init?: RequestInit) => { calls.push(String(u)); return handler(String(u), init); }) as typeof fetch,
      sleep: async (ms) => void extra.sleeps?.push(ms),
    });
    return { c, calls };
  }
  const tokenOk = () => json({ access_token: "T", expires_in: 3600 });

  it("pega token uma vez, consulta em lotes de 20 e ignora ids inválidos", async () => {
    const { c, calls } = client((u) => (u.includes("/oauth/token") ? tokenOk() : json([])));
    const ids = Array.from({ length: 45 }, (_, i) => `MLB${1000 + i}`);
    await c.getItems([...ids, "lixo", "MLB1000"]);
    expect(calls.filter((u) => u.includes("/oauth/token"))).toHaveLength(1);
    expect(calls.filter((u) => u.includes("/items?ids="))).toHaveLength(3);
    expect(calls.join(" ")).not.toContain("lixo");
  });
  it("refaz o token em 401 e tenta de novo", async () => {
    let n = 0;
    const { c, calls } = client((u) => (u.includes("/oauth/token") ? tokenOk() : ++n === 1 ? json({}, 401) : json([{ code: 200, body: { id: "MLB1", title: "a", price: 1 } }])));
    expect((await c.getItems(["MLB1"])).items).toHaveLength(1);
    expect(calls.filter((u) => u.includes("/oauth/token"))).toHaveLength(2);
  });
  it("respeita Retry-After em 429 e desiste após as tentativas", async () => {
    const sleeps: number[] = [];
    const { c } = client((u) => (u.includes("/oauth/token") ? tokenOk() : json({}, 429, { "retry-after": "2" })), { sleeps });
    await expect(c.getItems(["MLB1"])).rejects.toBeInstanceOf(MlHttpError);
    expect(sleeps).toEqual([2000, 2000, 2000]);
  });
  it("403 vira MlHttpError.forbidden e a mensagem nunca contém o segredo nem a query", async () => {
    const { c } = client((u) => (u.includes("/oauth/token") ? tokenOk() : json({}, 403)));
    const err = await c.search({ categoryId: "MLB1648" }).catch((e: unknown) => e as MlHttpError);
    expect(err).toBeInstanceOf(MlHttpError);
    expect((err as MlHttpError).forbidden).toBe(true);
    expect((err as MlHttpError).message).not.toMatch(/SEGREDO|category=/);
  });
  it("falha de token não vaza o segredo", async () => {
    const { c } = client(() => json({ error: "invalid_client" }, 400));
    const err = (await c.categories().catch((e: unknown) => e)) as Error;
    expect(err.message).toBe("Mercado Livre respondeu 400 em /oauth/token");
  });
});

function fakeDb(over: Partial<AutomationDb> = {}) {
  const rec: { obs: string[]; cands: string[]; evals: string[]; refs: Record<string, string>; logs: unknown[] } = { obs: [], cands: [], evals: [], refs: {}, logs: [] };
  const db: AutomationDb = {
    listMonitored: async () => [],
    recordObservation: async ({ productId }) => (rec.obs.push(productId), true),
    listCategories: async () => [],
    setCategoryRef: async (id, ref) => void (rec.refs[id] = ref),
    upsertCandidate: async ({ item }) => (rec.cands.push(item.externalId), "pid"),
    listScoringCandidates: async () => [],
    submitEvaluation: async ({ productId }) => void rec.evals.push(productId),
    logRun: async (a) => void rec.logs.push(a),
    ...over,
  };
  return { db, rec };
}
const fakeMl = (over: Partial<MlClient> = {}): MlClient => ({
  getItems: async () => ({ items: [], failedIds: [] }),
  search: async () => [],
  highlightIds: async () => [],
  categories: async () => [],
  ...over,
});

describe("refreshPrices", () => {
  it("grava observação para cada produto encontrado e conta os não encontrados", async () => {
    const { db, rec } = fakeDb({ listMonitored: async () => [{ userId: "u", productId: "p1", externalId: "MLB1" }, { userId: "u", productId: "p2", externalId: "MLB2" }] });
    const s = await refreshPrices(db, fakeMl({ getItems: async () => ({ items: [item({ externalId: "MLB1" })], failedIds: ["MLB2"] }) }));
    expect(rec.obs).toEqual(["p1"]);
    expect(s).toMatchObject({ ok: true, monitored: 2, recorded: 1, notFound: 1 });
  });
  it("erro da API vira resumo com ok=false, sem derrubar", async () => {
    const { db } = fakeDb({ listMonitored: async () => [{ userId: "u", productId: "p1", externalId: "MLB1" }] });
    const s = await refreshPrices(db, fakeMl({ getItems: async () => { throw new MlHttpError(403, "/items"); } }));
    expect(s.ok).toBe(false);
    expect(s.error).toContain("403");
  });
  it("sem produtos monitorados não chama a API", async () => {
    let called = false;
    const { db } = fakeDb();
    await refreshPrices(db, fakeMl({ getItems: async () => { called = true; return { items: [], failedIds: [] }; } }));
    expect(called).toBe(false);
  });
});

describe("descoberta", () => {
  it("casa categorias por nome", () => {
    const ml = [{ id: "MLB1648", name: "Informática" }, { id: "MLB1051", name: "Celulares e Telefones" }];
    expect(matchCategory("informatica", ml)).toBe("MLB1648");
    expect(matchCategory("Celulares", ml)).toBe("MLB1051");
    expect(matchCategory("Brinquedos", ml)).toBeNull();
  });
  it("usa destaques, cai para busca quando restrito e relata categoria indisponível", async () => {
    const { db, rec } = fakeDb({
      listCategories: async () => [
        { userId: "u", id: "c1", name: "Informática", priority: 0.9, externalRef: null },
        { userId: "u", id: "c2", name: "Celulares", priority: 0.8, externalRef: "MLB1051" },
        { userId: "u", id: "c3", name: "Moda", priority: 0.7, externalRef: "MLB1430" },
        { userId: "u", id: "c4", name: "Brinquedos", priority: 0.1, externalRef: null },
      ],
    });
    const ml = fakeMl({
      categories: async () => [{ id: "MLB1648", name: "Informática" }],
      highlightIds: async (cat) => { if (cat === "MLB1648") return ["MLB10"]; throw new MlHttpError(403, "/highlights"); },
      getItems: async () => ({ items: [item({ externalId: "MLB10" }), item({ externalId: "MLB11", available: false })], failedIds: [] }),
      search: async ({ categoryId }) => { if (categoryId === "MLB1051") return [item({ externalId: "MLB20" })]; throw new MlHttpError(403, "/search"); },
    });
    const s = await discoverCandidates(db, ml);
    expect(rec.refs).toEqual({ c1: "MLB1648" });
    expect(rec.cands).toEqual(["MLB10", "MLB20"]);
    expect(s.methods).toEqual({ Informática: "highlights", Celulares: "search", Moda: "unavailable" });
    expect(s.categoriesUnmatched).toEqual(["Brinquedos"]);
    expect(s.ok).toBe(true);
  });
  it("respeita o limite total de candidatos", async () => {
    const { db, rec } = fakeDb({ listCategories: async () => [{ userId: "u", id: "c1", name: "A", priority: 1, externalRef: "MLB1" }] });
    const ml = fakeMl({ highlightIds: async () => ["MLB1", "MLB2", "MLB3"], getItems: async () => ({ items: [item({ externalId: "MLB1" }), item({ externalId: "MLB2" }), item({ externalId: "MLB3" })], failedIds: [] }) });
    await discoverCandidates(db, ml, { maxTotal: 2 });
    expect(rec.cands).toHaveLength(2);
  });
});

describe("avaliação automática", () => {
  const NOW = "2026-12-19T12:00:00.000Z";
  const day = (n: number) => new Date(Date.parse(NOW) - n * 86_400_000).toISOString();
  const product = { currentPriceCents: 80_000, available: true, ratingAverage: 4.5, ratingCount: 100, soldCount: 500, imageUrl: "x", title: "T", hasCategory: true, categoryPriority: 0.8 };
  const rows = (prices: number[], span: number) => prices.map((p, i) => ({ price_cents: p, listed_original_price_cents: null, observed_at: day(span - (i * span) / (prices.length - 1)) }));
  const cand = (o: Partial<ScoringCandidate> = {}): ScoringCandidate => ({
    userId: "u", productId: "p", product, history: rows([100_000, 101_000, 99_000, 100_000, 100_500, 99_500, 80_000], 30), observations: 7, firstObservedAt: day(30), openOffer: null, hasDecidedOffer: false, ...o,
  });

  it("avalia produto com evidência suficiente e sem oferta", async () => {
    const { db, rec } = fakeDb({ listScoringCandidates: async () => [cand()] });
    const s = await scoreDue(db, NOW);
    expect(rec.evals).toEqual(["p"]);
    expect(s.evaluated).toBe(1);
  });
  it("não avalia sem evidência (não inventa desconto)", async () => {
    const { db, rec } = fakeDb({ listScoringCandidates: async () => [cand({ history: rows([100_000, 80_000], 3) })] });
    const s = await scoreDue(db, NOW);
    expect(rec.evals).toEqual([]);
    expect(s.skippedNoEvidence).toBe(1);
  });
  it("nunca toca oferta já aprovada; reavalia aberta com preço diferente; ignora aberta atual", async () => {
    const { db, rec } = fakeDb({
      listScoringCandidates: async () => [
        cand({ productId: "aprovada", hasDecidedOffer: true }),
        cand({ productId: "velha", openOffer: { priceCents: 90_000 } }),
        cand({ productId: "atual", openOffer: { priceCents: 80_000 } }),
      ],
    });
    const s = await scoreDue(db, NOW);
    expect(rec.evals).toEqual(["velha"]);
    expect(s.skippedDecided).toBe(1);
  });
});

describe("runCycle", () => {
  it("roda as etapas, registra o resultado e isola falhas", async () => {
    const { db, rec } = fakeDb({ listMonitored: async () => [{ userId: "u", productId: "p", externalId: "MLB1" }] });
    const ml = fakeMl({ getItems: async () => { throw new MlHttpError(500, "/items"); } });
    const r = await runCycle(db, ml, { discover: false });
    expect(r.refresh.ok).toBe(false);
    expect(r.discover).toBeNull();
    expect(r.score.ok).toBe(true);
    expect(rec.logs).toHaveLength(1);
  });
});
