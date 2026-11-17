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

/** Upload any local file (image or video) via Cloudinary's auto-detect endpoint, falling back to the app's R2/Zernio uploader when Cloudinary is not configured. */
export async function uploadMedia(file: File): Promise<UploadResult & { resourceType: string }> {
  const cfg = await getCloudinaryConfig();
  if (!cfg) {
    const { uploadMedia: uploadAppMedia, cleanExternalMediaUrl } = await import("./lateService");
    const rawUrl = await uploadAppMedia(file);
    const resourceType = file.type.startsWith("video/") ? "video" : "image";
    return {
      publicId: "",
      cloudName: "",
      originalUrl: cleanExternalMediaUrl(rawUrl),
      resourceType,
    };
  }
  const form = new FormData();
  form.append("file", file);
  form.append("upload_preset", cfg.preset);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/auto/upload`, { method: "POST", body: form });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `Cloudinary erro ${res.status}`);
  return { publicId: data.public_id, cloudName: cfg.cloudName, originalUrl: data.secure_url, resourceType: data.resource_type };
}

/** Convert a Google Drive share link into a direct-download URL. */
export function toDirectUrl(url: string): string {
  const m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([\w-]+)/) || url.match(/[?&]id=([\w-]+)/);
  if (m && url.includes("drive.google.com")) {
    return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  }
  return url;
}
