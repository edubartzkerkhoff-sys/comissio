/** Extrai o ID do anúncio do Mercado Livre (ex.: MLB62320878) de um link ou texto. Devolve null se não houver. */
export function extractMlItemId(text: string): string | null {
  const m = /MLB-?(\d{6,})/i.exec(text);
  return m ? `MLB${m[1]}` : null;
}
