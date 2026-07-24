// Server-side Kie.ai client (Cloudflare Functions) — shared by
// functions/api/generate-image.ts and the MCP tools in functions/_middleware.ts,
// so both use the exact same create+poll shape as the browser client in
// src/services/kieai.ts instead of drifting apart.

const KIE_BASE = "https://api.kie.ai/api/v1";

export type KieImageModel = "4o-image" | "flux-kontext" | "nano-banana";
export type KieAspectRatio = "1:1" | "16:9" | "9:16" | "3:2" | "2:3";
export type KieVideoModel = "veo3" | "veo3_fast" | "veo3_lite";
export type KieVideoAspectRatio = "16:9" | "9:16" | "auto";
export type KieGenerationType = "TEXT_2_VIDEO" | "REFERENCE_2_VIDEO";
type KieTaskType = "image" | "veo" | "talking";

async function kieCreateTask(endpoint: string, apiKey: string, body: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${KIE_BASE}${endpoint}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Kie.ai falhou ao criar tarefa (${endpoint}): ${res.status} - ${await res.text()}`);
  const data = await res.json();
  const taskId = data.taskId || data.data?.taskId;
  if (!taskId) throw new Error(`Kie.ai não retornou um taskId (${endpoint})`);
  return taskId;
}

async function kiePollTask(type: KieTaskType, taskId: string, apiKey: string, maxAttempts: number, intervalMs: number): Promise<string> {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(`${KIE_BASE}/task/${type}/${taskId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (res.ok) {
      const data = await res.json();
      if (data.status === "completed" && data.resultUrl) return data.resultUrl;
      if (data.status === "failed") throw new Error(`Kie.ai falhou ao gerar (${type}).`);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Tempo esgotado aguardando o resultado do Kie.ai (${type}). Tente novamente.`);
}

export interface GenerateKieImageParams {
  prompt: string;
  aspectRatio?: KieAspectRatio;
  model?: KieImageModel;
  inputImage?: string;
}

/** ~72s budget — image generation is the fastest of the three Kie.ai media types. */
export async function generateKieImage(apiKey: string, params: GenerateKieImageParams): Promise<string> {
  const taskId = await kieCreateTask("/image/generate", apiKey, {
    model: params.model || "4o-image",
    prompt: params.prompt,
    aspect_ratio: params.aspectRatio || "1:1",
    input_image: params.inputImage || undefined,
  });
  return kiePollTask("image", taskId, apiKey, 24, 3000);
}

export interface GenerateKieVideoParams {
  prompt: string;
  model?: KieVideoModel;
  aspectRatio?: KieVideoAspectRatio;
  imageUrls?: string[];
  duration?: 5 | 10;
  generationType?: KieGenerationType;
}

/** ~5min budget — Veo video generation routinely takes 1-3 minutes. */
export async function generateKieVideo(apiKey: string, params: GenerateKieVideoParams): Promise<string> {
  const taskId = await kieCreateTask("/video/generate", apiKey, {
    prompt: params.prompt,
    model: params.model || "veo3_fast",
    aspect_ratio: params.aspectRatio || "16:9",
    image_urls: params.imageUrls || [],
    duration: params.duration || 5,
    generation_type: params.generationType || "TEXT_2_VIDEO",
  });
  return kiePollTask("veo", taskId, apiKey, 60, 5000);
}

export interface GenerateKieTalkingVideoParams {
  imageUrl: string;
  audioUrl: string;
  prompt?: string;
}

/** ~5min budget — same order of magnitude as video generation. */
export async function generateKieTalkingVideo(apiKey: string, params: GenerateKieTalkingVideoParams): Promise<string> {
  const taskId = await kieCreateTask("/talking/generate", apiKey, {
    image_url: params.imageUrl,
    audio_url: params.audioUrl,
    prompt: params.prompt || undefined,
  });
  return kiePollTask("talking", taskId, apiKey, 60, 5000);
}
