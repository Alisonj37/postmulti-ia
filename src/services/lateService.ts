import { apiFetch } from "@/lib/apiClient";
import { triggerAutomations } from "@/services/automationsStore";

// Backend now runs on Cloudflare (same origin), not Supabase.
const API_BASE = "/api";

/** Call the late-proxy Cloudflare function (Zernio passthrough) */
async function lateProxy(path: string, method: "GET" | "POST" = "GET", body?: unknown): Promise<Response> {
  const url = `${API_BASE}/late-proxy?path=${encodeURIComponent(path)}`;
  console.log(`[API] Chamando "late-proxy" path=${path} method=${method}`, body);
  const options: RequestInit = {
    method,
    headers: { "Content-Type": "application/json" },
  };
  if (body) options.body = JSON.stringify(body);
  const res = await apiFetch(url, options);
  if (!res.ok) {
    console.error(`[API ERROR] late-proxy path=${path} | Status: ${res.status}`);
  }
  return res;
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

export async function fetchAccounts(): Promise<ZernioAccount[]> {
  const res = await lateProxy("accounts");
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

export async function uploadMedia(file: File): Promise<string> {
  const { uploadUrl, publicUrl } = await getPresignedUrl(file.name, file.type);

  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });

  if (!putRes.ok) {
    throw new Error(`Erro ao enviar mídia: ${putRes.status}`);
  }

  return publicUrl;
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
  /** Skip firing automations for this post — used by the "repost" automation itself so it can't trigger a repost loop. */
  skipAutomations?: boolean;
}

export async function createPost(params: CreatePostParams) {
  const { content, platforms, accounts, selectedAccountIds, mediaFile, mediaUrl, mediaType, mediaUrls, coverUrl, scheduledAt, publishNow, carouselImageUrls, postType, skipAutomations } = params;

  let platformEntries: { platform: string; accountId: string }[];

  if (selectedAccountIds && selectedAccountIds.length > 0) {
    platformEntries = selectedAccountIds
      .map((id) => {
        const account = accounts.find((a) => a._id === id);
        if (!account) return null;
        return { platform: account.platform, accountId: account._id };
      })
      .filter(Boolean) as { platform: string; accountId: string }[];
  } else {
    platformEntries = platforms
      .map((name) => {
        const apiPlatform = PLATFORM_MAP[name];
        if (!apiPlatform) return null;
        const account = accounts.find((a) => a.platform === apiPlatform);
        if (!account) return null;
        return { platform: apiPlatform, accountId: account._id };
      })
      .filter(Boolean) as { platform: string; accountId: string }[];
  }

  if (platformEntries.length === 0) {
    throw new Error(
      "Nenhuma conta conectada encontrada para as plataformas selecionadas. Conecte suas contas primeiro."
    );
  }

  let mediaItems: { url: string; type: string }[] | undefined;

  // Carousel: multiple images
  if (carouselImageUrls && carouselImageUrls.length > 0) {
    mediaItems = carouselImageUrls.map((url) => ({ url, type: "image" }));
  } else if (coverUrl) {
    mediaItems = [{ url: coverUrl, type: "image" }];
  } else if (mediaFile) {
    const publicUrl = await uploadMedia(mediaFile);
    const type = mediaFile.type.startsWith("video/") ? "video" : "image";
    mediaItems = [{ url: publicUrl, type }];
  } else if (mediaUrls && mediaUrls.length > 0) {
    mediaItems = mediaUrls.map((url) => ({ url, type: "image" }));
  } else if (mediaUrl) {
    mediaItems = [{ url: mediaUrl, type: mediaType || "image" }];
  }

  const body: Record<string, unknown> = {
    content,
    platforms: platformEntries,
  };

  if (mediaItems) body.mediaItems = mediaItems;
  if (publishNow) body.publishNow = true;
  if (postType) body.postType = postType;
  if (scheduledAt) {
    body.scheduledFor = scheduledAt;
    body.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  console.log(`[Zernio] createPost body:`, JSON.stringify(body, null, 2));

  const res = await lateProxy("posts", "POST", body);

  if (!res.ok) {
    const text = await res.text();
    console.error(`[Zernio ERROR] createPost | Status: ${res.status} | Body: ${text}`);
    const { toast } = await import("sonner");
    toast.error(`🔴 Zernio "posts" falhou\nStatus: ${res.status}\n${text}`, { duration: 12000 });
    throw new Error(`Erro ao criar post: ${res.status} – ${text}`);
  }

  if (!skipAutomations) {
    triggerAutomations(scheduledAt ? "post_scheduled" : "post_published", {
      content,
      platforms: platformEntries.map((p) => p.platform),
      sourceAccountIds: platformEntries.map((p) => p.accountId),
      mediaUrls: mediaItems?.map((m) => m.url) ?? [],
      scheduledFor: scheduledAt,
    }).catch(() => {});
  }

  return res.json();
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

    return data;
  }
}

/** Check if the selected post type is a carousel for Instagram or Facebook */
export function isCarouselPost(postTypes: Record<string, string>): boolean {
  return Object.values(postTypes).some((t) => t === "ig-carousel" || t === "fb-carousel");
}
