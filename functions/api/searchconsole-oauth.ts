// Conectar o Google Search Console clicando "Conectar", sem o cliente criar
// projeto no Google Cloud nem passar pelo OAuth Playground — o caminho que o
// YouTube Direto ainda exige.
//
// O Client ID/Secret são da plataforma e vêm do ambiente do Cloudflare. O que
// pertence ao cliente é o refresh token, e ele é gravado no KV da conta dele.
// Ver o cabeçalho de cf-shared/searchConsole.ts para por que o segredo não
// pode morar no blob "api_keys".
//
// A troca do código acontece NO SERVIDOR: ela exige o Client Secret, que não
// pode chegar ao navegador. O navegador só carrega o código de autorização.
//
// Entre "exchange" (que já lista as propriedades) e "save" (que grava as
// escolhidas) o usuário está olhando a lista e decidindo. O refresh token fica
// nesse meio-tempo numa chave de KV própria, com validade de 10 minutos e nome
// opaco — nunca no navegador.
//
// Rota: /api/searchconsole-oauth
//   POST { action: "start", redirectUri }                       -> { url, state }
//   POST { action: "exchange", code, redirectUri }              -> { sessionKey, properties: [{siteUrl, permissionLevel}] }
//   POST { action: "save", sessionKey, selections: [{siteUrl, label}] } -> { accounts: [...] }

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import {
  SEARCH_CONSOLE_KEY,
  buildSearchConsoleAuthUrl,
  exchangeSearchConsoleCode,
  listSearchConsoleProperties,
  type SearchConsoleAccount,
} from "../../cf-shared/searchConsole";

interface KVNamespaceWithTtl extends KVNamespace {
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

interface Env extends AcessoEnv {
  PMIA_KV?: KVNamespaceWithTtl;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

const SESSION_TTL_SEC = 600; // 10 minutos — tempo de sobra para escolher as propriedades na tela.
const sessionKeyFor = (id: string) => `search_console_oauth_session:${id}`;

/** Nunca devolve o refresh token para a tela: ele fica no servidor. */
function publicAccount(account: SearchConsoleAccount) {
  return { id: account.id, siteUrl: account.siteUrl, label: account.label, connectedAt: account.connectedAt };
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env: envOriginal } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, envOriginal);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);

  const env = { ...envOriginal, PMIA_KV: kvDoPedido(envOriginal, identidade) } as Env;
  if (!env.PMIA_KV) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const clientId = String(envOriginal.GOOGLE_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = String(envOriginal.GOOGLE_OAUTH_CLIENT_SECRET || "").trim();

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    redirectUri?: string;
    code?: string;
    sessionKey?: string;
    selections?: { siteUrl: string; label?: string }[];
  };

  try {
    if (body.action === "start") {
      if (!clientId || !clientSecret) {
        return json(
          { error: "A integração com o Google Search Console não está configurada nesta instalação — faltam GOOGLE_OAUTH_CLIENT_ID e GOOGLE_OAUTH_CLIENT_SECRET no Cloudflare." },
          503,
        );
      }
      const state = crypto.randomUUID();
      return json({ url: buildSearchConsoleAuthUrl({ clientId, redirectUri: String(body.redirectUri || ""), state }), state });
    }

    if (body.action === "exchange") {
      if (!body.code || !body.redirectUri) return json({ error: "code e redirectUri são obrigatórios" }, 400);
      if (!clientId || !clientSecret) {
        return json(
          { error: "A integração com o Google Search Console não está configurada nesta instalação — faltam GOOGLE_OAUTH_CLIENT_ID e GOOGLE_OAUTH_CLIENT_SECRET no Cloudflare." },
          503,
        );
      }

      const { refreshToken, accessToken } = await exchangeSearchConsoleCode(clientId, clientSecret, body.code, body.redirectUri);
      const properties = await listSearchConsoleProperties(accessToken);
      if (properties.length === 0) {
        return json(
          { error: "Essa conta Google não tem nenhuma propriedade no Search Console. Cadastre o site em search.google.com/search-console e conecte de novo." },
          400,
        );
      }

      const sessionKey = crypto.randomUUID();
      await env.PMIA_KV.put(sessionKeyFor(sessionKey), JSON.stringify({ refreshToken, properties }), {
        expirationTtl: SESSION_TTL_SEC,
      });
      return json({ sessionKey, properties });
    }

    if (body.action === "save") {
      if (!body.sessionKey) return json({ error: "sessionKey é obrigatório" }, 400);
      const selections = Array.isArray(body.selections) ? body.selections : [];
      if (selections.length === 0) return json({ error: "Escolha ao menos uma propriedade." }, 400);

      const cached = await env.PMIA_KV.get(sessionKeyFor(body.sessionKey));
      if (!cached) {
        return json({ error: "Essa sessão de login expirou (10 minutos) — clique em Conectar de novo." }, 400);
      }
      const session = JSON.parse(cached) as { refreshToken: string; properties: { siteUrl: string }[] };

      const existing = await readList<SearchConsoleAccount>(env.PMIA_KV, SEARCH_CONSOLE_KEY);
      const saved: SearchConsoleAccount[] = [];
      const missing: string[] = [];
      let next = existing;

      for (const selection of selections) {
        const property = session.properties.find((item) => item.siteUrl === selection.siteUrl);
        if (!property) {
          missing.push(selection.siteUrl);
          continue;
        }
        // Reconectar a MESMA propriedade atualiza o registro em vez de duplicá-lo.
        const already = next.find((account) => account.siteUrl === property.siteUrl);
        const account: SearchConsoleAccount = {
          id: already?.id || `gsc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          siteUrl: property.siteUrl,
          label: (selection.label || property.siteUrl).trim(),
          refreshToken: session.refreshToken,
          connectedAt: new Date().toISOString(),
        };
        next = [...next.filter((item) => item.id !== account.id), account];
        saved.push(account);
      }

      await writeList(env.PMIA_KV, SEARCH_CONSOLE_KEY, next);
      await env.PMIA_KV.delete(sessionKeyFor(body.sessionKey));
      return json({ ok: true, saved: saved.length, accounts: saved.map(publicAccount), missing });
    }

    return json({ error: "action deve ser 'start', 'exchange' ou 'save'" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 400);
  }
};
