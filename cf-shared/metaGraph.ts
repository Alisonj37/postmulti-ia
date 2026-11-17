// Shared Meta (Facebook/Instagram) Graph API publish logic — used by both
import { fetchWithTimeout } from "./timeout";

/** Vídeo é arquivo grande: baixar e enviar leva mais que uma chamada normal. */
const VIDEO_TIMEOUT_MS = 90_000;
import { explainGraphError, GraphError } from "./graphErrors";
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
  /**
   * Várias mídias no mesmo post — carrossel no Instagram, post de várias
   * fotos no Facebook. Quando presente e com mais de um item, tem prioridade
   * sobre `mediaUrl`/`mediaType`. Um item só se comporta como o campo único.
   */
  mediaUrls?: { url: string; type: "image" | "video" }[];
  scheduledAt?: string; // ISO — Facebook only
  /**
   * Formato do post. "feed" (padrão) mantém exatamente o comportamento
   * anterior a este campo existir; "story" usa os endpoints de Stories
   * (/photo_stories e /video_stories no Facebook, media_type=STORIES no
   * Instagram); "reel" hoje é tratado como vídeo de feed — no Instagram isso
   * já É um Reel (a Meta unificou vídeo de feed e Reels em media_type=REELS),
   * no Facebook publica como vídeo normal da Página.
   */
  postType?: MetaPostType;
  /** Nome da conta, só para a mensagem de erro dizer qual página reconectar. */
  label?: string;
}

export type MetaPostType = "feed" | "reel" | "story";

function cleanMediaHash(url: string): { url: string; hintedVideo: boolean } {
  const hintedVideo = /#(?:pmia-)?video$/i.test(url);
  return { url: url.replace(/#(?:pmia-)?video$/i, ""), hintedVideo };
}

async function graphPost(path: string, params: Record<string, string>, timeoutMs?: number): Promise<Record<string, unknown>> {
  const isVideoOrPublishCall =
    Boolean(params.file_url || params.video_url) ||
    path.endsWith("/videos") ||
    path.endsWith("/media_publish") ||
    path.endsWith("/photo_stories") ||
    path.endsWith("/video_stories");
  const effectiveTimeout = timeoutMs ?? (isVideoOrPublishCall ? VIDEO_TIMEOUT_MS : undefined);
  const res = await fetchWithTimeout(
    `${GRAPH}/${path}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params),
    },
    effectiveTimeout,
  );
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok || data.error) {
    const err = data.error as { message?: string; code?: number; error_user_msg?: string; error_user_title?: string } | undefined;
    const msg = err?.error_user_msg && err?.message && !err.message.includes(err.error_user_msg)
      ? `${err.message} (${err.error_user_msg})`
      : err?.message || err?.error_user_msg || `Graph API erro: ${res.status}`;
    throw new GraphError(msg, err?.code ?? 0);
  }
  return data;
}

// Limites reais e documentados das duas redes para Stories. Só o que a
// própria API/rede recusa entra aqui — nada de restrição inventada pelo
// PostMulti IA (ex.: publicar Story em Facebook E Instagram ao mesmo tempo é
// permitido, então não há checagem que impeça isso).
export const STORY_LIMITS = {
  /** Instagram: 1s a 60s por card de Story. O Facebook aceita até 120s. */
  maxVideoSeconds: { instagram: 60, facebook: 120 },
  /** Ambas recomendam 9:16; fora disso a rede adiciona bordas (não rejeita). */
  recommendedAspect: "9:16",
  maxImageBytes: 8 * 1024 * 1024,
  maxVideoBytes: 4 * 1024 * 1024 * 1024,
  imageContentTypes: ["image/jpeg", "image/jpg", "image/png", "image/webp"],
  videoContentTypes: ["video/mp4", "video/quicktime"],
};

/**
 * Confere o que dá pra conferir sem baixar o arquivo inteiro: que a URL
 * responde, que devolve mídia (e não a página HTML de login/interstitial que
 * links do Drive costumam devolver) e que o tamanho cabe no limite da rede.
 * Falha de rede aqui NÃO bloqueia a publicação — só a checagem que deu
 * resposta clara e negativa bloqueia, pra não inventar limitação onde a rede
 * não impõe nenhuma.
 */
export async function validateStoryMedia(
  rawUrl: string,
  type: "image" | "video",
): Promise<{ ok: boolean; reason?: string }> {
  const { url } = cleanMediaHash(rawUrl);
  if (url.startsWith("data:")) {
    const match = /^data:([^;,]+)?(?:;base64)?,(.*)$/i.exec(url);
    if (!match) return { ok: false, reason: "a imagem em base64 está em formato inválido." };
    const mime = (match[1] || "").toLowerCase().trim();
    if (mime && type === "image" && !STORY_LIMITS.imageContentTypes.includes(mime)) {
      return { ok: false, reason: `o Story aceita JPEG ou PNG; esta URL devolveu "${mime}".` };
    }
    const approxBytes = Math.floor((match[2].length * 3) / 4);
    const maxBytes = type === "image" ? STORY_LIMITS.maxImageBytes : STORY_LIMITS.maxVideoBytes;
    if (approxBytes > maxBytes) {
      return { ok: false, reason: `o arquivo tem ${(approxBytes / 1024 / 1024).toFixed(1)} MB e o limite para Story é ${(maxBytes / 1024 / 1024).toFixed(0)} MB.` };
    }
    return { ok: true };
  }

  let res: Response;
  try {
    res = await fetchWithTimeout(url, { method: "HEAD" }, 15_000);
  } catch {
    return { ok: true }; // sem resposta clara: deixa a Meta decidir
  }
  // Muitos CDNs, URLs assinadas e servidores de mídia recusam HEAD (405/501/403/400)
  // mas aceitam GET normalmente quando a Meta busca o arquivo.
  if (res.status === 405 || res.status === 501 || res.status === 403 || res.status === 400) {
    return { ok: true };
  }
  if (!res.ok) {
    return { ok: false, reason: `a URL da mídia respondeu ${res.status} — confirme que o link é público e direto para o arquivo.` };
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
  if (contentType.startsWith("text/html")) {
    return {
      ok: false,
      reason:
        "a URL devolveu uma página HTML em vez do arquivo de mídia (típico de link do Google Drive sem compartilhamento público). Use um link direto para o arquivo.",
    };
  }
  const isGenericBinary = contentType === "application/octet-stream" || contentType === "binary/octet-stream";
  if (contentType && !isGenericBinary && type === "image" && !STORY_LIMITS.imageContentTypes.includes(contentType)) {
    return { ok: false, reason: `o Story aceita JPEG ou PNG; esta URL devolveu "${contentType}".` };
  }
  if (contentType && !isGenericBinary && type === "video" && !STORY_LIMITS.videoContentTypes.includes(contentType)) {
    return { ok: false, reason: `o Story aceita MP4 ou MOV (H.264); esta URL devolveu "${contentType}".` };
  }

  const length = Number(res.headers.get("content-length") || 0);
  const maxBytes = type === "image" ? STORY_LIMITS.maxImageBytes : STORY_LIMITS.maxVideoBytes;
  if (length > maxBytes) {
    return { ok: false, reason: `o arquivo tem ${(length / 1024 / 1024).toFixed(1)} MB e o limite para Story é ${(maxBytes / 1024 / 1024).toFixed(0)} MB.` };
  }
  return { ok: true };
}

/**
 * Story de foto no Facebook: a foto é enviada como não publicada (não vira
 * post no feed) e o id resultante é promovido a Story.
 * Se a imagem vier como data URL (ex.: gerada por IA sem bucket R2), sobe os
 * bytes direto em multipart/form-data para /{pageId}/photos.
 */
async function publishFacebookPhotoStory(pageId: string, token: string, imageUrl: string): Promise<Record<string, unknown>> {
  let photo: Record<string, unknown>;
  if (imageUrl.startsWith("data:")) {
    const match = /^data:([^;,]+)?;base64,(.*)$/i.exec(imageUrl);
    if (!match) throw new Error("Imagem em base64 inválida para publicar no Story do Facebook.");
    const mime = match[1] || "image/png";
    const raw = atob(match[2]);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const form = new FormData();
    form.append("access_token", token);
    form.append("published", "false");
    form.append("source", new Blob([bytes.buffer as ArrayBuffer], { type: mime }), mime === "image/jpeg" ? "story.jpg" : "story.png");
    const res = await fetchWithTimeout(`${GRAPH}/${pageId}/photos`, { method: "POST", body: form }, VIDEO_TIMEOUT_MS);
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok || data.error) {
      const err = data.error as { message?: string; code?: number; error_user_msg?: string } | undefined;
      throw new GraphError(err?.error_user_msg || err?.message || `Graph API erro: ${res.status}`, err?.code ?? 0);
    }
    photo = data;
  } else {
    photo = await graphPost(`${pageId}/photos`, { access_token: token, url: imageUrl, published: "false" });
  }
  if (!photo.id) throw new Error("O Facebook não devolveu o ID da foto para publicar no Story.");
  return graphPost(`${pageId}/photo_stories`, { access_token: token, photo_id: String(photo.id) });
}

/**
 * Story de vídeo no Facebook: upload em 3 fases (start → transfer → finish).
 * O `/video_stories` não aceita uma URL remota como o `/videos` aceita, então
 * os bytes passam por aqui mesmo — por isso o limite de duração de Story
 * (≤120s) é o que mantém isso viável dentro de um Worker.
 */
async function publishFacebookVideoStory(pageId: string, token: string, videoUrl: string): Promise<Record<string, unknown>> {
  const start = await graphPost(`${pageId}/video_stories`, { access_token: token, upload_phase: "start" });
  const videoId = String(start.video_id || "");
  const uploadUrl = String(start.upload_url || "");
  if (!videoId || !uploadUrl) {
    throw new Error("O Facebook não devolveu a sessão de upload do Story (video_id/upload_url ausentes).");
  }

  const mediaRes = await fetchWithTimeout(videoUrl, {}, VIDEO_TIMEOUT_MS);
  if (!mediaRes.ok) throw new Error(`Não consegui baixar o vídeo do Story (${mediaRes.status}) em ${videoUrl}`);
  const bytes = new Uint8Array(await mediaRes.arrayBuffer());

  const transfer = await fetchWithTimeout(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${token}`,
      offset: "0",
      file_size: String(bytes.byteLength),
      "Content-Type": "application/octet-stream",
    },
    body: bytes,
  }, VIDEO_TIMEOUT_MS);
  if (!transfer.ok) {
    throw new Error(`Falha ao enviar o vídeo do Story para o Facebook (${transfer.status}): ${await transfer.text().catch(() => "")}`);
  }

  return graphPost(`${pageId}/video_stories`, { access_token: token, video_id: videoId, upload_phase: "finish" });
}

/** Story no Instagram: mesmo fluxo de container das outras mídias, com media_type=STORIES. */
async function publishInstagramStory(
  igUserId: string,
  token: string,
  mediaUrl: string,
  mediaType: "image" | "video",
): Promise<Record<string, unknown>> {
  const params: Record<string, string> = { access_token: token, media_type: "STORIES" };
  if (mediaType === "video") params.video_url = mediaUrl;
  else params.image_url = mediaUrl;

  const container = await graphPost(`${igUserId}/media`, params);
  const creationId = String(container.id);
  // Vídeo é processado de forma assíncrona; publicar antes de FINISHED falha.
  if (mediaType === "video") await waitForContainer(creationId, token);
  return graphPost(`${igUserId}/media_publish`, { access_token: token, creation_id: creationId });
}

/** Cada mídia vira um card de Story — publicados em ordem, um por vez. */
function storyItems(body: MetaPublishBody): { url: string; type: "image" | "video" }[] {
  const normalize = (item: { url: string; type: "image" | "video" }) => {
    const { url, hintedVideo } = cleanMediaHash(item.url);
    return { url, type: hintedVideo ? ("video" as const) : item.type };
  };
  if (body.mediaUrls && body.mediaUrls.length > 0) return body.mediaUrls.map(normalize);
  if (body.mediaUrl) {
    const { url, hintedVideo } = cleanMediaHash(body.mediaUrl);
    return [{ url, type: hintedVideo ? "video" : (body.mediaType ?? "image") }];
  }
  return [];
}

export async function publishFacebookStory(body: MetaPublishBody): Promise<Record<string, unknown>> {
  const { pageId, pageAccessToken } = body;
  const items = storyItems(body);
  if (items.length === 0) throw new Error("Um Story precisa de uma imagem ou vídeo — não existe Story só de texto.");

  const posts: Record<string, unknown>[] = [];
  for (const item of items) {
    const check = await validateStoryMedia(item.url, item.type);
    if (!check.ok) throw new Error(`Story do Facebook: ${check.reason}`);
    posts.push(
      item.type === "video"
        ? await publishFacebookVideoStory(pageId!, pageAccessToken!, item.url)
        : await publishFacebookPhotoStory(pageId!, pageAccessToken!, item.url),
    );
  }
  return posts.length === 1 ? posts[0] : { stories: posts };
}

export async function publishInstagramStories(body: MetaPublishBody): Promise<Record<string, unknown>> {
  const igToken = body.igAccessToken || body.pageAccessToken;
  const items = storyItems(body);
  if (items.length === 0) throw new Error("Um Story precisa de uma imagem ou vídeo — não existe Story só de texto.");

  const posts: Record<string, unknown>[] = [];
  for (const item of items) {
    const check = await validateStoryMedia(item.url, item.type);
    if (!check.ok) throw new Error(`Story do Instagram: ${check.reason}`);
    posts.push(await publishInstagramStory(body.igUserId!, igToken!, item.url, item.type));
  }
  return posts.length === 1 ? posts[0] : { stories: posts };
}

/** Adds calendar months without overflowing at the end of short months. */
function addUtcMonths(timestampSeconds: number, months: number): number {
  const date = new Date(timestampSeconds * 1000);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return Math.floor(date.getTime() / 1000);
}

export async function publishFacebook(body: MetaPublishBody): Promise<Record<string, unknown>> {
  if (body.postType === "story") return publishFacebookStory(body);

  const { pageId, pageAccessToken, message, scheduledAt } = body;
  // Um item na lista se comporta como o campo único de sempre — só a partir
  // de dois é que vira post de várias fotos.
  const items = body.mediaUrls && body.mediaUrls.length > 1 ? body.mediaUrls : undefined;
  const mediaUrl = items ? undefined : body.mediaUrl ?? body.mediaUrls?.[0]?.url;
  const mediaType = items ? undefined : body.mediaType ?? body.mediaUrls?.[0]?.type;

  const params: Record<string, string> = { access_token: pageAccessToken! };
  if (message) params.message = message;

  if (scheduledAt) {
    const ts = Math.floor(new Date(scheduledAt).getTime() / 1000);
    const nowTs = Math.floor(Date.now() / 1000);
    const isScheduledVideo = Boolean(!items && mediaUrl && mediaType === "video");
    if (!Number.isFinite(ts)) throw new Error("A data de agendamento do Facebook é inválida.");
    if (ts < nowTs + 600) throw new Error("Facebook exige agendamento com pelo menos 10 minutos de antecedência.");
    const maxTs = isScheduledVideo ? addUtcMonths(nowTs, 6) : nowTs + 30 * 24 * 60 * 60;
    if (ts > maxTs) {
      const limit = isScheduledVideo ? "vídeos com no máximo 6 meses" : "posts com no máximo 30 dias";
      throw new Error(`Facebook permite agendar ${limit} de antecedência.`);
    }
    params.published = "false";
    params.scheduled_publish_time = String(ts);
  }

  if (items) {
    // Post de várias fotos: o Facebook não aceita vídeo nesse fluxo (o
    // attached_media do /feed é só para fotos), então uma mistura ou vários
    // vídeos precisam de um post por vez em vez de tentar juntar tudo.
    if (items.some((m) => m.type === "video")) {
      throw new Error(
        "O Facebook não publica vários vídeos, nem uma mistura de fotos e vídeo, no mesmo post por aqui — envie um vídeo por vez, ou só fotos para publicar várias juntas.",
      );
    }
    const photoIds = await Promise.all(
      items.map(async (m) => {
        const photo = await graphPost(`${pageId}/photos`, {
          access_token: pageAccessToken!,
          url: m.url,
          published: "false",
          ...(scheduledAt ? { temporary: "true" } : {}),
        });
        if (!photo.id) throw new Error("O Facebook não devolveu o ID de uma das fotos do post.");
        return String(photo.id);
      }),
    );
    const feedParams: Record<string, string> = { ...params };
    if (scheduledAt) feedParams.unpublished_content_type = "SCHEDULED";
    photoIds.forEach((id, i) => { feedParams[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
    return graphPost(`${pageId}/feed`, feedParams);
  }

  if (scheduledAt && mediaUrl && mediaType !== "video") {
    const photo = await graphPost(`${pageId}/photos`, {
      access_token: pageAccessToken!,
      url: mediaUrl,
      published: "false",
      temporary: "true",
    });
    if (!photo.id) throw new Error("O Facebook não devolveu o ID da foto do post.");
    const feedParams: Record<string, string> = {
      ...params,
      unpublished_content_type: "SCHEDULED",
      "attached_media[0]": JSON.stringify({ media_fbid: String(photo.id) }),
    };
    return graphPost(`${pageId}/feed`, feedParams);
  }

  if (mediaUrl && mediaType === "video") {
    params.file_url = mediaUrl;
    if (message) params.description = message;
    delete params.message;
    if (scheduledAt) params.unpublished_content_type = "SCHEDULED";
    return graphPost(`${pageId}/videos`, params);
  }
  if (mediaUrl) {
    params.url = mediaUrl;
    if (message) params.caption = message;
    delete params.message;
    return graphPost(`${pageId}/photos`, params);
  }
  if (scheduledAt) params.unpublished_content_type = "SCHEDULED";
  return graphPost(`${pageId}/feed`, params);
}

async function waitForContainer(containerId: string, accessToken: string, maxAttempts = 45): Promise<void> {
  let transientFailures = 0;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await fetchWithTimeout(
        `${GRAPH}/${containerId}?fields=status_code&access_token=${encodeURIComponent(accessToken)}`,
        {},
        15_000,
      );
      const data = (await res.json()) as { status_code?: string; error?: { message?: string } };
      if (data.error) throw new Error(data.error.message || "Erro ao verificar status da mídia");
      if (data.status_code === "FINISHED" || data.status_code === "PUBLISHED") return;
      if (data.status_code === "ERROR" || data.status_code === "EXPIRED") {
        throw new Error("O Instagram falhou ao processar a mídia.");
      }
      transientFailures = 0;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("falhou ao processar") || msg.includes("Erro ao verificar status")) {
        throw err;
      }
      transientFailures++;
      if (transientFailures > 2) throw err;
    }
    const pollDelayMs = i < 6 ? 1200 : 2000;
    await new Promise((r) => setTimeout(r, pollDelayMs));
  }
  throw new Error("Tempo esgotado processando a mídia no Instagram.");
}

const CAROUSEL_MAX = 10;

export async function publishInstagram(body: MetaPublishBody): Promise<Record<string, unknown>> {
  if (body.postType === "story") return publishInstagramStories(body);
  const { igUserId, message } = body;
  const igToken = body.igAccessToken || body.pageAccessToken;
  const items = body.mediaUrls && body.mediaUrls.length > 1 ? body.mediaUrls : undefined;
  const mediaUrl = items ? undefined : body.mediaUrl ?? body.mediaUrls?.[0]?.url;
  const mediaType = items ? undefined : body.mediaType ?? body.mediaUrls?.[0]?.type;

  if (!items && !mediaUrl) throw new Error("O Instagram exige uma imagem ou vídeo — não é possível publicar só texto.");

  if (items) {
    if (items.length > CAROUSEL_MAX) {
      throw new Error(`O Instagram aceita no máximo ${CAROUSEL_MAX} itens num carrossel — remova ${items.length - CAROUSEL_MAX}.`);
    }
    // Cada item vira um container "filho": foto ou vídeo, sem legenda própria
    // (a legenda do carrossel é só a do container pai).
    const childIds = await Promise.all(
      items.map(async (m) => {
        const params: Record<string, string> = { access_token: igToken!, is_carousel_item: "true" };
        if (m.type === "video") {
          params.video_url = m.url;
          params.media_type = "VIDEO";
        } else {
          params.image_url = m.url;
        }
        const child = await graphPost(`${igUserId}/media`, params);
        return String(child.id);
      }),
    );

    const parentParams: Record<string, string> = {
      access_token: igToken!,
      media_type: "CAROUSEL",
      children: childIds.join(","),
    };
    if (message) parentParams.caption = message;
    const parent = await graphPost(`${igUserId}/media`, parentParams);
    const parentId = String(parent.id);
    await waitForContainer(parentId, igToken!);
    return graphPost(`${igUserId}/media_publish`, { access_token: igToken!, creation_id: parentId });
  }

  const containerParams: Record<string, string> = { access_token: igToken! };
  if (message) containerParams.caption = message;
  if (mediaType === "video") {
    containerParams.video_url = mediaUrl!;
    containerParams.media_type = "REELS";
  } else {
    containerParams.image_url = mediaUrl!;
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

/**
 * Responde em privado a quem comentou — o jeito que a Meta permite para o
 * "comentário vira DM".
 *
 * `sendInstagramDirectMessage` endereça a DM pelo id da PESSOA, e isso só é
 * aceito dentro das 24 horas depois de a própria pessoa ter mandado mensagem
 * para a conta. Quem acabou de comentar num post quase nunca mandou — então a
 * Meta recusava e a automação não entregava nada. A Resposta Privada endereça
 * pelo id do COMENTÁRIO: é aceita até 7 dias depois dele, uma vez por
 * comentário, sem a pessoa ter escrito antes.
 */
export async function sendInstagramPrivateReply(
  igUserId: string,
  commentId: string,
  message: string,
  pageAccessToken: string,
): Promise<Record<string, unknown>> {
  return graphPost(`${igUserId}/messages`, {
    recipient: JSON.stringify({ comment_id: commentId }),
    message: JSON.stringify({ text: message }),
    access_token: pageAccessToken,
  });
}

/**
 * Inscreve a Página no webhook do aplicativo.
 *
 * Configurar o webhook no painel da Meta NÃO basta: sem esta inscrição por
 * Página, nenhum evento de comentário daquela conta chega ao PostMulti IA, e a
 * automação fica esperando para sempre sem erro nenhum. Exige a permissão
 * `pages_manage_metadata`.
 */
export async function subscribePageToWebhooks(pageId: string, pageAccessToken: string): Promise<Record<string, unknown>> {
  return graphPost(`${pageId}/subscribed_apps`, {
    subscribed_fields: "feed",
    access_token: pageAccessToken,
  });
}

export interface InscricaoNoWebhook {
  ok: boolean;
  /** O motivo da Meta, em texto, quando não deu certo. */
  erro?: string;
}

/**
 * `subscribePageToWebhooks`, mas SEM LANÇAR.
 *
 * Quem chama é a hora de conectar a conta. Se a inscrição falhar — token sem
 * `pages_manage_metadata`, por exemplo —, a conta tem que ser salva mesmo
 * assim: publicar não depende de webhook. O erro volta para a tela dizer ao
 * dono por que o "comentário vira DM" não vai disparar.
 */
export async function inscreverNoWebhook(pageId: string | undefined, pageAccessToken: string | undefined): Promise<InscricaoNoWebhook> {
  if (!pageId || !pageAccessToken) return { ok: false, erro: "Conta sem Página ou sem token." };
  try {
    await subscribePageToWebhooks(pageId, pageAccessToken);
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : String(e) };
  }
}

/** Publish to one or more Meta targets, isolating errors per-target. */
export async function publishToMetaTargets(
  body: MetaPublishBody,
  targets: ("facebook" | "instagram")[]
): Promise<{ results: Record<string, unknown>; errors: Record<string, string> }> {
  const results: Record<string, unknown> = {};
  const errors: Record<string, string> = {};

  // Nenhuma das duas redes agenda Story pela API oficial (o
  // scheduled_publish_time do Facebook vale para post de feed, não para
  // /photo_stories nem /video_stories). Dizer isso na hora é melhor do que
  // publicar na hora errada — e o app NÃO converte o Story em post de feed
  // pra "dar um jeito".
  const storyScheduleError =
    body.postType === "story" && body.scheduledAt
      ? "Stories não podem ser agendados pela API oficial da Meta (nem Facebook nem Instagram) — publique agora, ou use o provedor Zernio, que mantém o agendamento na fila dele."
      : null;

  if (targets.includes("facebook")) {
    if (!body.pageId) {
      errors.facebook = "pageId não configurado";
    } else if (storyScheduleError) {
      errors.facebook = storyScheduleError;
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
    } else if (storyScheduleError) {
      errors.instagram = storyScheduleError;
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
