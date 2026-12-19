import { describe, expect, it } from "vitest";
import { buildTasks, evidenceFromStats, greeting, isStale } from "../src/lib/today";

const base = { products: 3, pendingApproval: 0, approvedWithoutLink: 0, readyToPublish: 0, staleProducts: 0, eligibleChannels: 1 };

describe("buildTasks", () => {
  it("sem nada a fazer devolve lista vazia", () => expect(buildTasks(base)).toEqual([]));
  it("sem produtos orienta o primeiro cadastro", () => expect(buildTasks({ ...base, products: 0 })[0]?.key).toBe("first"));
  it("segue a ordem do fluxo", () => {
    const keys = buildTasks({ ...base, staleProducts: 2, pendingApproval: 1, approvedWithoutLink: 1, readyToPublish: 4 }).map((t) => t.key);
    expect(keys).toEqual(["prices", "approve", "link", "publish"]);
  });
  it("oferta pronta sem canal elegível pede para liberar canal em vez de publicar", () => {
    const t = buildTasks({ ...base, readyToPublish: 2, eligibleChannels: 0 });
    expect(t.map((x) => x.key)).toEqual(["channel"]);
  });
  it("singular e plural", () => {
    expect(buildTasks({ ...base, pendingApproval: 1 })[0]?.title).toBe("Decidir 1 oferta");
    expect(buildTasks({ ...base, pendingApproval: 3 })[0]?.title).toBe("Decidir 3 ofertas");
  });
});

describe("evidência e utilidades", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  it("calcula o progresso e só fica pronta com observações e dias suficientes", () => {
    expect(evidenceFromStats(2, "2026-12-17T12:00:00Z", now)).toMatchObject({ observations: 2, spanDays: 2, ready: false });
    expect(evidenceFromStats(6, "2026-12-01T12:00:00Z", now).ready).toBe(true);
    expect(evidenceFromStats(6, "2026-12-15T12:00:00Z", now).ready).toBe(false);
    expect(evidenceFromStats(0, null, now).spanDays).toBe(0);
  });
  it("saudação por hora", () => {
    expect([greeting(3), greeting(9), greeting(15), greeting(21)]).toEqual(["Boa madrugada", "Bom dia", "Boa tarde", "Boa noite"]);
  });
  it("produto sem preço novo há mais de 20 h é considerado parado", () => {
    expect(isStale("2026-12-18T12:00:00Z", now)).toBe(true);
    expect(isStale("2026-12-19T06:00:00Z", now)).toBe(false);
  });
});
