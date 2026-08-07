// Publishes a video directly to YouTube via the Data API v3 resumable upload
// protocol, using a client's own OAuth Client ID/Secret + refresh token (no
// Zernio involved). Native scheduling: privacyStatus "private" + publishAt
// makes YouTube itself auto-publish the video at that time.

import { refreshGoogleAccessToken } from "./googleAuth";

export interface YouTubeAccount {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export interface YouTubePublishParams {
  videoUrl: string; // a publicly fetchable URL (e.g. Cloudinary)
  title: string;
  description?: string;
  tags?: string[];
  privacyStatus?: "public" | "unlisted" | "private";
  scheduledAt?: string; // ISO — schedules via privacyStatus=private + publishAt
  categoryId?: string; // default "22" (People & Blogs)
}

// Keep in line with fetch-video.ts's cap — we pull the whole file into memory once.
const MAX_BYTES = 95 * 1024 * 1024;

export async function publishToYouTube(account: YouTubeAccount, params: YouTubePublishParams): Promise<{ videoId: string; url: string }> {
  if (!params.title?.trim()) throw new Error("Título do vídeo é obrigatório");

  const { accessToken } = await refreshGoogleAccessToken(account.clientId, account.clientSecret, account.refreshToken);

  let srcRes: Response;
  try {
    srcRes = await fetch(params.videoUrl);
  } catch (e) {
    throw new Error(`Não foi possível baixar o vídeo de origem: ${e instanceof Error ? e.message : "erro"}`);
  }
  if (!srcRes.ok) throw new Error(`Não foi possível baixar o vídeo de origem: ${srcRes.status}`);

  const contentType = srcRes.headers.get("content-type") || "video/mp4";
  const lenHeader = srcRes.headers.get("content-length");
  if (lenHeader && Number(lenHeader) > MAX_BYTES) {
    throw new Error("Vídeo muito grande para publicar no YouTube por aqui (máx ~95 MB).");
  }
  const videoBuf = await srcRes.arrayBuffer();
  if (videoBuf.byteLength > MAX_BYTES) {
    throw new Error("Vídeo muito grande para publicar no YouTube por aqui (máx ~95 MB).");
  }

  const status: Record<string, unknown> = {
    privacyStatus: params.scheduledAt ? "private" : params.privacyStatus || "public",
    selfDeclaredMadeForKids: false,
  };
  if (params.scheduledAt) {
    const ts = new Date(params.scheduledAt);
    if (Number.isNaN(ts.getTime())) throw new Error("Data de agendamento inválida");
    if (ts.getTime() < Date.now() + 5 * 60 * 1000) {
      throw new Error("Agende o vídeo do YouTube com pelo menos alguns minutos de antecedência.");
    }
    status.publishAt = ts.toISOString();
  }

  const metadata = {
    snippet: {
      title: params.title,
      description: params.description || "",
      tags: params.tags && params.tags.length > 0 ? params.tags : undefined,
      categoryId: params.categoryId || "22",
    },
    status,
  };

  // Step 1: initiate the resumable upload session.
  const initRes = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": contentType,
      "X-Upload-Content-Length": String(videoBuf.byteLength),
    },
    body: JSON.stringify(metadata),
  });
  if (!initRes.ok) {
    const errData = (await initRes.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errData.error?.message || `Erro ao iniciar upload no YouTube: ${initRes.status}`);
  }
  const uploadUrl = initRes.headers.get("location");
  if (!uploadUrl) throw new Error("O YouTube não retornou uma URL de upload.");

  // Step 2: upload the video bytes to the session URL.
  const uploadRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType, "Content-Length": String(videoBuf.byteLength) },
    body: videoBuf,
  });
  const uploadData = (await uploadRes.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!uploadRes.ok || !uploadData.id) {
    throw new Error(uploadData.error?.message || `Erro ao enviar vídeo ao YouTube: ${uploadRes.status}`);
  }

  return { videoId: uploadData.id, url: `https://www.youtube.com/watch?v=${uploadData.id}` };
}

// Limites reais e documentados do thumbnails.set: 2 MB e só JPEG/PNG. Passar
// disso devolve um 400 genérico do Google, então a checagem acontece aqui, onde
// dá para dizer o que fazer.
const THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;
const THUMBNAIL_TYPES = ["image/jpeg", "image/png"];

/**
 * Define a capa (thumbnail) de um vídeo já publicado.
 *
 * Usa o mesmo escopo `youtube.upload` do envio do vídeo — não é preciso
 * reautorizar o canal. O que a API exige além disso é que o canal tenha o
 * recurso de capa personalizada liberado (verificação por telefone); sem isso
 * ela responde 403 mesmo com o token perfeito, e é por isso que o erro abaixo
 * cita a verificação em vez de mandar o usuário mexer nos escopos.
 */
export async function setYouTubeThumbnail(account: YouTubeAccount, videoId: string, imageUrl: string): Promise<void> {
  const { accessToken } = await refreshGoogleAccessToken(account.clientId, account.clientSecret, account.refreshToken);

  let imgRes: Response;
  try {
    imgRes = await fetch(imageUrl);
  } catch (e) {
    throw new Error(`Não foi possível baixar a capa: ${e instanceof Error ? e.message : "erro"}`);
  }
  if (!imgRes.ok) throw new Error(`Não foi possível baixar a capa: ${imgRes.status}`);

  const contentType = (imgRes.headers.get("content-type") || "image/jpeg").split(";")[0].trim().toLowerCase();
  if (!THUMBNAIL_TYPES.includes(contentType)) {
    throw new Error(`A capa precisa ser JPEG ou PNG — esta é ${contentType}.`);
  }
  const bytes = await imgRes.arrayBuffer();
  if (bytes.byteLength > THUMBNAIL_MAX_BYTES) {
    throw new Error(`A capa tem ${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB — o YouTube aceita no máximo 2 MB.`);
  }

  const res = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": contentType },
      body: bytes,
    },
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    const detail = data.error?.message || `erro ${res.status}`;
    if (res.status === 403) {
      throw new Error(
        `${detail} — capa personalizada exige um canal verificado por telefone (youtube.com/verify). O vídeo foi publicado normalmente.`,
      );
    }
    throw new Error(detail);
  }
}
