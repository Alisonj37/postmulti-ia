// Cloudflare replacement for the Supabase "instagram-carousel" edge function.
// Publishes an Instagram carousel via the Graph API, resolving credentials from
// the Zernio account. Route: /api/instagram-carousel

import { ZERNIO_BASE } from "../../cf-shared/zernio";
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { chaveZernio, FALTA_ZERNIO } from "../../cf-shared/chavesDaConta";

interface Env extends AcessoEnv {
  ZERNIO_API_KEY?: string;
  APP_PASSWORD?: string;
}

const IG_GRAPH = "https://graph.instagram.com/v21.0";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

function extractCredentials(account: Record<string, unknown>): { access_token: string; ig_user_id: string } {
  const creds = account.credentials as Record<string, unknown> | undefined;
  const access_token = (account.access_token || account.accessToken || account.token || creds?.access_token) as string;
  const ig_user_id = (account.instagram_user_id ||
    account.ig_user_id ||
    account.social_id ||
    account.platformUserId ||
    account._id) as string;
  if (!access_token) {
    throw new Error("Token de acesso do Instagram não encontrado. Reconecte a conta na página Contas Conectadas.");
  }
  return { access_token, ig_user_id };
}

async function getCredentials(apiKey: string, accountId: string) {
  const res = await fetch(`${ZERNIO_BASE}/accounts/${accountId}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (res.ok) return extractCredentials(await res.json());

  const listRes = await fetch(`${ZERNIO_BASE}/accounts`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!listRes.ok) throw new Error(`Falha ao buscar contas conectadas (${listRes.status}).`);
  const listData = await listRes.json();
  const accounts = listData.accounts || listData.data || (Array.isArray(listData) ? listData : []);
  const account = accounts.find((a: Record<string, unknown>) => a._id === accountId || a.id === accountId);
  if (!account) throw new Error(`Conta do Instagram (${accountId}) não encontrada. Reconecte a conta.`);
  return extractCredentials(account);
}

async function graphPost(igUserId: string, endpoint: string, body: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${IG_GRAPH}/${igUserId}/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(`Instagram Graph: ${data.error?.message || res.status}`);
  return data.id;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  const kv = kvDoPedido(env, identidade);
  // A conta do Instagram é de quem pediu, e a chave que a alcança também.
  const zernio = await chaveZernio(env, kv, identidade);
  if (!zernio) return json({ error: identidade.conta && !identidade.dono ? FALTA_ZERNIO : "ZERNIO_API_KEY não configurada no Cloudflare" }, 500);

  try {
    const body = (await request.json()) as {
      account_id?: string;
      image_urls?: string[];
      caption?: string;
      ig_user_id?: string;
      access_token?: string;
    };
    const { account_id, image_urls, caption } = body;

    let ig_user_id: string;
    let access_token: string;
    if (account_id) {
      const creds = await getCredentials(zernio, account_id);
      ig_user_id = creds.ig_user_id;
      access_token = creds.access_token;
    } else if (body.ig_user_id && body.access_token) {
      ig_user_id = body.ig_user_id;
      access_token = body.access_token;
    } else {
      return json({ error: "account_id é obrigatório" }, 400);
    }

    if (!image_urls || image_urls.length < 2) return json({ error: "Carrossel exige no mínimo 2 imagens" }, 400);
    if (image_urls.length > 10) return json({ error: "Carrossel suporta no máximo 10 imagens" }, 400);

    const childrenIds: string[] = [];
    for (const url of image_urls) {
      childrenIds.push(
        await graphPost(ig_user_id, "media", { image_url: url, is_carousel_item: true, access_token })
      );
    }
    const containerId = await graphPost(ig_user_id, "media", {
      media_type: "CAROUSEL",
      children: childrenIds.join(","),
      access_token,
      ...(caption ? { caption } : {}),
    });
    const publishedId = await graphPost(ig_user_id, "media_publish", {
      creation_id: containerId,
      access_token,
    });

    return json({ success: true, published_id: publishedId, container_id: containerId, children_ids: childrenIds, steps_completed: 3 });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
