import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/**
 * Cliente do navegador. Usa SOMENTE a chave publicável (pública por desenho); quem protege os
 * dados é o RLS do banco. A chave service_role nunca entra no frontend (não use prefixo VITE_).
 */
export function getSupabase(): SupabaseClient {
  if (client) return client;
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (!url || !key) throw new Error("CONFIG_AUSENTE");
  client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}
