import { describe, expect, it } from "vitest";
import { dueSlot, nextSlot, parsePostTimes, zonedTimeToUtc } from "../supabase/functions/telegram-scheduler/schedule";
import {
  channelBlockReason,
  runScheduler,
  staleReason,
  telegramChatFromUrl,
  type Claimed,
  type FinishPatch,
  type OfferContext,
  type QueueChannel,
  type SchedDb,
} from "../supabase/functions/telegram-scheduler/logic";
import { telegramChatFromUrl as publishChat } from "../supabase/functions/telegram-publish/logic";

const SP = "America/Sao_Paulo";
const TIMES = ["09:00", "12:30", "15:00", "18:30", "21:00"];

describe("parsePostTimes", () => {
  it("aceita vários formatos, ordena e remove repetidos", () => {
    expect(parsePostTimes("15:00, 9:00 ; 12h30 9:00")).toEqual(["09:00", "12:30", "15:00"]);
    expect(parsePostTimes("9")).toEqual(["09:00"]);
  });
  it("recusa vazio e horas impossíveis, com mensagem em português", () => {
    expect(() => parsePostTimes("  ")).toThrow(/pelo menos um horário/);
    expect(() => parsePostTimes("25:00")).toThrow(/inválido/);
    expect(() => parsePostTimes("10:75")).toThrow(/inválido/);
    expect(() => parsePostTimes("manhã")).toThrow(/inválido/);
  });
});

describe("fuso e horários", () => {
  it("converte hora de São Paulo (UTC-3) para UTC", () => {
    expect(zonedTimeToUtc(2026, 12, 22, 9, 0, SP).toISOString()).toBe("2026-12-22T12:00:00.000Z");
    expect(zonedTimeToUtc(2026, 12, 22, 23, 50, SP).toISOString()).toBe("2026-12-23T02:50:00.000Z");
  });
  it("horário vence e vale até 90 minutos", () => {
    expect(dueSlot(new Date("2026-12-22T12:05:00Z"), SP, TIMES)?.toISOString()).toBe("2026-12-22T12:00:00.000Z");
    expect(dueSlot(new Date("2026-12-22T15:31:00Z"), SP, TIMES)?.toISOString()).toBe("2026-12-22T15:30:00.000Z");
    expect(dueSlot(new Date("2026-12-22T13:31:00Z"), SP, TIMES)).toBeNull(); // 10:31 local: o das 09:00 passou da tolerância de 90 min
    expect(dueSlot(new Date("2026-12-22T11:59:00Z"), SP, TIMES)).toBeNull(); // 08:59 local: ainda não chegou
  });
  it("funciona na virada do dia", () => {
    expect(dueSlot(new Date("2026-12-23T03:10:00Z"), SP, ["23:50"])?.toISOString()).toBe("2026-12-23T02:50:00.000Z");
  });
  it("calcula o próximo horário", () => {
    expect(nextSlot(new Date("2026-12-22T12:05:00Z"), SP, TIMES)?.toISOString()).toBe("2026-12-22T15:30:00.000Z");
    expect(nextSlot(new Date("2026-12-23T00:30:00Z"), SP, TIMES)?.toISOString()).toBe("2026-12-23T12:00:00.000Z"); // 21:30 local -> 09:00 do dia seguinte
  });
});

describe("telegramChatFromUrl", () => {
  it("é idêntica à da função de publicação manual", () => {
    for (const u of ["https://t.me/radartech_ofertas_1", "https://t.me/+abc123", "http://t.me/abcde", "https://t.me/a", "https://telegram.me/Abcdef/", "", null]) {
      expect(telegramChatFromUrl(u as string | null)).toBe(publishChat(u as string | null));
    }
    expect(telegramChatFromUrl("https://t.me/radartech_ofertas_1")).toBe("@radartech_ofertas_1");
  });
});

// ---------------------------------------------------------------- agendador
const LINK = "https://meli.la/17nAerE";
const content = (price = "R$ 92,59") => `🔥 Power Bank\n💰 ${price}\n👉 ${LINK}\n\nPublicidade: link de afiliado. Preço e disponibilidade podem mudar.`;

const channel: QueueChannel = {
  id: "c1", user_id: "u1", kind: "telegram", status: "active", publish_mode: "auto", is_public: true,
  media_approved_at: "2026-12-20T10:00:00Z", public_invite_url: "https://t.me/radartech_ofertas_1",
  post_times: TIMES, timezone: SP, max_posts_per_day: 10, min_interval_minutes: 30,
};

interface Item extends Claimed { offerCtx?: OfferContext | null; link?: { id: string; affiliate_url: string } | null }

function setup(opts: {
  channels?: QueueChannel[];
  queue?: Item[];
  recent?: string[];
  slotTaken?: boolean;
  sendResults?: Array<{ ok: true; messageId: string } | { ok: false; error: string }>;
}) {
  const queue = [...(opts.queue ?? [])];
  const finished: Array<[string, FinishPatch]> = [];
  const sent: Array<[string, string]> = [];
  const claims: string[] = [];
  const results = [...(opts.sendResults ?? [])];
  const byId = new Map(queue.map((q) => [q.id, q]));
  const db: SchedDb = {
    failStuck: async () => 0,
    listQueueChannels: async () => opts.channels ?? [channel],
    recentPublishedAt: async () => opts.recent ?? [],
    claimNext: async (_c, slot) => {
      claims.push(slot);
      if (opts.slotTaken) return null;
      return queue.shift() ?? null;
    },
    getOfferContext: async (offerId) => {
      const it = [...byId.values()].find((q) => q.offer_id === offerId);
      return it?.offerCtx === undefined ? { status: "approved", product_id: "p-" + offerId, current_price_cents: 9259, latest_available: true } : it.offerCtx;
    },
    getActiveLink: async () => ({ id: "l1", affiliate_url: LINK }),
    finish: async (id, patch) => void finished.push([id, patch]),
  };
  const send = async (chat: string, text: string) => {
    sent.push([chat, text]);
    return results.shift() ?? { ok: true as const, messageId: "42" };
  };
  return { db, send, finished, sent, claims };
}

const item = (id: string, over: Partial<Item> = {}): Item => ({
  id, offer_id: "o-" + id, content: content(), queued_price_cents: 9259, send_attempts: 0, ...over,
});
const AT_9H05 = () => new Date("2026-12-22T12:05:00Z"); // 09:05 em São Paulo

describe("runScheduler", () => {
  it("posta o primeiro da fila no horário e marca como publicada", async () => {
    const s = setup({ queue: [item("a"), item("b")] });
    const r = await runScheduler({ db: s.db, send: s.send, now: AT_9H05 });
    expect(r.channels[0]?.outcome).toBe("posted");
    expect(s.sent).toEqual([["@radartech_ofertas_1", content()]]);
    expect(s.finished).toEqual([["a", { status: "published", external_post_id: "42" }]]);
    expect(s.claims).toEqual(["2026-12-22T12:00:00.000Z"]); // o horário atendido vai ao banco, que impede repetição
  });

  it("fora de horário não faz nada", async () => {
    const s = setup({ queue: [item("a")] });
    const r = await runScheduler({ db: s.db, send: s.send, now: () => new Date("2026-12-22T13:40:00Z") });
    expect(r.channels[0]?.outcome).toBe("not_due");
    expect(s.sent).toHaveLength(0);
    expect(s.claims).toHaveLength(0);
  });

  it("não posta duas vezes no mesmo horário (banco devolve nada)", async () => {
    const s = setup({ queue: [item("a")], slotTaken: true });
    const r = await runScheduler({ db: s.db, send: s.send, now: AT_9H05 });
    expect(r.channels[0]?.outcome).toBe("nothing_to_post");
    expect(s.sent).toHaveLength(0);
  });

  it("fila vazia: nada a postar", async () => {
    const s = setup({ queue: [] });
    expect((await runScheduler({ db: s.db, send: s.send, now: AT_9H05 })).channels[0]?.outcome).toBe("nothing_to_post");
  });

  it("respeita limite diário e intervalo mínimo", async () => {
    const lim = setup({ queue: [item("a")], channels: [{ ...channel, max_posts_per_day: 2 }], recent: ["2026-12-21T20:00:00Z", "2026-12-22T01:00:00Z"] });
    expect((await runScheduler({ db: lim.db, send: lim.send, now: AT_9H05 })).channels[0]?.outcome).toBe("limit");
    const intv = setup({ queue: [item("a")], recent: ["2026-12-22T11:50:00Z"] });
    expect((await runScheduler({ db: intv.db, send: intv.send, now: AT_9H05 })).channels[0]?.outcome).toBe("interval");
    expect(lim.sent.length + intv.sent.length).toBe(0);
  });

  it("canal não elegível fica bloqueado e nada é enviado", async () => {
    for (const over of [{ status: "paused" }, { is_public: false }, { media_approved_at: null }, { publish_mode: "assisted" }, { kind: "whatsapp" }, { public_invite_url: "https://t.me/+abc" }]) {
      const s = setup({ queue: [item("a")], channels: [{ ...channel, ...over } as QueueChannel] });
      const r = await runScheduler({ db: s.db, send: s.send, now: AT_9H05 });
      expect(r.channels[0]?.outcome).toBe("blocked");
      expect(s.sent).toHaveLength(0);
    }
    expect(channelBlockReason(channel)).toBeNull();
  });

  it("cancela item com preço desatualizado e posta o próximo da fila", async () => {
    const s = setup({ queue: [item("velho", { queued_price_cents: 10000 }), item("novo")] });
    const r = await runScheduler({ db: s.db, send: s.send, now: AT_9H05 });
    expect(r.channels[0]?.outcome).toBe("posted");
    expect(r.channels[0]?.cancelled?.[0]?.reason).toMatch(/preço mudou de R\$ 100,00 para R\$ 92,59/);
    expect(s.finished.map(([id, p]) => [id, p.status])).toEqual([["velho", "cancelled"], ["novo", "published"]]);
    expect(s.sent).toHaveLength(1);
  });

  it("cancela oferta que saiu da aprovação ou ficou indisponível", async () => {
    const s = setup({
      queue: [
        item("a", { offerCtx: { status: "rejected", product_id: "p", current_price_cents: 9259, latest_available: true } }),
        item("b", { offerCtx: { status: "approved", product_id: "p", current_price_cents: 9259, latest_available: false } }),
      ],
    });
    const r = await runScheduler({ db: s.db, send: s.send, now: AT_9H05 });
    expect(r.channels[0]?.cancelled).toHaveLength(2);
    expect(r.channels[0]?.outcome).toBe("nothing_to_post");
    expect(s.sent).toHaveLength(0);
  });

  it("falha do Telegram devolve o item à fila; na 3ª tentativa vira falha", async () => {
    const s1 = setup({ queue: [item("a"), item("b")], sendResults: [{ ok: false, error: "Bad Request: chat not found" }] });
    const r1 = await runScheduler({ db: s1.db, send: s1.send, now: AT_9H05 });
    expect(r1.channels[0]?.outcome).toBe("send_failed");
    expect(s1.finished).toEqual([["a", { status: "scheduled", last_error: "O Telegram recusou o envio: Bad Request: chat not found", send_attempts: 1 }]]);
    expect(s1.sent).toHaveLength(1); // não tentou o "b": não queima a fila

    const s2 = setup({ queue: [item("a", { send_attempts: 2 })], sendResults: [{ ok: false, error: "x" }] });
    await runScheduler({ db: s2.db, send: s2.send, now: AT_9H05 });
    expect(s2.finished[0]?.[1]).toMatchObject({ status: "failed", send_attempts: 3 });
  });
});

describe("staleReason", () => {
  const ctx: OfferContext = { status: "queued", product_id: "p", current_price_cents: 9259, latest_available: null };
  it("item bom passa; sem aviso de publicidade ou com link trocado não", () => {
    expect(staleReason(item("a"), ctx, { affiliate_url: LINK })).toBeNull();
    expect(staleReason(item("a", { content: `x ${LINK}` }), ctx, { affiliate_url: LINK })).toMatch(/publicidade/);
    expect(staleReason(item("a"), ctx, { affiliate_url: "https://meli.la/OUTRO" })).toMatch(/link/);
    expect(staleReason(item("a", { queued_price_cents: null }), ctx, { affiliate_url: LINK })).toMatch(/enfileire de novo/);
  });
});
