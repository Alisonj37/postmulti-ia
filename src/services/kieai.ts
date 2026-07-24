// KIE.AI API Service
// Base URL: https://api.kie.ai/api/v1
// API Key: stored in user_api_keys table or VITE_KIE_API_KEY env var

import { getApiKey } from "@/services/apiKeyService";

const BASE_URL = "https://api.kie.ai/api/v1";

async function getKieApiKey(): Promise<string | null> {
  // Try env var first, then stored key
  const envKey = import.meta.env.VITE_KIE_API_KEY;
  if (envKey) return envKey;
  return getApiKey("kieai", "VITE_KIE_API_KEY");
}

// Synchronous check for UI guards (checks env var only, use isKieConfigured for full check)
export function getKieApiKeySync(): string {
  return import.meta.env.VITE_KIE_API_KEY || '';
}

async function kieRequest<T>(endpoint: string, body: Record<string, unknown>): Promise<T> {
  const apiKey = await getKieApiKey();
  if (!apiKey) {
    throw new Error("Chave da API Kie.ai não configurada. Acesse as configurações.");
  }

  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => "");
    console.error(`Kie.ai API error [${res.status}]:`, errorText);
    throw new Error(`Erro na API Kie.ai (${res.status}). Verifique sua chave e tente novamente.`);
  }

  return res.json() as Promise<T>;
}

async function kieGet<T>(endpoint: string): Promise<T> {
  const apiKey = await getKieApiKey();
  if (!apiKey) {
    throw new Error("Chave da API Kie.ai não configurada. Acesse as configurações.");
  }

  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => "");
    console.error(`Kie.ai API error [${res.status}]:`, errorText);
    throw new Error(`Erro na API Kie.ai (${res.status}).`);
  }

  return res.json() as Promise<T>;
}

// 1. Talking Video (InfiniteTalk)
export interface TalkingVideoPayload {
  imageUrl: string;
  audioUrl: string;
  prompt?: string;
}

export async function generateTalkingVideo(payload: TalkingVideoPayload): Promise<{ taskId: string }> {
  return kieRequest<{ taskId: string }>("/talking/generate", {
    image_url: payload.imageUrl,
    audio_url: payload.audioUrl,
    prompt: payload.prompt || undefined,
  });
}

// 2. AI Video Generation (Veo 3.1: Quality / Fast / Lite)
export type VideoModel = "veo3" | "veo3_fast" | "veo3_lite";
export type VideoAspectRatio = "16:9" | "9:16" | "auto";
export type GenerationType = "TEXT_2_VIDEO" | "REFERENCE_2_VIDEO";

export interface AIVideoPayload {
  prompt: string;
  model: VideoModel;
  aspectRatio: VideoAspectRatio;
  imageUrls?: string[];
  duration?: 5 | 10;
  generationType: GenerationType;
}

export async function generateAIVideo(payload: AIVideoPayload): Promise<{ taskId: string }> {
  return kieRequest<{ taskId: string }>("/video/generate", {
    prompt: payload.prompt,
    model: payload.model,
    aspect_ratio: payload.aspectRatio,
    image_urls: payload.imageUrls || [],
    duration: payload.duration || 5,
    generation_type: payload.generationType,
  });
}

// 3. AI Image Generation (multi-model)
export type ImageModel = "4o-image" | "flux-kontext" | "nano-banana";
export type ImageAspectRatio = "1:1" | "16:9" | "9:16" | "3:2" | "2:3";

export interface AIImagePayload {
  model: ImageModel;
  prompt: string;
  aspectRatio?: ImageAspectRatio;
  inputImage?: string;
}

export async function generateAIImage(payload: AIImagePayload): Promise<{ taskId: string }> {
  return kieRequest<{ taskId: string }>("/image/generate", {
    model: payload.model,
    prompt: payload.prompt,
    aspect_ratio: payload.aspectRatio || "1:1",
    input_image: payload.inputImage || undefined,
  });
}

// 4. Poll task status
export type TaskType = "veo" | "image" | "talking";
export type TaskStatus = "pending" | "processing" | "completed" | "failed";

export interface TaskStatusResponse {
  status: TaskStatus;
  resultUrl?: string;
  progress?: number;
}

export async function getTaskStatus(taskId: string, type: TaskType): Promise<TaskStatusResponse> {
  return kieGet<TaskStatusResponse>(`/task/${type}/${taskId}`);
}

// Check if API key is available
export async function isKieConfigured(): Promise<boolean> {
  const key = await getKieApiKey();
  return !!key;
}
