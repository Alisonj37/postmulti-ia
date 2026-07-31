// Shared Meta (Facebook/Instagram) Graph API publish logic — used by both
import { explainGraphError } from "./graphErrors";
// functions/api/meta-publish.ts (REST) and the MCP tool in _middleware.ts.
// Independent from Zernio.

const GRAPH = "https://graph.facebook.com/v21.0";

export interface MetaPublishBody {
  pageId?: string;
  pageAccessToken?: string;
  /**
   * Token do Instagram, quando ele é diferente do da Página.
   *
   * O aplicativo tinha um campo só, e isso parte de uma premissa que nem sempre
   * vale: a de que o mesmo token serve para publicar na Página e na conta do
   * Instagram. Quando as duas vêm de apps ou permissões diferentes, um lado
   * funciona e o outro devolve "Invalid OAuth 2.0 Access Token" — e sem campo
   * separado não havia onde colocar o token que faltava. Vazio, cai no da Página.
   */
  igAccessToken?: string;
  igUserId?: string;
  message?: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  scheduledAt?: string; // ISO — Facebook only
  /** Nome da conta, só para a mensagem de erro dizer qual página reconectar. */
  label?: string;
}

async function graphPost(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(`${GRAPH}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok || data.error) {
    const err = data.error as { message?: string } | undefined;
    throw new Error(err?.message || `Graph API erro: ${res.status}`);
  }
  return data;
}

export async function publishFacebook(body: MetaPublishBody): Promise<Record<string, unknown>> {
  const { pageId, pageAccessToken, message, mediaUrl, mediaType, scheduledAt } = body;
  const params: Record<string, string> = { access_token: pageAccessToken! };
  if (message) params.message = message;

  if (scheduledAt) {
    const ts = Math.floor(new Date(scheduledAt).getTime() / 1000);
    const minTs = Math.floor(Date.now() / 1000) + 600; // Facebook requires >=10 min ahead
    if (ts < minTs) throw new Error("Facebook exige agendamento com pelo menos 10 minutos de antecedência.");
    params.published = "false";
    params.scheduled_publish_time = String(ts);
  }

  if (mediaUrl && mediaType === "video") {
    params.file_url = mediaUrl;
    if (message) params.description = message;
    delete params.message;
    return graphPost(`${pageId}/videos`, params);
  }
  if (mediaUrl) {
    params.url = mediaUrl;
    if (message) params.caption = message;
    delete params.message;
    return graphPost(`${pageId}/photos`, params);
  }
  return graphPost(`${pageId}/feed`, params);
}

async function waitForContainer(containerId: string, accessToken: string, maxAttempts = 30): Promise<void> {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(`${GRAPH}/${containerId}?fields=status_code&access_token=${encodeURIComponent(accessToken)}`);
    const data = (await res.json()) as { status_code?: string; error?: { message?: string } };
    if (data.error) throw new Error(data.error.message || "Erro ao verificar status da mídia");
    if (data.status_code === "FINISHED") return;
    if (data.status_code === "ERROR") throw new Error("O Instagram falhou ao processar a mídia.");
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("Tempo esgotado processando a mídia no Instagram.");
}

export async function publishInstagram(body: MetaPublishBody): Promise<Record<string, unknown>> {
  const { igUserId, message, mediaUrl, mediaType } = body;
  const igToken = body.igAccessToken || body.pageAccessToken;
  if (!mediaUrl) throw new Error("O Instagram exige uma imagem ou vídeo — não é possível publicar só texto.");

  const containerParams: Record<string, string> = { access_token: igToken! };
  if (message) containerParams.caption = message;
  if (mediaType === "video") {
    containerParams.video_url = mediaUrl;
    containerParams.media_type = "REELS";
  } else {
    containerParams.image_url = mediaUrl;
  }

  const container = await graphPost(`${igUserId}/media`, containerParams);
  const creationId = String(container.id);

  if (mediaType === "video") {
    await waitForContainer(creationId, igToken!);
  }

  return graphPost(`${igUserId}/media_publish`, { access_token: igToken!, creation_id: creationId });
}

/** Sends an Instagram DM via the Graph API (Instagram Messaging). Requires the
 * page's access token to carry the instagram_manage_messages permission —
 * granted automatically to users with a role on the Meta app while it's in
 * Development Mode, or after App Review once the app goes live. */
export async function sendInstagramDirectMessage(
  igUserId: string,
  recipientId: string,
  message: string,
  pageAccessToken: string
): Promise<Record<string, unknown>> {
  return graphPost(`${igUserId}/messages`, {
    recipient: JSON.stringify({ id: recipientId }),
    message: JSON.stringify({ text: message }),
    access_token: pageAccessToken,
  });
}

/** Publish to one or more Meta targets, isolating errors per-target. */
export async function publishToMetaTargets(
  body: MetaPublishBody,
  targets: ("facebook" | "instagram")[]
): Promise<{ results: Record<string, unknown>; errors: Record<string, string> }> {
  const results: Record<string, unknown> = {};
  const errors: Record<string, string> = {};

  if (targets.includes("facebook")) {
    if (!body.pageId) {
      errors.facebook = "pageId não configurado";
    } else {
      try {
        results.facebook = await publishFacebook(body);
      } catch (e) {
        // A mensagem crua do Meta não diz onde resolver; a traduzida diz.
        errors.facebook = explainGraphError(e, body.label || "esta página");
      }
    }
  }

  if (targets.includes("instagram")) {
    if (!body.igUserId) {
      errors.instagram = "igUserId não configurado";
    } else if (body.scheduledAt) {
      errors.instagram = "O Instagram não suporta agendamento nativo pela API. Publique manualmente na hora certa, ou use só o Facebook para agendar.";
    } else {
      try {
        results.instagram = await publishInstagram(body);
      } catch (e) {
        errors.instagram = explainGraphError(e, body.label || "esta conta");
      }
    }
  }

  return { results, errors };
}
