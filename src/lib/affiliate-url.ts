/** Validação do link de afiliado colado pelo usuário. O link é guardado EXATAMENTE como veio (só remove espaços das pontas). */
const ALLOWED_HOST = /(^|\.)(mercadolivre\.com\.br|mercadolibre\.com|mercadolivre\.com|meli\.la)$/i;
const FORBIDDEN_SHORTENERS = /(^|\.)(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|cutt\.ly|rebrand\.ly|shorturl\.at|tiny\.cc|rb\.gy)$/i;

export type LinkCheck = { ok: true; url: string } | { ok: false; message: string };

export function checkAffiliateUrl(input: string): LinkCheck {
  const raw = input.trim();
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, message: "Isso não parece um link. Cole o link completo, começando com https://." };
  }
  if (u.protocol !== "https:") return { ok: false, message: "O link precisa começar com https://." };
  if (FORBIDDEN_SHORTENERS.test(u.hostname)) {
    return { ok: false, message: "Encurtadores externos não são permitidos pelo programa. Use o link gerado pelo Mercado Livre." };
  }
  if (!ALLOWED_HOST.test(u.hostname)) {
    return { ok: false, message: "O link deve ser do Mercado Livre (mercadolivre.com.br ou meli.la), gerado no gerador oficial de links." };
  }
  return { ok: true, url: raw };
}
