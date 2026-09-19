// As ferramentas do Search Console no MCP.
//
// Só leitura, e de propósito: o agente responde "o Google está indexando isto?"
// e "o que aparece e não recebe clique?" sem poder mexer em nada do lado do
// Google. A conexão é feita na tela (/api/searchconsole-oauth), fora daqui.

import { readList, type KVNamespace } from "./kvStore";
import {
  SEARCH_CONSOLE_KEY,
  accessTokenFor,
  defaultDateRange,
  listSearchConsoleProperties,
  querySearchAnalytics,
  type SearchAnalyticsDimension,
  type SearchConsoleAccount,
} from "./searchConsole";

interface SearchConsoleMcpEnv {
  PMIA_KV?: KVNamespace;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
}

const TOOL_NAMES = new Set(["list_search_console_sites", "get_search_console_performance"]);

const DIMENSIONS: SearchAnalyticsDimension[] = ["date", "query", "page", "country", "device", "searchAppearance"];

export const SEARCH_CONSOLE_MCP_TOOLS = [
  {
    name: "list_search_console_sites",
    description:
      "Lista as propriedades do Google Search Console conectadas a esta conta, com o nível de permissão de cada uma. Use para descobrir o site_url que as demais ferramentas do Search Console pedem; conectar uma propriedade nova é feito na tela de Configurações.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_search_console_performance",
    description:
      "Lê cliques, impressões, CTR e posição média de uma propriedade do Search Console — o dado real do Google, que diz se a página não está indexada, está indexada sem aparecer, ou aparece e ninguém clica. Agrupa por data, busca, página, país, dispositivo ou aparência; o Google consolida com alguns dias de atraso, então o período padrão termina três dias atrás.",
    inputSchema: {
      type: "object",
      properties: {
        site_url: { type: "string", description: "Propriedade via list_search_console_sites. Sem isso, usa a única conectada." },
        dimensions: {
          type: "array",
          items: { type: "string", enum: DIMENSIONS },
          description: "Como agrupar. Vazio devolve o total do período.",
        },
        days: { type: "number", description: "Tamanho da janela em dias (1 a 180, padrão 28)." },
        start_date: { type: "string", description: "AAAA-MM-DD; sobrepõe days quando vier junto com end_date." },
        end_date: { type: "string", description: "AAAA-MM-DD." },
        limit: { type: "number", description: "Máximo de linhas (1 a 1000, padrão 100)." },
      },
      additionalProperties: false,
    },
  },
] as const;

export function isSearchConsoleMcpTool(name: string): boolean {
  return TOOL_NAMES.has(name);
}

function kvOf(env: SearchConsoleMcpEnv): KVNamespace {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare.");
  return env.PMIA_KV;
}

function credentialsOf(env: SearchConsoleMcpEnv): { clientId: string; clientSecret: string } {
  const clientId = String(env.GOOGLE_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = String(env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    throw new Error(
      "A integração com o Google Search Console não está configurada nesta instalação — faltam GOOGLE_OAUTH_CLIENT_ID e GOOGLE_OAUTH_CLIENT_SECRET no Cloudflare.",
    );
  }
  return { clientId, clientSecret };
}

async function accountsOf(env: SearchConsoleMcpEnv): Promise<SearchConsoleAccount[]> {
  return readList<SearchConsoleAccount>(kvOf(env), SEARCH_CONSOLE_KEY);
}

async function accountFor(env: SearchConsoleMcpEnv, siteUrl: unknown): Promise<SearchConsoleAccount> {
  const accounts = await accountsOf(env);
  if (!accounts.length) {
    throw new Error("Nenhuma propriedade do Search Console conectada — conecte uma em Configurações antes de consultar.");
  }
  const wanted = String(siteUrl || "").trim();
  if (!wanted) {
    if (accounts.length === 1) return accounts[0];
    throw new Error(
      `Informe site_url: há ${accounts.length} propriedades conectadas (${accounts.map((account) => account.siteUrl).join(", ")}).`,
    );
  }
  const found = accounts.find((account) => account.siteUrl === wanted || account.id === wanted || account.label === wanted);
  if (!found) throw new Error(`Propriedade "${wanted}" não está conectada. Use list_search_console_sites para ver as disponíveis.`);
  return found;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

async function listSites(env: SearchConsoleMcpEnv): Promise<unknown> {
  const accounts = await accountsOf(env);
  if (!accounts.length) return { total: 0, sites: [], hint: "Conecte uma propriedade em Configurações → Google Search Console." };

  const { clientId, clientSecret } = credentialsOf(env);
  const sites = await Promise.all(
    accounts.map(async (account) => {
      try {
        const accessToken = await accessTokenFor(clientId, clientSecret, account);
        const properties = await listSearchConsoleProperties(accessToken);
        const match = properties.find((property) => property.siteUrl === account.siteUrl);
        return {
          id: account.id,
          siteUrl: account.siteUrl,
          label: account.label,
          connectedAt: account.connectedAt,
          permissionLevel: match?.permissionLevel || "desconhecido",
        };
      } catch (e) {
        // Uma conexão revogada no Google não pode derrubar a listagem inteira.
        return {
          id: account.id,
          siteUrl: account.siteUrl,
          label: account.label,
          connectedAt: account.connectedAt,
          error: e instanceof Error ? e.message : "Erro desconhecido",
        };
      }
    }),
  );
  return { total: sites.length, sites };
}

async function performance(env: SearchConsoleMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const account = await accountFor(env, args.site_url);
  const { clientId, clientSecret } = credentialsOf(env);

  const requestedDays = Number(args.days);
  const days = Math.min(Math.max(Number.isFinite(requestedDays) ? Math.trunc(requestedDays) : 28, 1), 180);
  const start = String(args.start_date || "").trim();
  const end = String(args.end_date || "").trim();
  if ((start && !ISO_DATE.test(start)) || (end && !ISO_DATE.test(end))) {
    throw new Error("start_date e end_date usam o formato AAAA-MM-DD.");
  }
  const range = start && end ? { startDate: start, endDate: end } : defaultDateRange(days);
  if (range.startDate > range.endDate) throw new Error("start_date não pode ser depois de end_date.");

  const dimensions = (Array.isArray(args.dimensions) ? args.dimensions : [])
    .map((value) => String(value))
    .filter((value): value is SearchAnalyticsDimension => (DIMENSIONS as string[]).includes(value));

  const requestedLimit = Number(args.limit);
  const rowLimit = Math.min(Math.max(Number.isFinite(requestedLimit) ? Math.trunc(requestedLimit) : 100, 1), 1000);

  const accessToken = await accessTokenFor(clientId, clientSecret, account);
  const rows = await querySearchAnalytics(accessToken, { siteUrl: account.siteUrl, ...range, dimensions, rowLimit });

  const totals = rows.reduce(
    (acc, row) => ({ clicks: acc.clicks + row.clicks, impressions: acc.impressions + row.impressions }),
    { clicks: 0, impressions: 0 },
  );

  return {
    siteUrl: account.siteUrl,
    ...range,
    dimensions,
    rowCount: rows.length,
    totals: {
      ...totals,
      ctr: totals.impressions ? Number((totals.clicks / totals.impressions).toFixed(4)) : 0,
    },
    rows: rows.map((row) => ({
      keys: row.keys,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: Number(row.ctr.toFixed(4)),
      position: Number(row.position.toFixed(2)),
    })),
  };
}

export async function executeSearchConsoleMcpTool(
  env: SearchConsoleMcpEnv,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "list_search_console_sites": return listSites(env);
    case "get_search_console_performance": return performance(env, args);
    default: throw new Error("Ferramenta do Search Console desconhecida: " + name);
  }
}
