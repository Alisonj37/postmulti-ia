// Publica um vídeo no TikTok pela API oficial, com a conta do próprio usuário.
//
// O token de acesso do TikTok dura 24 HORAS, então ele é renovado a cada
// publicação com o refresh token guardado. Guardar o token de acesso e usá-lo
// depois faria toda automação falhar no dia seguinte.
//
// Rota: /api/tiktok-publish
//   POST { accountId, videoUrl, title, privacy?, ... }  -> { publishId, status }
//   POST { accountId, publishId }                       -> consulta o andamento

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { contarPublicacao, recusaDePublicacao } from "../../cf-shared/travaDeLimite";
import { readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import {
  TIKTOK_AUDIT_NOTICE,
  fetchCreatorInfo,
  fetchPublishStatus,
  publishVideo,
  refreshAccessToken,
  type TikTokAccount,
  type TikTokPrivacy,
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

/**
 * Renova o acesso e guarda o refresh token novo.
 *
 * O TikTok devolve um refresh token a cada renovação. Não guardar o novo faz a
 * conta parar de funcionar quando o antigo vencer — e a falha apareceria
 * semanas depois, sem ninguém ligar uma coisa à outra.
 */
export async function accessTokenFor(kv: KVNamespace, account: TikTokAccount): Promise<string> {
  const tokens = await refreshAccessToken(account.clientKey, account.clientSecret, account.refreshToken);
  if (tokens.refreshToken && tokens.refreshToken !== account.refreshToken) {
    const todas = await readList<TikTokAccount>(kv, TIKTOK_KV_KEY);
    const atualizada: TikTokAccount = {
      ...account,
      refreshToken: tokens.refreshToken,
      refreshExpiresAt: tokens.refreshExpiresInSec
        ? new Date(Date.now() + tokens.refreshExpiresInSec * 1000).toISOString()
        : account.refreshExpiresAt,
    };
    await writeList(kv, TIKTOK_KV_KEY, [...todas.filter((a) => a.id !== account.id), atualizada]);
  }
  return tokens.accessToken;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // A publicação usa as contas e o histórico do cliente.
  const kv = kvDoPedido(env, identidade);
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const body = (await request.json().catch(() => ({}))) as {
    accountId?: string;
    videoUrl?: string;
    title?: string;
    privacy?: TikTokPrivacy;
    disableComment?: boolean;
    disableDuet?: boolean;
    disableStitch?: boolean;
    publishId?: string;
  };

  const accounts = await readList<TikTokAccount>(kv, TIKTOK_KV_KEY);
  const account = accounts.find((a) => a.id === body.accountId);
  if (!account) return json({ error: "Conta do TikTok não encontrada. Conecte a conta primeiro." }, 404);

  try {
    const accessToken = await accessTokenFor(kv, account);

    // ── Consulta de andamento de uma publicação já iniciada.
    if (body.publishId) {
      const status = await fetchPublishStatus(accessToken, body.publishId);
      return json({ ok: true, ...status });
    }

    if (!body.videoUrl?.trim()) return json({ error: "videoUrl é obrigatório" }, 400);
    if (!body.title?.trim()) return json({ error: "A legenda do vídeo é obrigatória" }, 400);

    // O TikTok exige consultar as opções da conta antes de postar; é daqui que
    // sai a lista de privacidades que ela realmente aceita.
    let privacyOptions: TikTokPrivacy[] = [];
    try {
      privacyOptions = (await fetchCreatorInfo(accessToken)).privacyOptions;
    } catch {
      // Seguir com a lista vazia é melhor do que travar: buildPostInfo então
      // respeita a escolha e, se o TikTok recusar, o erro dele chega inteiro.
    }

    const recusa = await recusaDePublicacao(kv, identidade, ["tiktok"]);
    if (recusa) return recusa;

    const { publishId, warnings } = await publishVideo(
      accessToken,
      body.videoUrl.trim(),
      {
        title: body.title,
        privacy: body.privacy,
        disableComment: body.disableComment,
        disableDuet: body.disableDuet,
        disableStitch: body.disableStitch,
      },
      privacyOptions,
    );

    await contarPublicacao(kv, identidade, ["tiktok"]);

    return json({
      ok: true,
      publishId,
      warnings,
      aviso: TIKTOK_AUDIT_NOTICE,
      note: "O TikTok processa o vídeo depois do envio. Consulte o andamento com publishId.",
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 400);
  }
};
