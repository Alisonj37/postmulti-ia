// Cloudinary video "remix" — upload a video and apply anti-duplicate
// transformations (mirror, slight zoom/crop, speed, color), returning a hosted
// public URL that can be published. Uses an UNSIGNED upload preset so the
// browser can upload directly (no secret exposed). Config (cloud name + preset)
// is managed in Settings.
import { getApiKey } from "./apiKeyService";

export async function getCloudinaryConfig(): Promise<{ cloudName: string; preset: string } | null> {
  const cloudName = await getApiKey("cloudinary_cloud", "VITE_CLOUDINARY_CLOUD");
  const preset = await getApiKey("cloudinary_preset", "VITE_CLOUDINARY_PRESET");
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
export function buildTransform(opts: RemixOptions): string {
  const parts: string[] = [];
  if (opts.mirror) parts.push("a_hflip");
  if (opts.zoom) parts.push("c_crop,w_0.92,h_0.92,g_center");
  const chain: string[] = [];
  if (parts.length) chain.push(parts.join(","));
  if (opts.speed) chain.push("e_accelerate:8");
  if (opts.color) chain.push("e_brightness:6,e_saturation:12");
  chain.push("q_auto"); // re-encode
  return chain.join("/");
}

export function buildRemixUrl(cloudName: string, publicId: string, opts: RemixOptions): string {
  return `https://res.cloudinary.com/${cloudName}/video/upload/${buildTransform(opts)}/${publicId}.mp4`;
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

/** Convert a Google Drive share link into a direct-download URL. */
export function toDirectUrl(url: string): string {
  const m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([\w-]+)/) || url.match(/[?&]id=([\w-]+)/);
  if (m && url.includes("drive.google.com")) {
    return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  }
  return url;
}
