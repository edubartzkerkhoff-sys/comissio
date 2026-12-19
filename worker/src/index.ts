import { runCycle } from "../../src/lib/automation/run";
import { scoreDue } from "../../src/lib/automation/score";
import { createMlClient } from "../../src/lib/connectors/ml-client";
import { createSupabaseDb } from "./supabase-db";

interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  ML_APP_ID?: string;
  ML_CLIENT_SECRET?: string;
}

// Tipos mínimos do runtime do Cloudflare (evita depender de pacotes de tipos extras).
interface ScheduledEvent { cron: string }
interface Ctx { waitUntil(p: Promise<unknown>): void }

/** O cron das 10:00 UTC (07:00 em Brasília) também descobre candidatos; o das 22:00 UTC só atualiza preços e avalia. */
const DISCOVER_CRON = "0 10 * * *";

async function run(env: Env, cron: string): Promise<unknown> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no worker.");
  const db = createSupabaseDb(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  if (!env.ML_APP_ID || !env.ML_CLIENT_SECRET) {
    // Sem credenciais do Mercado Livre só dá para avaliar o que já tem histórico.
    const score = await scoreDue(db);
    await db.logRun({ userId: null, action: "worker.cycle", summary: { ok: true, mlCredentials: false, score } });
    return { mlCredentials: false, score };
  }
  const ml = createMlClient({ appId: env.ML_APP_ID, clientSecret: env.ML_CLIENT_SECRET });
  return runCycle(db, ml, { discover: cron === DISCOVER_CRON });
}

export default {
  async scheduled(event: ScheduledEvent, env: Env, ctx: Ctx): Promise<void> {
    ctx.waitUntil(
      run(env, event.cron).catch((e: unknown) => {
        // nunca imprime segredos: só a mensagem do erro
        console.error("worker falhou:", e instanceof Error ? e.message : "erro desconhecido");
      }),
    );
  },
  async fetch(): Promise<Response> {
    return new Response("comissio-worker ativo", { status: 200 });
  },
};
