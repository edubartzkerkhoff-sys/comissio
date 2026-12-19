import { describe, expect, it } from "vitest";
import { formatBRL } from "../src/lib/money";
import { SLUG_REGEX, slugify } from "../src/lib/slug";
import { DEFAULT_CATEGORIES } from "../src/lib/default-categories";
import { channelEligibility, channelKindLabel, supportsAutoPublish } from "../src/lib/channels";
import { friendlyError } from "../src/lib/errors";

describe("formatBRL", () => {
  it("formata centavos como real brasileiro", () => {
    // Intl usa espaço não separável entre "R$" e o número; normalizamos para comparar.
    const norm = (s: string) => s.replace(/\u00a0/g, " ");
    expect(norm(formatBRL(123456))).toBe("R$ 1.234,56");
    expect(norm(formatBRL(0))).toBe("R$ 0,00");
    expect(norm(formatBRL(5))).toBe("R$ 0,05");
  });
});

describe("slugify", () => {
  it("remove acentos e símbolos", () => {
    expect(slugify("Casa e decoração")).toBe("casa-e-decoracao");
    expect(slugify("  Eletrônicos!! ")).toBe("eletronicos");
    expect(slugify("Beleza & Saúde")).toBe("beleza-saude");
  });
  it("retorna vazio quando não sobra nada válido", () => {
    expect(slugify("###")).toBe("");
  });
});

describe("categorias iniciais", () => {
  it("são 12, únicas e cada slug respeita o CHECK do banco", () => {
    expect(DEFAULT_CATEGORIES).toHaveLength(12);
    const slugs = DEFAULT_CATEGORIES.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(12);
    for (const s of slugs) expect(s).toMatch(SLUG_REGEX);
  });
});

describe("channelEligibility (espelha o trigger do banco)", () => {
  it("apto só quando público E com mídia aprovada", () => {
    expect(channelEligibility({ is_public: true, media_approved_at: "2026-12-19T12:00:00Z" })).toEqual({
      eligible: true,
      reasons: [],
    });
  });
  it("bloqueia canal sem aprovação", () => {
    const r = channelEligibility({ is_public: true, media_approved_at: null });
    expect(r.eligible).toBe(false);
    expect(r.reasons.join(" ")).toMatch(/aprovada/);
  });
  it("bloqueia canal privado", () => {
    const r = channelEligibility({ is_public: false, media_approved_at: "2026-12-19T12:00:00Z" });
    expect(r.eligible).toBe(false);
    expect(r.reasons.join(" ")).toMatch(/público/);
  });
  it("lista os dois motivos quando faltam ambos", () => {
    expect(channelEligibility({ is_public: false, media_approved_at: null }).reasons).toHaveLength(2);
  });
  it("só o Telegram tem publicação automática", () => {
    expect(supportsAutoPublish("telegram")).toBe(true);
    for (const k of ["whatsapp", "instagram", "facebook", "site"] as const) expect(supportsAutoPublish(k)).toBe(false);
  });
  it("rótulos dos canais", () => {
    expect(channelKindLabel("telegram")).toBe("Telegram");
    expect(channelKindLabel("outro")).toBe("outro");
  });
});

describe("friendlyError", () => {
  it("traduz erros conhecidos", () => {
    expect(friendlyError({ message: "Invalid login credentials" })).toBe("E-mail ou senha incorretos.");
    expect(friendlyError({ code: "42P01", message: "x" })).toMatch(/migrations/);
    expect(friendlyError({ code: "42703", message: "x" })).toMatch(/migration 2/);
    expect(friendlyError({ code: "23505", message: "x" })).toMatch(/Já existe/);
    expect(friendlyError(new Error("CONFIG_AUSENTE"))).toMatch(/\.env/);
  });
  it("mantém a mensagem da regra de conformidade do banco (23514)", () => {
    expect(friendlyError({ code: "23514", message: "Canal não é público/aberto" })).toBe("Canal não é público/aberto");
  });
  it("não quebra com valores estranhos", () => {
    expect(friendlyError(undefined)).toBe("Ocorreu um erro inesperado.");
    expect(friendlyError("falhou")).toBe("falhou");
  });
});
