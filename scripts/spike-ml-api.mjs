#!/usr/bin/env node
/**
 * Spike da API PÚBLICA/OFICIAL do Mercado Livre (catálogo). Rode no SEU computador.
 *
 * Objetivo: descobrir, com poucas chamadas, o que a API oficial permite para o Comissio:
 *   1) obter token de aplicação (client_credentials)?
 *   2) buscar itens por termo?        (descoberta)
 *   3) ler preço/preço original/vendas de um item?  (histórico de preços)
 *   4) listar categorias e tendências?
 *
 * NÃO faz scraping, NÃO usa cookies/sessão, NÃO toca nas APIs de afiliados. São poucas requisições.
 * Nunca imprime token nem segredos. O resultado pode ser colado no chat sem risco.
 *
 * Uso:
 *   ML_APP_ID=xxxx ML_CLIENT_SECRET=yyyy node scripts/spike-ml-api.mjs [MLB_ITEM_ID] [termo_de_busca]
 *   (exemplo)  node scripts/spike-ml-api.mjs MLB1234567890 "fone bluetooth"
 *
 * Crie o app em https://developers.mercadolivre.com.br/ (Gerenciar aplicações) para obter App ID e Secret.
 * Sem credenciais, o script ainda testa os endpoints sem autenticação.
 */

const BASE = "https://api.mercadolibre.com";
const APP_ID = process.env.ML_APP_ID;
const SECRET = process.env.ML_CLIENT_SECRET;
const itemId = process.argv[2];
const term = process.argv[3] ?? "fone bluetooth";

const results = [];
const record = (name, ok, detail) => {
  results.push({ teste: name, resultado: ok ? "OK" : "FALHOU", detalhe: detail });
  console.log(`${ok ? "✔" : "✘"} ${name} — ${detail}`);
};

async function call(path, { token, method = "GET", body, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* corpo não-JSON */
  }
  return { status: res.status, json };
}

const has = (obj, key) => obj && obj[key] !== undefined && obj[key] !== null;
const msg = (j) => (j && (j.message || j.error || j.cause?.[0]?.description)) || "sem mensagem";

async function main() {
  console.log("Spike da API oficial do Mercado Livre — somente leitura, poucas chamadas\n");

  // 1) Token de aplicação
  let token;
  if (APP_ID && SECRET) {
    const form = new URLSearchParams({ grant_type: "client_credentials", client_id: APP_ID, client_secret: SECRET });
    const r = await call("/oauth/token", {
      method: "POST",
      body: form.toString(),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    if (r.status === 200 && r.json?.access_token) {
      token = r.json.access_token;
      record("Token de aplicação (client_credentials)", true, `HTTP 200, expira em ${r.json.expires_in ?? "?"}s`);
    } else {
      record("Token de aplicação (client_credentials)", false, `HTTP ${r.status}: ${msg(r.json)}`);
    }
  } else {
    console.log("(ML_APP_ID/ML_CLIENT_SECRET não definidos: testando só sem autenticação)\n");
  }

  // 2) Busca por termo — sem e com token
  for (const [label, tk] of [["sem token", undefined], ["com token", token]]) {
    if (label === "com token" && !tk) continue;
    const r = await call(`/sites/MLB/search?q=${encodeURIComponent(term)}&limit=3`, { token: tk });
    if (r.status === 200 && Array.isArray(r.json?.results)) {
      const first = r.json.results[0] ?? {};
      const campos = ["price", "original_price", "sold_quantity", "available_quantity", "permalink", "thumbnail"].filter((k) => has(first, k));
      record(`Busca "${term}" (${label})`, true, `HTTP 200, ${r.json.results.length} itens; campos no 1º item: ${campos.join(", ") || "nenhum"}`);
    } else {
      record(`Busca "${term}" (${label})`, false, `HTTP ${r.status}: ${msg(r.json)}`);
    }
  }

  // 3) Item específico
  if (itemId) {
    for (const [label, tk] of [["sem token", undefined], ["com token", token]]) {
      if (label === "com token" && !tk) continue;
      const r = await call(`/items/${encodeURIComponent(itemId)}`, { token: tk });
      if (r.status === 200) {
        const campos = ["price", "original_price", "base_price", "available_quantity", "sold_quantity", "permalink", "thumbnail", "category_id", "status"].filter((k) => has(r.json, k));
        record(`Item ${itemId} (${label})`, true, `HTTP 200; campos: ${campos.join(", ")}`);
      } else {
        record(`Item ${itemId} (${label})`, false, `HTTP ${r.status}: ${msg(r.json)}`);
      }
    }
  } else {
    console.log("(passe um ID de item como 1º argumento, ex.: MLB123..., para testar /items)\n");
  }

  // 4) Categorias e tendências
  const cats = await call("/sites/MLB/categories", { token });
  record("Categorias do site MLB", cats.status === 200, cats.status === 200 ? `HTTP 200, ${cats.json.length} categorias` : `HTTP ${cats.status}: ${msg(cats.json)}`);
  const trends = await call("/trends/MLB", { token });
  record("Tendências MLB (/trends/MLB)", trends.status === 200, trends.status === 200 ? `HTTP 200, ${Array.isArray(trends.json) ? trends.json.length : "?"} termos` : `HTTP ${trends.status}: ${msg(trends.json)}`);

  console.log("\n=== RESUMO (pode colar no chat; não contém segredos) ===");
  console.table(results);
}

main().catch((e) => {
  console.error("Erro inesperado:", e.message);
  process.exit(1);
});
