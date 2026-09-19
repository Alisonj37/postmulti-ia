// Leitura do Search Console para a tela do Content Studio.
//
// O MCP tem as mesmas consultas (cf-shared/searchConsoleMcp.ts), mas por outra
// porta: lá quem autentica é o token MCP do agente, aqui é a sessão de quem
// está com o aplicativo aberto. As duas terminam no mesmo cf-shared/searchConsole.
//
// Conectar e desconectar são ações separadas: conectar exige o consentimento do
// Google e mora em /api/searchconsole-oauth.
//
// Rota: /api/search-console
//   POST { action: "list" }                                  -> { accounts: [...] }
//   POST { action: "performance", siteUrl, dimensions?, days? } -> { rows, totals, startDate, endDate }
//   POST { action: "disconnect", id }                        -> { ok, removed }

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList } from "../../cf-shared/kvStore";
import {
  SEARCH_CONSOLE_KEY,
  accessTokenFor,
  defaultDateRange,
  querySearchAnalytics,
  type SearchAnalyticsDimension,
  type SearchConsoleAccount,
} from "../../cf-shared/searchConsole";

interface Env extends AcessoEnv {
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};
const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

const DIMENSIONS: SearchAnalyticsDimension[] = ["date", "query", "page", "country", "device", "searchAppearance"];

/** O refresh token nunca sai daqui. */
const publicAccount = (account: SearchConsoleAccount) => ({
  id: account.id,
  siteUrl: account.siteUrl,
  label: account.label,
  connectedAt: account.connectedAt,
});

export const onRequest = async ({ request, env: envOriginal }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, envOriginal);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);

  const kv = kvDoPedido(envOriginal, identidade);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    siteUrl?: string;
    id?: string;
    dimensions?: string[];
    days?: number;
  };

  try {
    const accounts = await readList<SearchConsoleAccount>(kv, SEARCH_CONSOLE_KEY);

    if (body.action === "list") {
      return json({ accounts: accounts.map(publicAccount) });
    }

    if (body.action === "disconnect") {
      const id = String(body.id || "").trim();
      const remaining = accounts.filter((account) => account.id !== id);
      if (remaining.length === accounts.length) return json({ error: "Propriedade não encontrada." }, 404);
      await writeList(kv, SEARCH_CONSOLE_KEY, remaining);
      return json({ ok: true, removed: id, accounts: remaining.map(publicAccount) });
    }

    if (body.action === "performance") {
      const clientId = String(envOriginal.GOOGLE_OAUTH_CLIENT_ID || "").trim();
      const clientSecret = String(envOriginal.GOOGLE_OAUTH_CLIENT_SECRET || "").trim();
      if (!clientId || !clientSecret) {
        return json({ error: "A integração com o Google Search Console não está configurada nesta instalação." }, 503);
      }

      const wanted = String(body.siteUrl || "").trim();
      const account = wanted ? accounts.find((item) => item.siteUrl === wanted || item.id === wanted) : accounts[0];
      if (!account) return json({ error: "Conecte uma propriedade do Search Console antes de consultar." }, 400);

      const days = Math.min(Math.max(Number(body.days) || 28, 1), 180);
      const range = defaultDateRange(days);
      const dimensions = (Array.isArray(body.dimensions) ? body.dimensions : [])
        .map((value) => String(value))
        .filter((value): value is SearchAnalyticsDimension => (DIMENSIONS as string[]).includes(value));

      const accessToken = await accessTokenFor(clientId, clientSecret, account);
      const rows = await querySearchAnalytics(accessToken, {
        siteUrl: account.siteUrl,
        ...range,
        dimensions,
        rowLimit: 250,
      });
      const totals = rows.reduce(
        (acc, row) => ({ clicks: acc.clicks + row.clicks, impressions: acc.impressions + row.impressions }),
        { clicks: 0, impressions: 0 },
      );

      return json({
        siteUrl: account.siteUrl,
        ...range,
        dimensions,
        totals: { ...totals, ctr: totals.impressions ? totals.clicks / totals.impressions : 0 },
        rows,
      });
    }

    return json({ error: "action deve ser 'list', 'performance' ou 'disconnect'" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 400);
  }
};
