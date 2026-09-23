// Publishes a video directly to YouTube via the Data API v3 resumable upload
// protocol, using a client's own OAuth Client ID/Secret + refresh token (no
// Zernio involved). Native scheduling: privacyStatus "private" + publishAt
// makes YouTube itself auto-publish the video at that time.

import { fetchWithTimeout, MEDIA_TIMEOUT_MS } from "./timeout";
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

type MetadadosDoVideo = Omit<YouTubePublishParams, "videoUrl">;

/** Título, descrição, privacidade e agendamento — iguais nos dois caminhos de envio. */
function montarMetadados(params: MetadadosDoVideo) {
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
  return {
    snippet: {
      title: params.title,
      description: params.description || "",
      tags: params.tags && params.tags.length > 0 ? params.tags : undefined,
      categoryId: params.categoryId || "22",
    },
    status,
  };
}

/**
 * O maior vídeo aceito no envio direto: o limite do próprio YouTube, 256 GB.
 * Não há teto nosso porque os bytes não passam por aqui.
 */
export const MAX_BYTES_ENVIO_DIRETO = 256 * 1024 ** 3;

export interface EnvioDiretoParams extends MetadadosDoVideo {
  /** MIME do arquivo, ex. "video/mp4". */
  contentType: string;
  /** Tamanho exato em bytes. */
  tamanho: number;
}

/**
 * Abre uma sessão de envio no YouTube para o NAVEGADOR mandar o vídeo.
 *
 * ─────────────── POR QUE O VÍDEO NÃO PASSA POR AQUI ───────────────
 *
 * `publishToYouTube` baixa o vídeo inteiro para a memória do Worker antes de
 * enviar, e por isso tem teto de ~95 MB — a memória do Worker é 128 MB. Um
 * vídeo de 10 minutos gravado no celular passa fácil de 200 MB. E, para ter o
 * link que ela baixa, o arquivo do aparelho precisava antes subir para o
 * armazenamento do Zernio — a publicação "sem Zernio" dependia do Zernio, e
 * era ali que o envio grande morria com "Failed to fetch".
 *
 * Aqui o servidor só faz o que exige segredo: renova o token e abre a sessão.
 * O endereço devolvido já carrega a autorização, e os bytes vão do aparelho
 * direto para o Google.
 *
 * `origem` é o domínio do aplicativo. O Google só aceita envio do navegador
 * (CORS) no endereço da sessão quando o pedido que a abriu declarou a origem.
 */
export async function iniciarEnvioDireto(
  account: YouTubeAccount,
  params: EnvioDiretoParams,
  origem: string,
): Promise<{ uploadUrl: string }> {
  if (!params.title?.trim()) throw new Error("Título do vídeo é obrigatório");
  if (!params.contentType?.startsWith("video/")) throw new Error("O arquivo precisa ser um vídeo.");
  if (!Number.isFinite(params.tamanho) || params.tamanho <= 0) throw new Error("Tamanho do vídeo inválido.");
  if (params.tamanho > MAX_BYTES_ENVIO_DIRETO) throw new Error("Vídeo maior que o limite do YouTube (256 GB).");

  const metadata = montarMetadados(params);
  const { accessToken } = await refreshGoogleAccessToken(account.clientId, account.clientSecret, account.refreshToken);

  const initRes = await fetchWithTimeout("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": params.contentType,
      "X-Upload-Content-Length": String(params.tamanho),
      Origin: origem,
    },
    body: JSON.stringify(metadata),
  });
  if (!initRes.ok) {
    const errData = (await initRes.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errData.error?.message || `Erro ao iniciar upload no YouTube: ${initRes.status}`);
  }
  const uploadUrl = initRes.headers.get("location");
  if (!uploadUrl) throw new Error("O YouTube não retornou uma URL de upload.");
  return { uploadUrl };
}

export async function publishToYouTube(account: YouTubeAccount, params: YouTubePublishParams): Promise<{ videoId: string; url: string }> {
  if (!params.title?.trim()) throw new Error("Título do vídeo é obrigatório");

  const { accessToken } = await refreshGoogleAccessToken(account.clientId, account.clientSecret, account.refreshToken);

  let srcRes: Response;
  try {
    srcRes = await fetchWithTimeout(params.videoUrl, {}, MEDIA_TIMEOUT_MS);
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

  const metadata = montarMetadados(params);

  // Step 1: initiate the resumable upload session.
  const initRes = await fetchWithTimeout("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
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
  const uploadRes = await fetchWithTimeout(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType, "Content-Length": String(videoBuf.byteLength) },
    body: videoBuf,
  }, MEDIA_TIMEOUT_MS);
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
    imgRes = await fetchWithTimeout(imageUrl, {}, MEDIA_TIMEOUT_MS);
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

  const res = await fetchWithTimeout(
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

// videos.delete e commentThreads.insert exigem o escopo `youtube.force-ssl`
// (ou o antigo `youtube`, mais amplo) — o `youtube.upload` usado só pra
// enviar vídeo não é suficiente. Refresh tokens gerados só com youtube.upload
// batem 403 aqui; a mensagem abaixo diz exatamente o que reautorizar, no
// mesmo padrão do aviso já existente em directAnalytics.ts pra youtube.readonly.
function insufficientScopeMessage(action: string, detail: string): string {
  return `${detail} — ${action} exige o escopo "https://www.googleapis.com/auth/youtube.force-ssl". Se o refresh token desta conta foi gerado só com youtube.upload, refaça a autorização incluindo também youtube.force-ssl.`;
}

export interface YouTubeChannelInfo {
  channelId: string;
  title: string;
  description: string;
  customUrl?: string;
  country?: string;
  defaultLanguage?: string;
  /** Palavras-chave do canal (brandingSettings.channel.keywords) — o mais perto que o YouTube tem de "hashtag de canal"; hashtag de verdade só existe em título/descrição de vídeo. */
  keywords: string[];
  thumbnailUrl?: string;
  subscriberCount?: string;
  viewCount?: string;
  videoCount?: string;
}

export interface YouTubeChannelUpdateParams {
  title?: string;
  description?: string;
  keywords?: string[];
}

interface YouTubeChannelsListResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      description?: string;
      customUrl?: string;
      country?: string;
      defaultLanguage?: string;
      thumbnails?: { default?: { url?: string }; high?: { url?: string } };
    };
    brandingSettings?: { channel?: { keywords?: string; country?: string } };
    statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string };
  }>;
  error?: { message?: string };
}

interface YouTubeChannelsUpdateResponse {
  id?: string;
  snippet?: { title?: string; description?: string; customUrl?: string; country?: string; defaultLanguage?: string; thumbnails?: { high?: { url?: string } } };
  brandingSettings?: { channel?: { keywords?: string } };
  error?: { message?: string };
}

/**
 * O campo de palavras-chave do canal é uma STRING só, no formato que o próprio
 * YouTube Studio usa: termos separados por espaço, frases com mais de uma
 * palavra entre aspas — ex.: `receitas "bolo de chocolate" veganas`. Isto
 * converte pro formato que a leitura devolve (lista) e pro formato que a
 * escrita espera (string), nos dois sentidos.
 */
function parseChannelKeywords(raw: string | undefined): string[] {
  if (!raw) return [];
  const matches = raw.match(/"[^"]*"|\S+/g) || [];
  return matches.map((m) => m.replace(/^"|"$/g, "")).filter(Boolean);
}

const CHANNEL_KEYWORDS_MAX = 500;

function formatChannelKeywords(keywords: string[]): string {
  const formatted = keywords
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => (k.includes(" ") ? `"${k.replace(/"/g, "")}"` : k))
    .join(" ");
  if (formatted.length > CHANNEL_KEYWORDS_MAX) {
    throw new Error(`As palavras-chave do canal somam ${formatted.length} caracteres — o YouTube aceita no máximo ${CHANNEL_KEYWORDS_MAX}.`);
  }
  return formatted;
}

function channelInfoFromListItem(item: NonNullable<YouTubeChannelsListResponse["items"]>[number]): YouTubeChannelInfo {
  const snippet = item.snippet || {};
  const branding = item.brandingSettings?.channel || {};
  const stats = item.statistics || {};
  return {
    channelId: item.id,
    title: snippet.title || "",
    description: snippet.description || "",
    customUrl: snippet.customUrl,
    country: snippet.country || branding.country,
    defaultLanguage: snippet.defaultLanguage,
    keywords: parseChannelKeywords(branding.keywords),
    thumbnailUrl: snippet.thumbnails?.high?.url || snippet.thumbnails?.default?.url,
    subscriberCount: stats.subscriberCount,
    viewCount: stats.viewCount,
    videoCount: stats.videoCount,
  };
}

/**
 * Lê descrição, palavras-chave, idioma/país e estatísticas do canal — o
 * "perfil" dele, não um vídeo específico. Não existe hashtag de canal na API
 * do YouTube: o que existe é este campo de palavras-chave, usado para busca.
 */
export async function getYouTubeChannelInfo(account: YouTubeAccount): Promise<YouTubeChannelInfo> {
  const { accessToken } = await refreshGoogleAccessToken(account.clientId, account.clientSecret, account.refreshToken);

  const res = await fetchWithTimeout("https://www.googleapis.com/youtube/v3/channels?part=snippet,brandingSettings,statistics&mine=true", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as YouTubeChannelsListResponse;
  if (!res.ok) {
    const detail = data.error?.message || `erro ${res.status}`;
    if (res.status === 403) throw new Error(insufficientScopeMessage("ler os dados do canal", detail));
    throw new Error(detail);
  }
  const channel = data.items?.[0];
  if (!channel) throw new Error("Canal não encontrado para esta conta.");
  return channelInfoFromListItem(channel);
}

/**
 * Reescreve título, descrição e/ou palavras-chave do canal (não de um vídeo).
 *
 * channels.update pede o objeto inteiro de cada `part` enviado — não só o
 * campo que mudou —, então esta função busca o snippet/brandingSettings
 * atuais primeiro e só troca os campos que vieram em `params`, preservando o
 * resto exatamente como estava (idioma, país, capa, etc.).
 */
export async function updateYouTubeChannelBranding(account: YouTubeAccount, params: YouTubeChannelUpdateParams): Promise<YouTubeChannelInfo> {
  if (params.title === undefined && params.description === undefined && params.keywords === undefined) {
    throw new Error("Informe ao menos um campo para atualizar: title, description ou keywords.");
  }
  if (params.title !== undefined && !params.title.trim()) {
    throw new Error("O título do canal não pode ficar vazio.");
  }

  const { accessToken } = await refreshGoogleAccessToken(account.clientId, account.clientSecret, account.refreshToken);

  const getRes = await fetchWithTimeout("https://www.googleapis.com/youtube/v3/channels?part=snippet,brandingSettings&mine=true", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const getData = (await getRes.json().catch(() => ({}))) as YouTubeChannelsListResponse;
  if (!getRes.ok) {
    const detail = getData.error?.message || `erro ${getRes.status}`;
    if (getRes.status === 403) throw new Error(insufficientScopeMessage("ler os dados do canal", detail));
    throw new Error(detail);
  }
  const channel = getData.items?.[0];
  if (!channel) throw new Error("Canal não encontrado para esta conta.");

  const snippet = { ...channel.snippet };
  if (params.title !== undefined) snippet.title = params.title.trim();
  if (params.description !== undefined) snippet.description = params.description;

  const brandingChannel: Record<string, unknown> = { ...(channel.brandingSettings?.channel || {}) };
  if (params.keywords !== undefined) brandingChannel.keywords = formatChannelKeywords(params.keywords);

  const body = {
    id: channel.id,
    snippet: {
      title: snippet.title,
      description: snippet.description,
      defaultLanguage: snippet.defaultLanguage,
      country: snippet.country,
    },
    brandingSettings: { channel: brandingChannel },
  };

  const putRes = await fetchWithTimeout("https://www.googleapis.com/youtube/v3/channels?part=snippet,brandingSettings", {
    method: "PUT",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify(body),
  });
  const putData = (await putRes.json().catch(() => ({}))) as YouTubeChannelsUpdateResponse;
  if (!putRes.ok || !putData.id) {
    const detail = putData.error?.message || `erro ${putRes.status}`;
    if (putRes.status === 403) throw new Error(insufficientScopeMessage("editar os dados do canal", detail));
    throw new Error(detail);
  }

  return channelInfoFromListItem({
    id: putData.id,
    snippet: putData.snippet,
    brandingSettings: putData.brandingSettings,
  });
}

/** Apaga definitivamente um vídeo já publicado no canal. Ação irreversível. */
export async function deleteYouTubeVideo(account: YouTubeAccount, videoId: string): Promise<void> {
  const { accessToken } = await refreshGoogleAccessToken(account.clientId, account.clientSecret, account.refreshToken);

  const res = await fetchWithTimeout(`https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(videoId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 204 || res.ok) return;

  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  const detail = data.error?.message || `erro ${res.status}`;
  if (res.status === 403) throw new Error(insufficientScopeMessage("apagar um vídeo", detail));
  if (res.status === 404) throw new Error(`Vídeo não encontrado (${videoId}) — já pode ter sido apagado.`);
  throw new Error(detail);
}

/**
 * Publica um comentário fixo no topo do vídeo (top-level, não resposta a outro
 * comentário). A API do YouTube não tem endpoint pra "fixar" (pin) um
 * comentário — isso só existe na interface do YouTube Studio. O comentário sai
 * postado normalmente; se quiser ele fixado, é um clique manual no Studio
 * (Comentários → ⋮ → Fixar comentário).
 */
export async function commentOnYouTubeVideo(account: YouTubeAccount, videoId: string, text: string): Promise<{ commentId: string }> {
  if (!text.trim()) throw new Error("O texto do comentário é obrigatório.");

  const { accessToken } = await refreshGoogleAccessToken(account.clientId, account.clientSecret, account.refreshToken);

  const res = await fetchWithTimeout("https://www.googleapis.com/youtube/v3/commentThreads?part=snippet", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({
      snippet: {
        videoId,
        topLevelComment: { snippet: { textOriginal: text } },
      },
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!res.ok || !data.id) {
    const detail = data.error?.message || `erro ${res.status}`;
    if (res.status === 403) throw new Error(insufficientScopeMessage("comentar num vídeo", detail));
    throw new Error(detail);
  }
  return { commentId: data.id };
}
