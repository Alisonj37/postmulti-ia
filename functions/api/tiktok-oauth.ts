// O login do TikTok: monta a URL de autorização e troca o código pelos tokens.
//
// A troca acontece NO SERVIDOR porque exige o client_secret do app — mandá-lo
// ao navegador entregaria o app inteiro para qualquer um que abrisse o
// inspetor. O navegador só leva o código de autorização, que sozinho não vale
// nada sem o segredo.
//
// Rota: /api/tiktok-oauth
//   POST { action: "start", clientKey, redirectUri }   -> { url, state }
//   POST { action: "exchange", clientKey, clientSecret, code, redirectUri }
//                                                      -> { account, creator }

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import {
  TIKTOK_AUDIT_NOTICE,
  buildAuthorizeUrl,
  exchangeCode,
  fetchCreatorInfo,
  type TikTokAccount,
} from "../../cf-shared/tiktokApi";
import { TIKTOK_KV_KEY } from "./tiktok-accounts";

type Env = AcessoEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // A conta do TikTok que sair deste fluxo é do cliente que a conectou.
  const kv = kvDoPedido(env, identidade);
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    clientKey?: string;
    clientSecret?: string;
    code?: string;
    redirectUri?: string;
    label?: string;
  };

  try {
    if (body.action === "start") {
      // O state é gerado aqui e devolvido para a tela guardar e conferir na
      // volta — é o que impede alguém de forjar o retorno do login.
      const state = crypto.randomUUID();
      const url = buildAuthorizeUrl({
        clientKey: String(body.clientKey || ""),
        redirectUri: String(body.redirectUri || ""),
        state,
      });
      return json({ url, state });
    }

    if (body.action === "exchange") {
      if (!body.clientKey || !body.clientSecret || !body.code || !body.redirectUri) {
        return json({ error: "clientKey, clientSecret, code e redirectUri são obrigatórios" }, 400);
      }
      if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

      const tokens = await exchangeCode(body.clientKey, body.clientSecret, body.code, body.redirectUri);

      // Buscar o perfil já aqui serve para duas coisas: dar nome à conta na
      // tela, e provar na hora que a permissão de publicar realmente veio.
      let creator: Awaited<ReturnType<typeof fetchCreatorInfo>> | null = null;
      let creatorProblem: string | undefined;
      try {
        creator = await fetchCreatorInfo(tokens.accessToken);
      } catch (e) {
        creatorProblem = e instanceof Error ? e.message : "Não consegui ler os dados da conta.";
      }

      const accounts = await readList<TikTokAccount>(kv, TIKTOK_KV_KEY);
      // Reconectar a MESMA conta atualiza o registro em vez de duplicá-lo — o
      // open_id é o identificador estável do usuário dentro do app.
      const existing = accounts.find((a) => a.openId && a.openId === tokens.openId);
      const id = existing?.id || `tt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const account: TikTokAccount = {
        id,
        label: (body.label || creator?.nickname || existing?.label || "TikTok").trim(),
        clientKey: body.clientKey,
        clientSecret: body.clientSecret,
        refreshToken: tokens.refreshToken,
        openId: tokens.openId,
        displayName: creator?.nickname,
        avatarUrl: creator?.avatarUrl,
        refreshExpiresAt: tokens.refreshExpiresInSec
          ? new Date(Date.now() + tokens.refreshExpiresInSec * 1000).toISOString()
          : undefined,
      };

      await writeList(kv, TIKTOK_KV_KEY, [...accounts.filter((a) => a.id !== id), account]);

      return json({
        ok: true,
        // Sem credencial na resposta: a tela só precisa saber que deu certo.
        account: { id: account.id, label: account.label, displayName: account.displayName, avatarUrl: account.avatarUrl },
        creator: creator ? { nickname: creator.nickname, privacyOptions: creator.privacyOptions, maxVideoSeconds: creator.maxVideoSeconds } : null,
        creatorProblem,
        aviso: TIKTOK_AUDIT_NOTICE,
      });
    }

    return json({ error: "action deve ser 'start' ou 'exchange'" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 400);
  }
};
