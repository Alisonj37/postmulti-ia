// Google Search Console: de onde vem a única resposta confiável para "por que
// meu site não recebe tráfego do Google".
//
// O IndexNow já avisa Bing, Yandex, Seznam e Naver no instante da publicação,
// mas o Google não participa daquele protocolo — e, sem estes dados, não dá
// para distinguir as três causas que se parecem de fora: a página não está
// indexada, está indexada e não aparece, ou aparece e ninguém clica. São
// problemas diferentes, com conserto diferente.
//
// ======================== POR QUE O OAUTH É DA PLATAFORMA ========================
//
// O YouTube Direto é BYOK: cada cliente cria o próprio OAuth Client no Google
// Cloud e passa pelo OAuth Playground. Funciona, mas é um roteiro de dez passos
// numa tela que não é nossa, e ele precisa ser repetido por site.
//
// Aqui o Client ID/Secret são da plataforma e vivem em variável de ambiente do
// Cloudflare — NUNCA no blob "api_keys" do KV. O motivo é o kvDaConta: aquele
// blob é por conta, e só o dono herda as chaves globais. Guardar o segredo da
// plataforma lá o tornaria invisível para todo cliente que não fosse o dono.
//
// O que é do cliente e fica no KV DELE é o refresh token devolvido pelo
// consentimento — a credencial que dá acesso às propriedades dele, e só a elas.

import { refreshGoogleAccessToken } from "./googleAuth";

/**
 * Só leitura. A API tem escopo de escrita (enviar sitemap, pedir indexação),
 * e ele não é pedido aqui: nada no aplicativo precisa dele hoje, e um escopo
 * a mais é um consentimento a mais a explicar na tela do Google.
 */
export const SEARCH_CONSOLE_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";

const OAUTH_AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const OAUTH_TOKEN = "https://oauth2.googleapis.com/token";
const API = "https://searchconsole.googleapis.com/webmasters/v3";

/** As propriedades de um cliente, no KV da conta dele. */
export const SEARCH_CONSOLE_KEY = "search_console_accounts";

export interface SearchConsoleAccount {
  id: string;
  /** Propriedade como o Google a nomeia: "sc-domain:exemplo.com.br" ou "https://exemplo.com.br/". */
  siteUrl: string;
  label: string;
  refreshToken: string;
  connectedAt: string;
}

export interface AuthorizeParams {
  clientId: string;
  redirectUri: string;
  state: string;
}

export function buildSearchConsoleAuthUrl(params: AuthorizeParams): string {
  if (!params.clientId?.trim()) {
    throw new Error(
      "A integração com o Google Search Console não está configurada nesta instalação — falta GOOGLE_OAUTH_CLIENT_ID no Cloudflare.",
    );
  }
  if (!params.redirectUri?.trim()) throw new Error("redirectUri é obrigatório.");

  const query = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    response_type: "code",
    scope: SEARCH_CONSOLE_SCOPE,
    // Sem estes dois o Google devolve refresh token só na PRIMEIRA autorização
    // de cada conta; quem reconectasse depois receberia acesso que expira em uma
    // hora e nunca mais volta.
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: params.state,
  });
  return `${OAUTH_AUTHORIZE}?${query.toString()}`;
}

async function googleError(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as
    | { error?: { message?: string } | string; error_description?: string }
    | null;
  if (typeof data?.error === "string") return data.error_description || data.error;
  return data?.error?.message || data?.error_description || `${fallback} (HTTP ${response.status})`;
}

/** Troca o código do consentimento pelo refresh token que fica guardado. */
export async function exchangeSearchConsoleCode(
  clientId: string,
  clientSecret: string,
  code: string,
  redirectUri: string,
): Promise<{ refreshToken: string; accessToken: string }> {
  const response = await fetch(OAUTH_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!response.ok) throw new Error(await googleError(response, "O Google recusou a autorização"));

  const data = (await response.json()) as { refresh_token?: string; access_token?: string };
  if (!data.refresh_token) {
    throw new Error(
      "O Google não devolveu refresh token. Isso acontece quando a conta já havia autorizado o aplicativo antes: " +
        "remova o acesso em myaccount.google.com/permissions e conecte de novo.",
    );
  }
  return { refreshToken: data.refresh_token, accessToken: data.access_token || "" };
}

async function apiGet<T>(accessToken: string, path: string): Promise<T> {
  const response = await fetch(`${API}/${path}`, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new Error(await googleError(response, "O Search Console recusou a consulta"));
  return (await response.json()) as T;
}

export interface SearchConsoleProperty {
  siteUrl: string;
  permissionLevel: string;
}

export async function listSearchConsoleProperties(accessToken: string): Promise<SearchConsoleProperty[]> {
  const data = await apiGet<{ siteEntry?: { siteUrl?: string; permissionLevel?: string }[] }>(accessToken, "sites");
  return (data.siteEntry || [])
    .filter((entry) => entry.siteUrl)
    .map((entry) => ({ siteUrl: String(entry.siteUrl), permissionLevel: String(entry.permissionLevel || "") }));
}

export type SearchAnalyticsDimension = "date" | "query" | "page" | "country" | "device" | "searchAppearance";

export interface SearchAnalyticsRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface SearchAnalyticsQuery {
  siteUrl: string;
  startDate: string;
  endDate: string;
  dimensions?: SearchAnalyticsDimension[];
  rowLimit?: number;
}

export async function querySearchAnalytics(
  accessToken: string,
  query: SearchAnalyticsQuery,
): Promise<SearchAnalyticsRow[]> {
  const response = await fetch(
    `${API}/sites/${encodeURIComponent(query.siteUrl)}/searchAnalytics/query`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({
        startDate: query.startDate,
        endDate: query.endDate,
        dimensions: query.dimensions || [],
        rowLimit: Math.min(Math.max(query.rowLimit || 100, 1), 1000),
      }),
    },
  );
  if (!response.ok) throw new Error(await googleError(response, "O Search Console recusou a consulta"));

  const data = (await response.json()) as { rows?: SearchAnalyticsRow[] };
  return (data.rows || []).map((row) => ({
    keys: Array.isArray(row.keys) ? row.keys.map((key) => String(key)) : [],
    clicks: Number(row.clicks) || 0,
    impressions: Number(row.impressions) || 0,
    ctr: Number(row.ctr) || 0,
    position: Number(row.position) || 0,
  }));
}

/** O refresh token guardado vira um access token de vida curta na hora do uso. */
export async function accessTokenFor(
  clientId: string,
  clientSecret: string,
  account: SearchConsoleAccount,
): Promise<string> {
  const { accessToken } = await refreshGoogleAccessToken(clientId, clientSecret, account.refreshToken);
  return accessToken;
}

/**
 * O Search Console consolida os dados com atraso — os últimos dias vêm vazios
 * ou incompletos e passariam a impressão de queda de tráfego.
 */
export const DATA_DELAY_DAYS = 3;

export function defaultDateRange(days = 28, today = new Date()): { startDate: string; endDate: string } {
  const end = new Date(today.getTime() - DATA_DELAY_DAYS * 86400000);
  const start = new Date(end.getTime() - (Math.max(days, 1) - 1) * 86400000);
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  return { startDate: iso(start), endDate: iso(end) };
}
