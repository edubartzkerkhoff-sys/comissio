export type ChannelKind = "telegram" | "whatsapp" | "instagram" | "facebook" | "site";
export type PublishMode = "auto" | "assisted";

export const CHANNEL_KINDS: ReadonlyArray<{ value: ChannelKind; label: string }> = [
  { value: "telegram", label: "Telegram" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "instagram", label: "Instagram" },
  { value: "facebook", label: "Facebook" },
  { value: "site", label: "Site próprio de ofertas" },
];

export function channelKindLabel(kind: string): string {
  return CHANNEL_KINDS.find((k) => k.value === kind)?.label ?? kind;
}

/** Hoje só o Telegram (Bot API) terá publicação automática; os demais são assistidos. */
export function supportsAutoPublish(kind: ChannelKind): boolean {
  return kind === "telegram";
}

/**
 * Espelha o trigger `enforce_channel_compliance` do banco: só se publica em canal
 * público e com mídia aprovada no programa de afiliados. O banco continua sendo a barreira final.
 */
export function channelEligibility(ch: { is_public: boolean; media_approved_at: string | null }): {
  eligible: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (!ch.media_approved_at) reasons.push("mídia ainda não marcada como aprovada no programa de afiliados");
  if (!ch.is_public) reasons.push("canal não é público/aberto");
  return { eligible: reasons.length === 0, reasons };
}
