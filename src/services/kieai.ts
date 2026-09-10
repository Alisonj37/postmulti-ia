// Kie.ai client for the app's pages (Criar Post, Vídeo com IA, Talking
// Objects). Everything goes through /api/kie-generate — the browser never
// talks to api.kie.ai directly, so the API key stays server-side and the
// request shape lives in one place (cf-shared/kieai.ts).
//
// O backend devolve um job imediatamente. O navegador consulta o estado sem
// manter uma requisição aberta por minutos; se a aba fechar, o ID continua no
// KV e pode ser retomado depois.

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

export interface KieGenerationJob {
  id: string;
  kind: "image" | "video" | "talking";
  status: "queued" | "processing" | "completed" | "failed" | "cancelled";
  prompt: string;
  url?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

async function kieRequest(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await apiFetch("/api/kie-generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    throw new Error(data.error || `Erro ${res.status} ao falar com o Kie.ai`);
  }
  return data as Record<string, unknown>;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function resumeKieGeneration(
  initial: KieGenerationJob,
  onProgress?: (job: KieGenerationJob) => void,
): Promise<string> {
  let job = initial;
  onProgress?.(job);
  for (let attempt = 0; attempt < 100 && ["queued", "processing"].includes(job.status); attempt += 1) {
    await wait(3000);
    const data = await kieRequest({ action: "status", jobId: job.id });
    job = data.job as KieGenerationJob;
    onProgress?.(job);
  }
  if (job.status === "completed" && job.url) return job.url;
  if (job.status === "queued" || job.status === "processing") {
    throw new Error("A geração continua no Kie.ai. Você pode sair e retomar pelo histórico sem iniciar outra cobrança.");
  }
  throw new Error(job.error || (job.status === "cancelled" ? "Geração cancelada." : "O Kie.ai não concluiu a mídia."));
}

async function kieGenerate(body: Record<string, unknown>, onProgress?: (job: KieGenerationJob) => void): Promise<string> {
  const data = await kieRequest(body);
  if (typeof data.url === "string" && data.url) return data.url;
  const job = data.job as KieGenerationJob | undefined;
  if (!job?.id) throw new Error("O Kie.ai não retornou uma mídia nem um identificador de geração.");
  return resumeKieGeneration(job, onProgress);
}

export async function listKieGenerations(): Promise<KieGenerationJob[]> {
  const data = await kieRequest({ action: "list" });
  return Array.isArray(data.jobs) ? data.jobs as KieGenerationJob[] : [];
}

export async function cancelKieGeneration(jobId: string): Promise<KieGenerationJob> {
  const data = await kieRequest({ action: "cancel", jobId });
  return data.job as KieGenerationJob;
}

export interface AIImagePayload {
  prompt: string;
  model?: string;
  aspectRatio?: ImageAspectRatio;
  inputImage?: string;
}

/** Generates an image and resolves with its hosted URL (may take up to ~2 min). */
export async function generateAIImage(payload: AIImagePayload, onProgress?: (job: KieGenerationJob) => void): Promise<string> {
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
  }, onProgress);
}

export interface AIVideoPayload {
  prompt: string;
  model?: string;
  aspectRatio?: VideoAspectRatio;
  imageUrls?: string[];
  duration?: 5 | 10;
}

/** Generates a video and resolves with its hosted URL (may take 1-3 min). */
export async function generateAIVideo(payload: AIVideoPayload, onProgress?: (job: KieGenerationJob) => void): Promise<string> {
  return kieGenerate({
    kind: "video",
    prompt: payload.prompt,
    model: payload.model,
    aspectRatio: payload.aspectRatio,
    imageUrls: payload.imageUrls,
    duration: payload.duration,
  }, onProgress);
}

export interface TalkingVideoPayload {
  imageUrl: string;
  audioUrl: string;
  prompt?: string;
}

/** Combines a portrait + audio into a lip-synced video (may take 1-3 min). */
export async function generateTalkingVideo(payload: TalkingVideoPayload, onProgress?: (job: KieGenerationJob) => void): Promise<string> {
  return kieGenerate({
    kind: "talking",
    imageUrl: payload.imageUrl,
    audioUrl: payload.audioUrl,
    prompt: payload.prompt,
  }, onProgress);
}

/** True when a Kie.ai key is saved in Settings (the server holds the real value). */
export async function isKieConfigured(): Promise<boolean> {
  try {
    const { hasApiKey } = await import("@/services/apiKeyService");
    return await hasApiKey("kieai");
  } catch {
    return false;
  }
}
