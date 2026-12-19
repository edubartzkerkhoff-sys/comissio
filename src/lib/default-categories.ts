import { slugify } from "./slug";

/** Categorias iniciais definidas no escopo do projeto. O usuário escolhe quando criá-las. */
const NAMES = [
  "Eletrônicos",
  "Informática",
  "Celulares",
  "Eletrodomésticos",
  "Casa e decoração",
  "Ferramentas",
  "Moda",
  "Beleza",
  "Esportes",
  "Brinquedos",
  "Acessórios",
  "Automotivo",
] as const;

export const DEFAULT_CATEGORIES: ReadonlyArray<{ name: string; slug: string }> = NAMES.map((name) => ({
  name,
  slug: slugify(name),
}));
