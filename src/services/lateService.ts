import { apiFetch } from "@/lib/apiClient";
import { enviarEmPartes, SemArmazenamentoDoApp } from "@/lib/envioEmPartes";
import { resolveFileMime } from "@/lib/tipoDeMidia";
import { logUserActivity } from "@/services/activityLogService";
import { looksLikeVideoUrl } from "../../cf-shared/postTypeInference";

// Backend now runs on Cloudflare (same origin), not Supabase.
const API_BASE = "/api";

/** Cache de arquivos já enviados ou em envio para nunca subir o mesmo vídeo duas vezes. */
const uploadedFileUrls = new WeakMap<File, string>();
const inFlightFileUploads = new WeakMap<File, Promise<string>>();

/** Remove âncoras internas (#video / #pmia-video) e resolve caminhos relativos (/media/...) antes de enviar a URL para APIs externas. */
export function cleanExternalMediaUrl(url: string): string {
  const cleaned = url.replace(/#(?:pmia-)?video$/i, "");
  if (cleaned.startsWith("/") && typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}${cleaned}`;
  }
  return cleaned;
}

/** Converte data URL (ex.: imagem gerada por IA ou SocialCard) em File e hospeda via uploadMedia. */
async function ensureHostedMediaUrl(url: string): Promise<string> {
  if (!url.startsWith("data:")) return cleanExternalMediaUrl(url);
  const match = /^data:([^;,]+)?;base64,(.+)$/i.exec(url);
  if (!match) return url;
  const mime = match[1] || "image/png";
  const ext = mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : mime.includes("webp") ? "webp" : mime.startsWith("video/") ? "mp4" : "png";
  const raw = atob(match[2]);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const file = new File([bytes.buffer as ArrayBuffer], `story-${Date.now()}.${ext}`, { type: mime });
  const hosted = await uploadMedia(file);
  return cleanExternalMediaUrl(hosted);
}

/** Call the late-proxy Cloudflare function (Zernio passthrough) */
async function lateProxy(path: string, method: "GET" | "POST" = "GET", body?: unknown, profileId?: string): Promise<Response> {
  const url =
    `${API_BASE}/late-proxy?path=${encodeURIComponent(path)}` +
    (profileId ? `&profile_id=${encodeURIComponent(profileId)}` : "");
  console.log(`[API] Chamando "late-proxy" path=${path} method=${method}`, body);
  const controller = new AbortController();
  const timeoutMs = method === "POST" && path.startsWith("posts") ? 125_000 : 35_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const options: RequestInit = {
    method,
    headers: { "Content-Type": "application/json" },
    signal: controller.signal,
  };
  if (body) options.body = JSON.stringify(body);
  try {
    const res = await apiFetch(url, options);
    if (!res.ok) {
      console.error(`[API ERROR] late-proxy path=${path} | Status: ${res.status}`);
    }
    return res;
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error("O servidor de publicação demorou demais para responder. Verifique na rede social se o post já entrou antes de tentar novamente.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Accounts ----------

export interface ZernioAccount {
  _id: string;
  platform: string;
  name?: string;
  username?: string;
  picture?: string;
  status?: string;
}

/** @deprecated Use ZernioAccount instead */
export type LateAccount = ZernioAccount;

/** Omitting profileId uses the active profile; pass "all" to bypass the filter (the Perfis page needs every account). */
export async function fetchAccounts(profileId?: string): Promise<ZernioAccount[]> {
  const res = await lateProxy("accounts", "GET", undefined, profileId);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Erro ao buscar contas: ${res.status} – ${text}`);
  }
  const data = await res.json();
  return data.accounts ?? [];
}

// ---------- Media Upload ----------

async function getPresignedUrl(
  fileName: string,
  fileType: string
): Promise<{ uploadUrl: string; publicUrl: string }> {
  // Zernio expects "filename" (lowercase); send both casings plus common
  // content-type aliases so this doesn't silently break on a schema quirk.
  const res = await lateProxy("media/presign", "POST", {
    filename: fileName,
    fileName,
    fileType,
    contentType: fileType,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Erro presign: ${res.status} – ${text}`);
  }
  return res.json();
}

/** Retorna a URL pública se o arquivo já tiver sido hospedado em segundo plano nesta sessão. */
export function getPreUploadedMediaUrl(file: File | null | undefined): string | undefined {
  if (!file) return undefined;
  return uploadedFileUrls.get(file);
}

/**
 * Hospeda o arquivo e devolve o link público.
 *
 * Se o mesmo File já foi enviado (ou já está subindo em segundo plano logo após
 * ser escolhido na tela Criar Post), reaproveita a mesma promessa/URL — zero
 * espera duplicada na hora de clicar em Publicar.
 */
export async function uploadMedia(file: File, aoProgredir?: (fracao: number) => void): Promise<string> {
  const alreadyUploaded = uploadedFileUrls.get(file);
  if (alreadyUploaded) {
    aoProgredir?.(1);
    return alreadyUploaded;
  }

  const existingPromise = inFlightFileUploads.get(file);
  if (existingPromise) {
    const url = await existingPromise;
    aoProgredir?.(1);
    return url;
  }

  const uploadTask = (async (): Promise<string> => {
    const resolvedMime = (await resolveFileMime(file)) || file.type || "application/octet-stream";
    const isVideo = resolvedMime.startsWith("video/");
    const safeName = (file.name || "").trim() || (isVideo ? "video.mp4" : "imagem.jpg");

    try {
      const r2Url = await enviarEmPartes(file, { aoProgredir });
      const finalUrl = isVideo && !looksLikeVideoUrl(r2Url) ? `${r2Url}#video` : r2Url;
      uploadedFileUrls.set(file, finalUrl);
      return finalUrl;
    } catch (err) {
      if (!(err instanceof SemArmazenamentoDoApp)) throw err;
    }

    const { uploadUrl, publicUrl } = await getPresignedUrl(safeName, resolvedMime);

    let putRes: Response;
    try {
      putRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": resolvedMime },
        body: file,
      });
    } catch (err) {
      const motivo = err instanceof Error ? err.message : String(err);
      throw new Error(`A conexão caiu ao enviar a mídia para o Zernio (${motivo}). Confira a internet e tente de novo.`);
    }

    if (!putRes.ok) {
      throw new Error(`Erro ao enviar mídia: ${putRes.status}`);
    }

    const finalUrl = isVideo && !looksLikeVideoUrl(publicUrl) ? `${publicUrl}#video` : publicUrl;
    uploadedFileUrls.set(file, finalUrl);
    return finalUrl;
  })();

  inFlightFileUploads.set(file, uploadTask);
  try {
    return await uploadTask;
  } finally {
    inFlightFileUploads.delete(file);
  }
}

// ---------- Posts ----------

const PLATFORM_MAP: Record<string, string> = {
  Instagram: "instagram",
  Facebook: "facebook",
  TikTok: "tiktok",
  LinkedIn: "linkedin",
  YouTube: "youtube",
  X: "twitter",
  Pinterest: "pinterest",
};

interface CreatePostParams {
  content: string;
  platforms: string[];
  accounts: ZernioAccount[];
  selectedAccountIds?: string[];
  mediaFile?: File | null;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  /** Multiple already-hosted image URLs for a non-carousel multi-image post (e.g. a gallery). */
  mediaUrls?: string[];
  coverUrl?: string;
  scheduledAt?: string;
  publishNow?: boolean;
  /** Multiple image URLs for Instagram carousel */
  carouselImageUrls?: string[];
  /** Post type override: "story", "reels", etc. */
  postType?: string;
}

export async function createPost(params: CreatePostParams) {
  const { content, platforms, accounts, selectedAccountIds, mediaFile, mediaUrl, mediaType, mediaUrls, coverUrl, scheduledAt, publishNow, carouselImageUrls, postType } = params;

  let platformEntries: { platform: string; accountId: string; platformSpecificData?: { contentType: string } }[];

  if (selectedAccountIds && selectedAccountIds.length > 0) {
    platformEntries = selectedAccountIds
      .map((id) => {
        const account = accounts.find((a) => a._id === id);
        if (!account) return null;
        return { platform: account.platform, accountId: account._id };
      })
      .filter(Boolean) as { platform: string; accountId: string }[];
  } else {
    // A platform name can match MULTIPLE connected accounts (e.g. two
    // Instagram profiles) — publish to all of them, not just the first.
    platformEntries = platforms.flatMap((name) => {
      const apiPlatform = PLATFORM_MAP[name];
      if (!apiPlatform) return [];
      return accounts
        .filter((a) => a.platform === apiPlatform)
        .map((account) => ({ platform: apiPlatform, accountId: account._id }));
    });
  }

  if (platformEntries.length === 0) {
    throw new Error(
      "Nenhuma conta conectada encontrada para as plataformas selecionadas. Conecte suas contas primeiro."
    );
  }

  // Zernio expects the content type (e.g. "story") per platform entry, not as
  // a top-level field — otherwise it renders as a normal feed post and, for
  // Instagram, can even reject a 9:16 image as an invalid feed aspect ratio.
  if (postType) {
    platformEntries = platformEntries.map((p) => ({ ...p, platformSpecificData: { contentType: postType } }));
  }

  let mediaItems: { url: string; type: string }[] | undefined;
  const safeMediaUrl = mediaUrl && !mediaUrl.startsWith("blob:") ? mediaUrl : undefined;

  // Carousel: multiple images
  if (carouselImageUrls && carouselImageUrls.length > 0) {
    const hosted = await Promise.all(carouselImageUrls.map(ensureHostedMediaUrl));
    mediaItems = hosted.map((url) => ({ url, type: "image" }));
  } else if (coverUrl) {
    mediaItems = [{ url: await ensureHostedMediaUrl(coverUrl), type: "image" }];
  } else if (safeMediaUrl) {
    const resolvedType = mediaType || (looksLikeVideoUrl(safeMediaUrl) ? "video" : "image");
    mediaItems = [{ url: await ensureHostedMediaUrl(safeMediaUrl), type: resolvedType }];
  } else if (mediaFile) {
    const publicUrl = await uploadMedia(mediaFile);
    const resolvedMime = await resolveFileMime(mediaFile);
    const type = resolvedMime.startsWith("video/") || looksLikeVideoUrl(publicUrl) ? "video" : "image";
    mediaItems = [{ url: cleanExternalMediaUrl(publicUrl), type }];
  } else if (mediaUrls && mediaUrls.length > 0) {
    const remoteUrls = mediaUrls.filter((u) => !u.startsWith("blob:"));
    if (remoteUrls.length > 0) {
      mediaItems = await Promise.all(
        remoteUrls.map(async (url) => ({
          url: await ensureHostedMediaUrl(url),
          type: looksLikeVideoUrl(url) ? "video" : "image",
        })),
      );
    }
  }

  const body: Record<string, unknown> = {
    content,
    platforms: platformEntries,
  };

  if (mediaItems) body.mediaItems = mediaItems;
  if (postType) body.postType = postType;
  if (scheduledAt) {
    const parsed = new Date(scheduledAt);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error("A data/hora de agendamento é inválida.");
    }
    body.scheduledFor = parsed.toISOString();
    body.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } else if (publishNow) {
    body.publishNow = true;
  }

  console.log(`[Zernio] createPost body:`, JSON.stringify(body, null, 2));

  const res = await lateProxy("posts", "POST", body);

  const platformNames = Array.from(new Set(platformEntries.map((p) => p.platform))).join(", ");
  const contentPreview = content.trim().slice(0, 100) || `Post (${postType || "feed"})`;

  if (!res.ok) {
    const text = await res.text();
    console.error(`[Zernio ERROR] createPost | Status: ${res.status} | Body: ${text}`);
    logUserActivity({
      category: "post_creation",
      action: "post_failed",
      title: `Falha ao criar post (${platformNames || "Zernio"})`,
      detail: `${contentPreview} · Status ${res.status}`,
      status: "error",
      actor: "user",
      platform: platformNames || "Zernio",
    });
    const { toast } = await import("sonner");
    toast.error(`🔴 Zernio "posts" falhou\nStatus: ${res.status}\n${text}`, { duration: 12000 });
    throw new Error(`Erro ao criar post: ${res.status} – ${text}`);
  }

  const data = await res.json();
  logUserActivity({
    category: "post_creation",
    action: scheduledAt ? "post_scheduled" : "post_published",
    title: scheduledAt
      ? `Post agendado em ${platformNames}`
      : `Post publicado em ${platformNames}`,
    detail: scheduledAt
      ? `${contentPreview} · Agendado para ${scheduledAt}`
      : contentPreview,
    status: "success",
    actor: "user",
    platform: platformNames || "Zernio",
  });
  return data;
}

export function isLateConfigured(): boolean {
  // With edge function proxy, the key is server-side — always "configured"
  return true;
}

// ---------- Instagram Carousel (3-step Graph API flow) ----------

export interface CarouselProgress {
  step: number;
  totalSteps: number;
  label: string;
  detail?: string;
}

interface PublishCarouselParams {
  accountId: string;
  imageUrls: string[];
  caption?: string;
  onProgress?: (progress: CarouselProgress) => void;
}

export async function publishInstagramCarousel(params: PublishCarouselParams) {
  const { accountId, imageUrls, caption, onProgress } = params;

  if (imageUrls.length < 2) {
    throw new Error("Carrossel exige no mínimo 2 imagens");
  }
  if (imageUrls.length > 10) {
    throw new Error("Carrossel suporta no máximo 10 imagens");
  }

  const totalSteps = imageUrls.length + 2; // N uploads + container + publish

  // Step 1: Create individual media items
  const childrenIds: string[] = [];
  for (let i = 0; i < imageUrls.length; i++) {
    onProgress?.({
      step: i + 1,
      totalSteps,
      label: `Enviando imagem ${i + 1} de ${imageUrls.length}...`,
      detail: `Etapa 1/3 — Criando itens de mídia`,
    });

    const res = await apiFetch(
      `${API_BASE}/instagram-carousel`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: accountId,
          image_urls: imageUrls,
          caption,
        }),
      }
    );

    console.log(`[EdgeFn] Chamando "instagram-carousel" | Status: ${res.status}`);

    if (!res.ok) {
      const text = await res.text();
      console.error(`[EdgeFn ERROR] instagram-carousel | Status: ${res.status} | Body: ${text}`);
      logUserActivity({
        category: "post_creation",
        action: "carousel_failed",
        title: `Falha ao publicar carrossel no Instagram (${imageUrls.length} slides)`,
        detail: `${(caption || "").slice(0, 90)} · Status ${res.status}`,
        status: "error",
        actor: "user",
        platform: "Instagram",
      });
      const { toast } = await import("sonner");
      toast.error(`🔴 EdgeFn "instagram-carousel" falhou\nStatus: ${res.status}\n${text}`, { duration: 12000 });
      throw new Error(`Erro no carrossel: ${res.status} – ${text}`);
    }

    const data = await res.json();

    // The edge function handles all 3 steps internally
    onProgress?.({
      step: totalSteps - 1,
      totalSteps,
      label: "Criando container do carrossel...",
      detail: "Etapa 2/3 — Montando carrossel",
    });

    onProgress?.({
      step: totalSteps,
      totalSteps,
      label: "Publicando carrossel...",
      detail: "Etapa 3/3 — Publicando no Instagram",
    });

    logUserActivity({
      category: "post_creation",
      action: "carousel_published",
      title: `Carrossel publicado no Instagram (${imageUrls.length} slides)`,
      detail: (caption || "").trim().slice(0, 120) || `Conta: ${accountId}`,
      status: "success",
      actor: "user",
      platform: "Instagram",
    });

    return data;
  }
}

/** Check if the selected post type is a carousel for Instagram or Facebook */
export function isCarouselPost(postTypes: Record<string, string>): boolean {
  return Object.values(postTypes).some((t) => t === "ig-carousel" || t === "fb-carousel");
}
