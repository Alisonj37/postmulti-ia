// Login com Facebook: monta a URL de autorização, troca o código pelas
// Páginas administradas, e grava as escolhidas como contas Meta — sem token
// nenhum passando pela mão do usuário.
//
// A troca acontece NO SERVIDOR porque exige o App Secret do app: mandá-lo ao
// navegador entregaria a chave mestra para qualquer um que abrisse o
// inspetor. O navegador só leva o código de autorização.
//
// Entre "exchange" (que já busca as Páginas) e "save" (que grava as
// escolhidas) existe um segundo em que o usuário está olhando a lista e
// decidindo — os tokens de Página ficam guardados nesse meio-tempo numa
// chave de KV própria, com validade curta (10 minutos) e nome opaco, nunca
// no navegador. Sem isso, teria que buscar a lista de novo (mais uma chamada
// à Meta) ou mandar os tokens de volta e para a frente pela tela.
//
// Rota: /api/meta-oauth
//   POST { action: "start", redirectUri }                    -> { url, state }
//   POST { action: "exchange", code, redirectUri }            -> { sessionKey, pages: [{pageId,pageName,hasInstagram,igUsername}] }
//   POST { action: "save", sessionKey, selections: [{pageId,label}] } -> { accounts: [...] }

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList, maskSecret, type KVNamespace } from "../../cf-shared/kvStore";
import {
  buildAuthorizeUrl,
  exchangeCodeForUserToken,
  exchangeForLongLivedToken,
  fetchManagedPages,
  type ManagedPage,
} from "../../cf-shared/metaOAuth";
import { KV_KEY as META_ACCOUNTS_KEY, type MetaAccount } from "./meta-accounts";
import { inscreverNoWebhook, type InscricaoNoWebhook } from "../../cf-shared/metaGraph";

interface KVNamespaceWithTtl extends KVNamespace {
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

interface Env extends AcessoEnv {
  PMIA_KV?: KVNamespaceWithTtl;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

async function getStoredKey(env: Env, name: string): Promise<string> {
  if (!env.PMIA_KV) return "";
  try {
    const blob = await env.PMIA_KV.get("api_keys");
    if (!blob) return "";
    return (JSON.parse(blob) as Record<string, string>)[name] || "";
  } catch {
    return "";
  }
}

const SESSION_TTL_SEC = 600; // 10 minutos — tempo de sobra para escolher as Páginas na tela.
const sessionKeyFor = (id: string) => `meta_oauth_session:${id}`;

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env: envOriginal } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, envOriginal);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);

  // As Páginas conectadas e o segredo do app são do cliente. Como as funções
  // deste arquivo recebem `env`, o escopo é aplicado uma vez, aqui.
  const env = { ...envOriginal, PMIA_KV: kvDoPedido(envOriginal, identidade) } as Env;
  if (!env.PMIA_KV) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    redirectUri?: string;
    code?: string;
    sessionKey?: string;
    selections?: { pageId: string; label?: string }[];
  };

  try {
    if (body.action === "start") {
      const appId = await getStoredKey(env, "meta_app_id");
      const state = crypto.randomUUID();
      const url = buildAuthorizeUrl({ appId, redirectUri: String(body.redirectUri || ""), state });
      return json({ url, state });
    }

    if (body.action === "exchange") {
      if (!body.code || !body.redirectUri) return json({ error: "code e redirectUri são obrigatórios" }, 400);
      const appId = await getStoredKey(env, "meta_app_id");
      const appSecret = await getStoredKey(env, "meta_app_secret");
      if (!appId || !appSecret) {
        return json({ error: "Cadastre o App ID e o App Secret da Meta em Configurações antes de conectar uma conta." }, 400);
      }

      const shortLived = await exchangeCodeForUserToken(appId, appSecret, body.code, body.redirectUri);
      const longLived = await exchangeForLongLivedToken(appId, appSecret, shortLived.accessToken);
      const pages = await fetchManagedPages(longLived.accessToken);

      if (pages.length === 0) {
        return json({ error: "Nenhuma Página foi autorizada nesse login — volte à tela de login da Meta e marque ao menos uma Página." }, 400);
      }

      const sessionKey = crypto.randomUUID();
      await env.PMIA_KV.put(sessionKeyFor(sessionKey), JSON.stringify(pages), { expirationTtl: SESSION_TTL_SEC });

      return json({
        sessionKey,
        pages: pages.map((p) => ({ pageId: p.pageId, pageName: p.pageName, hasInstagram: !!p.igUserId, igUsername: p.igUsername })),
      });
    }

    if (body.action === "save") {
      if (!body.sessionKey) return json({ error: "sessionKey é obrigatório" }, 400);
      const selections = Array.isArray(body.selections) ? body.selections : [];
      if (selections.length === 0) return json({ error: "Escolha ao menos uma Página." }, 400);

      const cached = await env.PMIA_KV.get(sessionKeyFor(body.sessionKey));
      if (!cached) {
        return json({ error: "Essa sessão de login expirou (10 minutos) — clique em Conectar conta de novo." }, 400);
      }
      const pages = JSON.parse(cached) as ManagedPage[];

      const existing = await readList<MetaAccount>(env.PMIA_KV, META_ACCOUNTS_KEY);
      const saved: MetaAccount[] = [];
      const missing: string[] = [];

      let next = existing;
      for (const sel of selections) {
        const page = pages.find((p) => p.pageId === sel.pageId);
        if (!page) {
          missing.push(sel.pageId);
          continue;
        }
        // Reconectar a MESMA Página atualiza o registro em vez de duplicá-lo.
        const already = next.find((a) => a.pageId === page.pageId);
        const account: MetaAccount = {
          id: already?.id || `meta-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          label: (sel.label || page.pageName).trim(),
          pageId: page.pageId,
          pageAccessToken: page.pageAccessToken,
          igUserId: page.igUserId,
        };
        next = [...next.filter((a) => a.id !== account.id), account];
        saved.push(account);
      }
      await writeList(env.PMIA_KV, META_ACCOUNTS_KEY, next);
      await env.PMIA_KV.delete(sessionKeyFor(body.sessionKey));

      // Cada Página com Instagram é inscrita no webhook. Sem isso, configurar o
      // webhook no painel da Meta não basta: os comentários daquela conta
      // simplesmente não chegam, e o "comentário vira DM" fica mudo sem erro.
      const webhook: Record<string, InscricaoNoWebhook> = {};
      for (const a of saved) {
        if (a.igUserId) webhook[a.pageId] = await inscreverNoWebhook(a.pageId, a.pageAccessToken);
      }

      return json({
        ok: true,
        webhook,
        saved: saved.length,
        accounts: saved.map((a) => ({ ...a, pageAccessToken: maskSecret(a.pageAccessToken) })),
        missing,
      });
    }

    return json({ error: "action deve ser 'start', 'exchange' ou 'save'" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 400);
  }
};
