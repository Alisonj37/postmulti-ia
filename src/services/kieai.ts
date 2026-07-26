// Kie.ai client for the app's pages (Criar Post, Vídeo com IA, Talking
// Objects). Everything goes through /api/kie-generate — the browser never
// talks to api.kie.ai directly, so the API key stays server-side and the
// request shape lives in one place (cf-shared/kieai.ts).
//
// The Cloudflare function blocks until the media is ready and returns the
// final URL, so there is no task id / polling loop on this side anymore.

import { apiFetch } from "@/lib/apiClient";

export type ImageAspectRatio = "1:1" | "16:9" | "9:16" | "3:2" | "2:3" | "4:5" | "auto";
export type VideoAspectRatio = "16:9" | "9:16" | "auto";
export type GenerationType = "TEXT_2_VIDEO" | "REFERENCE_2_VIDEO";

export interface KieModelOption {
  value: string;
  label: string;
  desc: string;
  /** Renders on Cloudflare Workers AI (free daily allocation) instead of Kie.ai. */
  free?: boolean;
}

/**
 * Free models are the Cloudflare ids themselves — the "@cf/" prefix is what
 * marks them, so adding another one later needs no extra bookkeeping.
 */
export const FREE_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
export const isFreeImageModel = (model?: string) => !!model?.startsWith("@cf/");

export const IMAGE_MODELS: KieModelOption[] = [
  { value: FREE_IMAGE_MODEL, label: "FLUX.1 schnell — GRÁTIS", desc: "Rápido · gasta menos da cota diária", free: true },
  { value: "@cf/leonardo/lucid-origin", label: "Lucid Origin — GRÁTIS", desc: "Melhor qualidade · design nítido em full-HD", free: true },
  { value: "@cf/leonardo/phoenix-1.0", label: "Phoenix 1.0 — GRÁTIS", desc: "Segue o prompt à risca · texto legível", free: true },
  { value: "gpt-image-2-text-to-image", label: "GPT Image 2", desc: "Fotorrealismo e texto nítido" },
  { value: "google/nano-banana", label: "Nano Banana", desc: "Consistência de personagem" },
  { value: "nano-banana-pro", label: "Nano Banana Pro", desc: "Gemini 3 Pro Image" },
  { value: "nano-banana-2", label: "Nano Banana 2", desc: "Gemini 3.1 Flash Image" },
];

export const VIDEO_MODELS: KieModelOption[] = [
  { value: "veo3", label: "Veo 3.1", desc: "Alta qualidade, áudio sincronizado" },
  { value: "veo3_fast", label: "Veo 3.1 Fast", desc: "Rápido e econômico" },
  { value: "veo3_lite", label: "Veo 3.1 Lite", desc: "Mais leve e barato" },
  { value: "bytedance/seedance-2", label: "Seedance 2.0", desc: "ByteDance — qualidade" },
  { value: "bytedance/seedance-2-fast", label: "Seedance 2.0 Fast", desc: "ByteDance — econômico" },
];

// The free engine is the default: it costs nothing and works without a Kie.ai
// key, so a fresh install can generate images before configuring anything.
export const DEFAULT_IMAGE_MODEL = FREE_IMAGE_MODEL;
export const DEFAULT_VIDEO_MODEL = "veo3_fast";

async function kieGenerate(body: Record<string, unknown>): Promise<string> {
  const res = await apiFetch("/api/kie-generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(data.error || `Erro ${res.status} ao falar com o Kie.ai`);
  }
  if (!data.url) throw new Error("O Kie.ai não retornou nenhuma mídia.");
  return data.url as string;
}

export interface AIImagePayload {
  prompt: string;
  model?: string;
  aspectRatio?: ImageAspectRatio;
  inputImage?: string;
}

/** Generates an image and resolves with its hosted URL (may take up to ~2 min). */
export async function generateAIImage(payload: AIImagePayload): Promise<string> {
  // A "@cf/" id belongs to the Workers AI binding, not to Kie.ai, so the
  // server needs `engine` to know which renderer to reach for. Reference
  // images are Kie.ai-only.
  const free = isFreeImageModel(payload.model);
  return kieGenerate({
    kind: "image",
    prompt: payload.prompt,
    engine: free ? "workers-ai" : undefined,
    model: payload.model,
    aspectRatio: payload.aspectRatio,
    inputImage: free ? undefined : payload.inputImage,
  });
}

export interface AIVideoPayload {
  prompt: string;
  model?: string;
  aspectRatio?: VideoAspectRatio;
  imageUrls?: string[];
  duration?: 5 | 10;
}

/** Generates a video and resolves with its hosted URL (may take 1-3 min). */
export async function generateAIVideo(payload: AIVideoPayload): Promise<string> {
  return kieGenerate({
    kind: "video",
    prompt: payload.prompt,
    model: payload.model,
    aspectRatio: payload.aspectRatio,
    imageUrls: payload.imageUrls,
    duration: payload.duration,
  });
}

export interface TalkingVideoPayload {
  imageUrl: string;
  audioUrl: string;
  prompt?: string;
}

/** Combines a portrait + audio into a lip-synced video (may take 1-3 min). */
export async function generateTalkingVideo(payload: TalkingVideoPayload): Promise<string> {
  return kieGenerate({
    kind: "talking",
    imageUrl: payload.imageUrl,
    audioUrl: payload.audioUrl,
    prompt: payload.prompt,
  });
}

/** True when a Kie.ai key is saved in Settings (the server holds the real value). */
export async function isKieConfigured(): Promise<boolean> {
  try {
    const { getApiKey } = await import("@/services/apiKeyService");
    return !!(await getApiKey("kieai", "VITE_KIE_API_KEY"));
  } catch {
    return false;
  }
}
