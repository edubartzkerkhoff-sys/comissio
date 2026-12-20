import { describe, expect, it } from "vitest";
import { publishOffer, telegramChatFromUrl, type ChannelRow, type Db } from "../supabase/functions/telegram-publish/logic";

const LINK = "https://meli.la/17nAerE";
const TEXT = `🔥 Power Bank\n💰 R$ 92,59\n👉 ${LINK}\n\nPublicidade: link de afiliado. Preço e disponibilidade podem mudar.`;
const NOW = new Date("2026-12-20T15:00:00Z");

const channel: ChannelRow = {
  id: "c1", kind: "telegram", status: "active", publish_mode: "auto", is_public: true,
  media_approved_at: "2026-12-20T10:00:00Z", public_invite_url: "https://t.me/AchadosTechBR",
};

function fake(over: Partial<{ channel: ChannelRow | null; offerStatus: string; link: { id: string; affiliate_url: string } | null; recent: string[]; insertError: unknown; sendOk: boolean }> = {}) {
  const calls = { inserted: [] as unknown[], finished: [] as unknown[], sent: [] as Array<[string, string]> };
  const db: Db = {
    getChannel: async () => (over.channel === undefined ? channel : over.channel),
    getChannelSettings: async () => null,
    getOffer: async () => ({ id: "o1", status: over.offerStatus ?? "approved", product_id: "p1" }),
    getActiveLink: async () => (over.link === undefined ? { id: "l1", affiliate_url: LINK } : over.link),
    recentPublishedAt: async () => over.recent ?? [],
    insertPublishing: async (row) => {
      if (over.insertError) throw over.insertError;
      calls.inserted.push(row);
      return { id: "pub1" };
    },
    finish: async (id, patch) => void calls.finished.push([id, patch]),
  };
  const send = async (chat: string, text: string) => {
    calls.sent.push([chat, text]);
    return over.sendOk === false ? { ok: false as const, error: "Bad Request: chat not found" } : { ok: true as const, messageId: "42" };
  };
  return { deps: { db, send, now: () => NOW }, calls };
}
const input = { offerId: "o1", channelId: "c1", content: TEXT };

describe("telegramChatFromUrl", () => {
  it("aceita só canal público com nome", () => {
    expect(telegramChatFromUrl("https://t.me/AchadosTechBR")).toBe("@AchadosTechBR");
    expect(telegramChatFromUrl("https://t.me/AchadosTechBR/")).toBe("@AchadosTechBR");
    expect(telegramChatFromUrl("https://t.me/+abcDEF123")).toBeNull();
    expect(telegramChatFromUrl("https://t.me/joinchat/abc")).toBeNull();
    expect(telegramChatFromUrl("http://t.me/Canal123")).toBeNull();
    expect(telegramChatFromUrl(null)).toBeNull();
  });
});

describe("publishOffer", () => {
  it("publica, registra e devolve o id da mensagem", async () => {
    const { deps, calls } = fake();
    const r = await publishOffer(deps, input);
    expect(r).toEqual({ ok: true, publicationId: "pub1", messageId: "42" });
    expect(calls.sent).toEqual([["@AchadosTechBR", TEXT]]);
    expect(calls.finished[0]).toEqual(["pub1", { status: "published", external_post_id: "42" }]);
  });
  it.each([
    ["canal assistido", { channel: { ...channel, publish_mode: "assisted" } }, /assistido/],
    ["canal pausado", { channel: { ...channel, status: "paused" } }, /pausado/],
    ["sem mídia aprovada", { channel: { ...channel, media_approved_at: null } }, /mídia aprovada/],
    ["canal não público", { channel: { ...channel, is_public: false } }, /não é público/],
    ["convite privado", { channel: { ...channel, public_invite_url: "https://t.me/+abc123XYZ" } }, /link público/],
    ["canal de outro tipo", { channel: { ...channel, kind: "whatsapp" } }, /não é do Telegram/],
    ["oferta não aprovada", { offerStatus: "pending_approval" }, /aprovada/],
    ["sem link ativo", { link: null }, /link de afiliado ativo/],
  ])("bloqueia: %s", async (_n, over, msg) => {
    const { deps, calls } = fake(over as never);
    const r = await publishOffer(deps, input);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toMatch(msg);
    expect(calls.sent).toHaveLength(0);
    expect(calls.inserted).toHaveLength(0);
  });
  it("exige o link exato e o aviso de publicidade no texto", async () => {
    const a = await publishOffer(fake().deps, { ...input, content: TEXT.replace(LINK, "https://meli.la/outro") });
    expect((a as { error: string }).error).toMatch(/exatamente/);
    const b = await publishOffer(fake().deps, { ...input, content: `🔥 Power Bank\n👉 ${LINK}` });
    expect((b as { error: string }).error).toMatch(/publicidade/i);
  });
  it("recusa texto acima de 4096 caracteres", async () => {
    const r = await publishOffer(fake().deps, { ...input, content: TEXT + "x".repeat(4100) });
    expect((r as { error: string }).error).toMatch(/4096/);
  });
  it("respeita intervalo mínimo e limite diário", async () => {
    const tenMinAgo = new Date(NOW.getTime() - 10 * 60_000).toISOString();
    const r1 = await publishOffer(fake({ recent: [tenMinAgo] }).deps, input);
    expect((r1 as { error: string; status: number }).error).toMatch(/Espere 20 min/);
    expect((r1 as { status: number }).status).toBe(429);
    const many = Array.from({ length: 10 }, (_, i) => new Date(NOW.getTime() - (60 + i * 60) * 60_000).toISOString());
    const r2 = await publishOffer(fake({ recent: many }).deps, input);
    expect((r2 as { error: string }).error).toMatch(/Limite de 10/);
    const ok = await publishOffer(fake({ recent: [new Date(NOW.getTime() - 45 * 60_000).toISOString()] }).deps, input);
    expect(ok.ok).toBe(true);
  });
  it("não envia de novo uma oferta já publicada no canal", async () => {
    const { deps, calls } = fake({ insertError: { code: "23505" } });
    const r = await publishOffer(deps, input);
    expect((r as { status: number }).status).toBe(409);
    expect(calls.sent).toHaveLength(0);
  });
  it("registra a falha do Telegram sem marcar como publicada", async () => {
    const { deps, calls } = fake({ sendOk: false });
    const r = await publishOffer(deps, input);
    expect(r.ok).toBe(false);
    expect((r as { status: number }).status).toBe(502);
    expect(calls.finished[0]).toEqual(["pub1", { status: "failed", last_error: "Bad Request: chat not found" }]);
  });
});
