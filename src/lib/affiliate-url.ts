import { MARKETPLACES, type Marketplace } from "./marketplace";

/** Validação do link de afiliado colado pelo usuário. O link é guardado EXATAMENTE como veio (só remove espaços das pontas). */
const ALLOWED_HOSTS: Record<Marketplace, RegExp> = {
  mercadolivre: /(^|\.)(mercadolivre\.com\.br|mercadolibre\.com|mercadolivre\.com|meli\.la)$/i,
  // Domínios usados pelos links do programa da Shopee. Ajuste aqui se o gerador devolver outro domínio.
  shopee: /(^|\.)(shopee\.com\.br|shopee\.com|shope\.ee|shp\.ee)$/i,
};
const FORBIDDEN_SHORTENERS = /(^|\.)(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|cutt\.ly|rebrand\.ly|shorturl\.at|tiny\.cc|rb\.gy)$/i;

export type LinkCheck = { ok: true; url: string } | { ok: false; message: string };

export function checkAffiliateUrl(input: string, marketplace: Marketplace = "mercadolivre"): LinkCheck {
  const raw = input.trim();
  const info = MARKETPLACES[marketplace];
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, message: "Isso não parece um link. Cole o link completo, começando com https://." };
  }
  if (u.protocol !== "https:") return { ok: false, message: "O link precisa começar com https://." };
  if (FORBIDDEN_SHORTENERS.test(u.hostname)) {
    return { ok: false, message: `Encurtadores externos não são permitidos pelo programa. Use o link gerado pelo ${info.label}.` };
  }
  if (!ALLOWED_HOSTS[marketplace].test(u.hostname)) {
    return { ok: false, message: `Este produto é do ${info.label}: o link de afiliado deve ser gerado em ${info.generator} e colado sem alterar.` };
  }
  return { ok: true, url: raw };
}
