import { extractOfferDetail, extractOfferLinks } from "./parse.ts";

export const MAX_DETAIL_FETCHES_PER_RUN = 10;
export const DETAIL_FETCH_DELAY_MS = 1500;

export interface DiscoverySetting {
  userId: string;
  source: "pelando";
  listingUrl: string;
}

export interface NewLead {
  userId: string;
  source: "pelando";
  sourceRef: string;
  sourceUrl: string;
  title: string;
  mlUrl: string;
  externalId: string;
  listedPriceCents: number | null;
}

export interface DiscoveryDb {
  listEnabledSettings(): Promise<DiscoverySetting[]>;
  existingSourceRefs(userId: string, source: string): Promise<Set<string>>;
  insertLead(lead: NewLead): Promise<void>;
}

export interface Fetcher {
  fetchText(url: string): Promise<string>;
}

export interface UserReport {
  userId: string;
  found: number;
  inserted: number;
  skippedExisting: number;
  skippedNotMercadoLivre: number;
  errors: string[];
}

export interface RunReport {
  users: UserReport[];
}

/**
 * Lê a(s) página(s) de listagem habilitadas, acha ofertas novas (ainda não vistas) cujo link de saída
 * resolve para o Mercado Livre, e grava cada uma como candidato para revisão manual — nunca publica nada.
 *
 * Respeito ao site: 1 requisição de listagem por usuário + no máximo MAX_DETAIL_FETCHES_PER_RUN páginas de
 * detalhe por rodada (o resto fica para a próxima vez — a função roda poucas vezes ao dia), com uma pequena
 * pausa entre elas.
 */
export async function runDiscovery(deps: { db: DiscoveryDb; fetcher: Fetcher; sleep?: (ms: number) => Promise<void> }): Promise<RunReport> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const settings = await deps.db.listEnabledSettings();
  const users: UserReport[] = [];

  for (const setting of settings) {
    const report: UserReport = { userId: setting.userId, found: 0, inserted: 0, skippedExisting: 0, skippedNotMercadoLivre: 0, errors: [] };
    users.push(report);
    let links: ReturnType<typeof extractOfferLinks>;
    try {
      const listingHtml = await deps.fetcher.fetchText(setting.listingUrl);
      links = extractOfferLinks(listingHtml);
      report.found = links.length;
    } catch (e) {
      report.errors.push(`listagem: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }

    const existing = await deps.db.existingSourceRefs(setting.userId, setting.source);
    let detailFetches = 0;
    for (const link of links) {
      if (existing.has(link.sourceRef)) {
        report.skippedExisting++;
        continue;
      }
      if (detailFetches >= MAX_DETAIL_FETCHES_PER_RUN) break; // o resto fica para a próxima rodada
      if (detailFetches > 0) await sleep(DETAIL_FETCH_DELAY_MS);
      detailFetches++;
      try {
        const detailHtml = await deps.fetcher.fetchText(link.sourceUrl);
        const detail = extractOfferDetail(detailHtml);
        if (!detail.mlUrl || !detail.externalId) {
          report.skippedNotMercadoLivre++;
          continue;
        }
        await deps.db.insertLead({
          userId: setting.userId,
          source: setting.source,
          sourceRef: link.sourceRef,
          sourceUrl: link.sourceUrl,
          title: link.title,
          mlUrl: detail.mlUrl,
          externalId: detail.externalId,
          listedPriceCents: detail.listedPriceCents,
        });
        report.inserted++;
      } catch (e) {
        report.errors.push(`${link.sourceRef}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  return { users };
}
