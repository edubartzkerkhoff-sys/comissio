import { DEFAULT_CONFIG } from "./scoring";

export interface TodayInput {
  products: number;
  pendingApproval: number;
  approvedWithoutLink: number;
  readyToPublish: number;
  /** produtos cuja última observação de preço tem mais de ~20 h */
  staleProducts: number;
  eligibleChannels: number;
}

export interface TodayTask {
  key: string;
  count: number;
  title: string;
  hint: string;
  to: "/produtos" | "/aprovacao" | "/links" | "/publicacoes" | "/canais";
}

/** Lista de tarefas do dia, na ordem do fluxo. Tarefas com contagem 0 não aparecem. */
export function buildTasks(i: TodayInput): TodayTask[] {
  const t: TodayTask[] = [];
  if (i.products === 0) {
    t.push({ key: "first", count: 0, title: "Cadastre seu primeiro produto", hint: "Cadastre à mão ou importe uma planilha CSV. O histórico de preço começa a valer a partir daí.", to: "/produtos" });
  }
  if (i.staleProducts > 0) {
    t.push({ key: "prices", count: i.staleProducts, title: i.staleProducts === 1 ? "Registrar o preço de hoje (1 produto)" : `Registrar o preço de hoje (${i.staleProducts} produtos)`, hint: "Sem observações novas o histórico não cresce e o desconto não pode ser comprovado.", to: "/produtos" });
  }
  if (i.pendingApproval > 0) {
    t.push({ key: "approve", count: i.pendingApproval, title: i.pendingApproval === 1 ? "Decidir 1 oferta" : `Decidir ${i.pendingApproval} ofertas`, hint: "Ofertas que atingiram a pontuação mínima e esperam a sua aprovação.", to: "/aprovacao" });
  }
  if (i.approvedWithoutLink > 0) {
    t.push({ key: "link", count: i.approvedWithoutLink, title: i.approvedWithoutLink === 1 ? "Colar o link de afiliado (1 oferta)" : `Colar o link de afiliado (${i.approvedWithoutLink} ofertas)`, hint: "Gere o link no gerador oficial do Mercado Livre e cole sem alterar.", to: "/links" });
  }
  if (i.readyToPublish > 0) {
    if (i.eligibleChannels === 0) {
      t.push({ key: "channel", count: 0, title: "Liberar um canal para divulgar", hint: `Você tem ${i.readyToPublish} oferta(s) prontas, mas nenhum canal público com mídia aprovada.`, to: "/canais" });
    } else {
      t.push({ key: "publish", count: i.readyToPublish, title: i.readyToPublish === 1 ? "Publicar 1 oferta" : `Publicar ${i.readyToPublish} ofertas`, hint: "Link colado e oferta aprovada: falta divulgar no seu canal.", to: "/publicacoes" });
    }
  }
  return t;
}

export interface Evidence {
  observations: number;
  needObservations: number;
  spanDays: number;
  needSpanDays: number;
  ready: boolean;
}

/** Progresso rumo à prova de desconto (mesmas regras do motor: observações ANTERIORES à atual + janela de dias). */
export function evidenceFromStats(observations: number, firstObservedAt: string | null, now: number = Date.now()): Evidence {
  const need = DEFAULT_CONFIG.minHistoryPoints + 1;
  const needDays = DEFAULT_CONFIG.minHistorySpanDays;
  const span = firstObservedAt ? Math.max(0, Math.floor((now - Date.parse(firstObservedAt)) / 86_400_000)) : 0;
  return { observations, needObservations: need, spanDays: span, needSpanDays: needDays, ready: observations >= need && span >= needDays };
}

export function greeting(hour: number): string {
  if (hour < 5) return "Boa madrugada";
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

export const isStale = (lastSeenAt: string, now: number = Date.now()): boolean => now - Date.parse(lastSeenAt) > 20 * 3600_000;
