/** Mesma regra do CHECK de `product_categories.slug` no banco. */
export const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** "Casa e decoração" -> "casa-e-decoracao". Retorna "" se não sobrar nenhum caractere válido. */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
