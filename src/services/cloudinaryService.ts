// Cloudinary video "remix" — upload a video and apply anti-duplicate
// transformations (mirror, slight zoom/crop, speed, color), returning a hosted
// public URL that can be published. Uses an UNSIGNED upload preset so the
// browser can upload directly (no secret exposed). Config (cloud name + preset)
// is managed in Settings.
import { getApiKey } from "./apiKeyService";

export async function getCloudinaryConfig(): Promise<{ cloudName: string; preset: string } | null> {
  const cloudName = await getApiKey("cloudinary_cloud");
  const preset = await getApiKey("cloudinary_preset");
  if (!cloudName || !preset) return null;
  return { cloudName, preset };
}

export interface RemixOptions {
  mirror: boolean; // espelhar horizontalmente
  zoom: boolean; // leve zoom/corte
  speed: boolean; // acelera levemente
  color: boolean; // ajusta brilho/saturação
}

export const DEFAULT_REMIX: RemixOptions = { mirror: true, zoom: true, speed: true, color: true };

/** Build the Cloudinary transformation string for the chosen options. */
export function buildTransform(opts: RemixOptions, subtitlesPublicId?: string): string {
  const parts: string[] = [];
  if (opts.mirror) parts.push("a_hflip");
  if (opts.zoom) parts.push("c_crop,w_0.92,h_0.92,g_center");
  const chain: string[] = [];
  if (parts.length) chain.push(parts.join(","));
  if (opts.speed) chain.push("e_accelerate:8");
  if (opts.color) chain.push("e_brightness:6,e_saturation:12");
  // Burn subtitles server-side (Cloudinary renders it — reliable on any device,
  // unlike browser ffmpeg). The .srt file must have been uploaded as "raw".
  if (subtitlesPublicId) chain.push(`l_subtitles:${subtitlesPublicId}.srt,fl_layer_apply`);
  chain.push("q_auto"); // re-encode
  return chain.join("/");
}

export function buildRemixUrl(cloudName: string, publicId: string, opts: RemixOptions, subtitlesPublicId?: string): string {
  return `https://res.cloudinary.com/${cloudName}/video/upload/${buildTransform(opts, subtitlesPublicId)}/${publicId}.mp4`;
}

/** Upload subtitle text (SRT) as a Cloudinary "raw" asset, for burning via l_subtitles. */
export async function uploadSubtitles(srtContent: string): Promise<{ publicId: string }> {
  const cfg = await getCloudinaryConfig();
  if (!cfg) throw new Error("Configure o Cloudinary (Cloud name + Upload preset) em Configurações.");
  const publicId = `pmia_subs_${Date.now()}`;
  const form = new FormData();
  form.append("file", new Blob([srtContent], { type: "text/plain" }), `${publicId}.srt`);
  form.append("upload_preset", cfg.preset);
  form.append("public_id", publicId);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/raw/upload`, { method: "POST", body: form });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `Cloudinary erro (legenda) ${res.status}`);
  return { publicId };
}

interface UploadResult {
  publicId: string;
  cloudName: string;
  originalUrl: string;
}

/** Upload a local File to Cloudinary via the unsigned preset. */
export async function uploadFile(file: File): Promise<UploadResult> {
  const cfg = await getCloudinaryConfig();
  if (!cfg) throw new Error("Configure o Cloudinary (Cloud name + Upload preset) em Configurações.");
  const form = new FormData();
  form.append("file", file);
  form.append("upload_preset", cfg.preset);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/video/upload`, { method: "POST", body: form });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `Cloudinary erro ${res.status}`);
  return { publicId: data.public_id, cloudName: cfg.cloudName, originalUrl: data.secure_url };
}

/** Upload a remote URL (link / Google Drive direct link) to Cloudinary. */
export async function uploadFromUrl(url: string): Promise<UploadResult> {
  const cfg = await getCloudinaryConfig();
  if (!cfg) throw new Error("Configure o Cloudinary (Cloud name + Upload preset) em Configurações.");
  const form = new FormData();
  form.append("file", toDirectUrl(url));
  form.append("upload_preset", cfg.preset);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/video/upload`, { method: "POST", body: form });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `Cloudinary erro ${res.status}`);
  return { publicId: data.public_id, cloudName: cfg.cloudName, originalUrl: data.secure_url };
}

/** Upload any local file (image, video or audio) with resilient chunked R2 upload for videos/audio and Cloudinary/Zernio fallback. */
export async function uploadMedia(
  file: File,
  onProgress?: (fraction: number) => void,
): Promise<UploadResult & { resourceType: string }> {
  const { resolveFileMime } = await import("@/lib/tipoDeMidia");
  const resolvedMime = await resolveFileMime(file);
  const inferredResourceType = resolvedMime.startsWith("video/")
    ? "video"
    : resolvedMime.startsWith("audio/")
      ? "audio"
      : "image";

  // Vídeos e áudios da galeria (especialmente em tablets) sobem em pedaços de
  // 5 MB para o bucket R2 do próprio app com retentativa automática — evita
  // quedas/timeouts do envio único do Cloudinary e dispensa re-cópia na biblioteca.
  if (inferredResourceType === "video" || inferredResourceType === "audio") {
    try {
      const { enviarEmPartes, SemArmazenamentoDoApp } = await import("@/lib/envioEmPartes");
      const { cleanExternalMediaUrl } = await import("./lateService");
      const r2Url = await enviarEmPartes(file, { aoProgredir: onProgress });
      return {
        publicId: "",
        cloudName: "",
        originalUrl: cleanExternalMediaUrl(r2Url),
        resourceType: inferredResourceType,
      };
    } catch (err) {
      const { SemArmazenamentoDoApp } = await import("@/lib/envioEmPartes");
      if (!(err instanceof SemArmazenamentoDoApp)) {
        // Se o R2 existe e rejeitou por erro real (ex.: sessão expirada ou tipo não suportado),
        // tenta Cloudinary se configurado antes de falhar.
        const cfgCheck = await getCloudinaryConfig().catch(() => null);
        if (!cfgCheck) throw err;
      }
    }
  }

  const cfg = await getCloudinaryConfig();
  if (!cfg) {
    const { uploadMedia: uploadAppMedia, cleanExternalMediaUrl } = await import("./lateService");
    const rawUrl = await uploadAppMedia(file, onProgress);
    return {
      publicId: "",
      cloudName: "",
      originalUrl: cleanExternalMediaUrl(rawUrl),
      resourceType: inferredResourceType,
    };
  }

  try {
    const form = new FormData();
    form.append("file", file);
    form.append("upload_preset", cfg.preset);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/auto/upload`, { method: "POST", body: form });
    const data = (await res.json().catch(() => ({}))) as {
      public_id?: string;
      secure_url?: string;
      resource_type?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.secure_url) {
      throw new Error(data.error?.message || `Cloudinary erro ${res.status}`);
    }
    onProgress?.(1);
    return {
      publicId: data.public_id || "",
      cloudName: cfg.cloudName,
      originalUrl: data.secure_url,
      resourceType: data.resource_type || inferredResourceType,
    };
  } catch (cloudErr) {
    // Se o Cloudinary recusou (ex.: vídeo >100 MB, nome de arquivo do tablet ou rede instável),
    // cai para o uploader do próprio app (R2 em partes / Zernio) antes de mostrar erro.
    try {
      const { uploadMedia: uploadAppMedia, cleanExternalMediaUrl } = await import("./lateService");
      const rawUrl = await uploadAppMedia(file, onProgress);
      return {
        publicId: "",
        cloudName: "",
        originalUrl: cleanExternalMediaUrl(rawUrl),
        resourceType: inferredResourceType,
      };
    } catch {
      throw cloudErr;
    }
  }
}

/** Convert a Google Drive share link into a direct-download URL. */
export function toDirectUrl(url: string): string {
  const m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([\w-]+)/) || url.match(/[?&]id=([\w-]+)/);
  if (m && url.includes("drive.google.com")) {
    return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  }
  return url;
}
