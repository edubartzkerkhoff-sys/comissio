import { describe, expect, it, vi } from "vitest";
import { MAX_DETAIL_FETCHES_PER_RUN, runDiscovery, type DiscoveryDb, type DiscoverySource, type NewLead } from "../supabase/functions/pelando-discovery/logic";

const LISTING = `<a href="/d/a-1">Oferta A</a><a href="/d/b-2">Oferta B</a><a href="/d/c-3">Oferta C</a>`;
const ML_DETAIL = (price: string) => `<a href="https://produto.mercadolivre.com.br/MLB-1000000001-x">loja</a> ${price}`;
const NON_ML_DETAIL = `<a href="https://www.shopee.com.br/produto">loja</a> R$ 10,00`;

function src(over: Partial<DiscoverySource> = {}): DiscoverySource {
  return { id: "s1", userId: "u1", source: "pelando", label: "Tecnologia", listingUrl: "https://www.pelando.com.br/c/tech-lover", ...over };
}

function fakeDb(opts: { existing?: string[]; sources?: DiscoverySource[] } = {}) {
  const inserted: NewLead[] = [];
  const db: DiscoveryDb = {
    listEnabledSources: async () => opts.sources ?? [src()],
    existingSourceRefs: async () => new Set(opts.existing ?? []),
    insertLead: async (lead) => {
      inserted.push(lead);
    },
  };
  return { db, inserted };
}

describe("runDiscovery", () => {
  it("acha ofertas novas, busca o detalhe de cada uma e grava só as que resolvem para o Mercado Livre", async () => {
    const { db, inserted } = fakeDb();
    const fetchText = vi.fn(async (url: string) => {
      if (url.endsWith("/c/tech-lover")) return LISTING;
      if (url.endsWith("/d/a-1")) return ML_DETAIL("R$ 100,00");
      if (url.endsWith("/d/b-2")) return NON_ML_DETAIL;
      if (url.endsWith("/d/c-3")) return ML_DETAIL("R$ 50,00");
      throw new Error("url inesperada: " + url);
    });
    const report = await runDiscovery({ db, fetcher: { fetchText }, sleep: async () => {} });
    expect(report.sources).toHaveLength(1);
    const s = report.sources[0]!;
    expect(s.found).toBe(3);
    expect(s.inserted).toBe(2);
    expect(s.skippedNotMercadoLivre).toBe(1);
    expect(s.skippedExisting).toBe(0);
    expect(inserted.map((l) => l.sourceRef)).toEqual(["a-1", "c-3"]);
    expect(inserted[0]!.externalId).toBe("MLB1000000001");
  });

  it("não busca o detalhe de ofertas já conhecidas (não gasta requisição à toa)", async () => {
    const { db, inserted } = fakeDb({ existing: ["a-1"] });
    const fetchText = vi.fn(async (url: string) => {
      if (url.endsWith("/c/tech-lover")) return LISTING;
      if (url.endsWith("/d/b-2")) return ML_DETAIL("R$ 1,00");
      if (url.endsWith("/d/c-3")) return ML_DETAIL("R$ 2,00");
      throw new Error("não deveria buscar " + url);
    });
    const report = await runDiscovery({ db, fetcher: { fetchText }, sleep: async () => {} });
    expect(report.sources[0]!.skippedExisting).toBe(1);
    expect(report.sources[0]!.inserted).toBe(2);
    expect(inserted.map((l) => l.sourceRef)).toEqual(["b-2", "c-3"]);
  });

  it("respeita o limite de buscas de detalhe por rodada, por FONTE (uma categoria cheia não come o limite de outra)", async () => {
    const manyLinks = Array.from({ length: MAX_DETAIL_FETCHES_PER_RUN + 5 }, (_, i) => `<a href="/d/item-${i}">Item ${i}</a>`).join("");
    const sources = [src({ id: "s1", label: "Tecnologia", listingUrl: "https://www.pelando.com.br/c/tech-lover" }), src({ id: "s2", label: "Casa", listingUrl: "https://www.pelando.com.br/c/casa" })];
    const { db, inserted } = fakeDb({ sources });
    let detailCalls = 0;
    const fetchText = vi.fn(async (url: string) => {
      if (url.endsWith("/c/tech-lover") || url.endsWith("/c/casa")) return manyLinks;
      detailCalls++;
      return ML_DETAIL("R$ 9,00");
    });
    const report = await runDiscovery({ db, fetcher: { fetchText }, sleep: async () => {} });
    expect(detailCalls).toBe(MAX_DETAIL_FETCHES_PER_RUN * 2);
    expect(report.sources[0]!.inserted).toBe(MAX_DETAIL_FETCHES_PER_RUN);
    expect(report.sources[1]!.inserted).toBe(MAX_DETAIL_FETCHES_PER_RUN);
    expect(inserted).toHaveLength(MAX_DETAIL_FETCHES_PER_RUN * 2);
  });

  it("pausa entre as buscas de detalhe (não dispara tudo de uma vez)", async () => {
    const { db } = fakeDb();
    const fetchText = vi.fn(async (url: string) => (url.endsWith("/c/tech-lover") ? LISTING : ML_DETAIL("R$ 1,00")));
    const sleep = vi.fn(async () => {});
    await runDiscovery({ db, fetcher: { fetchText }, sleep });
    expect(sleep).toHaveBeenCalledTimes(2); // 3 detalhes novos -> 2 pausas entre eles
  });

  it("erro ao ler a listagem de uma fonte não impede as outras", async () => {
    const sources = [src({ id: "s1", label: "Quebrada", listingUrl: "https://www.pelando.com.br/c/quebrada" }), src({ id: "s2", label: "Tecnologia", listingUrl: "https://www.pelando.com.br/c/tech-lover" })];
    const { db, inserted } = fakeDb({ sources });
    const fetchText = vi.fn(async (url: string) => {
      if (url.includes("quebrada")) throw new Error("timeout");
      if (url.endsWith("/c/tech-lover")) return LISTING;
      return ML_DETAIL("R$ 1,00");
    });
    const report = await runDiscovery({ db, fetcher: { fetchText }, sleep: async () => {} });
    expect(report.sources[0]!.errors).toEqual(["listagem: timeout"]);
    expect(report.sources[1]!.inserted).toBe(3);
    expect(inserted).toHaveLength(3);
  });

  it("erro ao buscar uma página de detalhe não interrompe as próximas", async () => {
    const { db, inserted } = fakeDb();
    const fetchText = vi.fn(async (url: string) => {
      if (url.endsWith("/c/tech-lover")) return LISTING;
      if (url.endsWith("/d/b-2")) throw new Error("502");
      return ML_DETAIL("R$ 1,00");
    });
    const report = await runDiscovery({ db, fetcher: { fetchText }, sleep: async () => {} });
    expect(report.sources[0]!.errors).toEqual(["b-2: 502"]);
    expect(report.sources[0]!.inserted).toBe(2);
    expect(inserted.map((l) => l.sourceRef)).toEqual(["a-1", "c-3"]);
  });

  it("sem fontes ligadas, não faz nenhuma requisição", async () => {
    const { db } = fakeDb({ sources: [] });
    const fetchText = vi.fn(async () => "");
    const report = await runDiscovery({ db, fetcher: { fetchText } });
    expect(report.sources).toEqual([]);
    expect(fetchText).not.toHaveBeenCalled();
  });
});
