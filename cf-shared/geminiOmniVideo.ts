// Geração de vídeo com Google Gemini Omni Flash 1.1 (`gemini-omni-1.1-flash`)
// e geração de imagem com Gemini Flash Image (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-2.1`)
// via @google/genai Interactions API (`ai.interactions.create`).
//
// Este módulo roda EXCLUSIVAMENTE no servidor (Cloudflare Pages Functions / Node)
// e nunca é importado pelo código do navegador.

import { GoogleGenAI } from "@google/genai";
import { fetchWithTimeout } from "./timeout";
import { mediaSegura } from "./hyperframesTemplates";

export const GEMINI_OMNI_VIDEO_MODEL = "gemini-omni-1.1-flash" as const;

export const GEMINI_IMAGE_MODELS = [
  "gemini-3.1-flash-lite-image",
  "gemini-nano-banana-2.1",
  "gemini-3-pro-image",
] as const;

export type GeminiImageModelId = (typeof GEMINI_IMAGE_MODELS)[number];

function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    for (let j = 0; j < sub.length; j++) binary += String.fromCharCode(sub[j]);
  }
  return btoa(binary);
}

function sanitizeOmniError(err: unknown, key: string, slotLabel = "Google Gemini"): Error {
  const raw = err instanceof Error ? err.message : String(err || "Erro desconhecido");
  const scrubbed = key ? raw.split(key).join("[REDACTED]") : raw;

  if (/401|UNAUTHENTICATED|API_KEY_INVALID|invalid api key/i.test(scrubbed)) {
    return new Error(
      `A chave ${slotLabel} foi recusada (HTTP 401). Verifique a chave em Configurações → Central de APIs ou alterne entre Gemini 1 e Gemini 2.`,
    );
  }
  if (/403|PERMISSION_DENIED/i.test(scrubbed)) {
    return new Error(
      `Permissão negada em ${slotLabel} (HTTP 403). Verifique se o faturamento/crédito mensal está vinculado ao projeto da chave ou alterne para a outra chave Gemini (Gemini 1 / Gemini 2).`,
    );
  }
  if (/429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(scrubbed)) {
    return new Error(
      `Cota ou crédito de ${slotLabel} esgotado (HTTP 429). Alterne imediatamente para a outra chave Gemini (Gemini 1 ↔ Gemini 2) para continuar sem esperar a renovação.`,
    );
  }
  return new Error(`Falha em ${slotLabel} (Omni Flash 1.1): ${scrubbed.slice(0, 260)}`);
}

export const MAX_OMNI_REFERENCE_IMAGES = 3;

export function sanitizeOmniReferenceImages(value: unknown): string[] {
  if (!value || !Array.isArray(value)) return [];
  const valid: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (
      trimmed.startsWith("data:image/") ||
      trimmed.startsWith("https://") ||
      trimmed.startsWith("http://") ||
      trimmed.startsWith("/media/")
    ) {
      if (!valid.includes(trimmed)) valid.push(trimmed);
    }
    if (valid.length >= MAX_OMNI_REFERENCE_IMAGES) break;
  }
  return valid;
}

async function fetchImageAsInlineBase64(
  urlOrDataUri: string,
  origin?: string,
): Promise<{ data: string; mime_type: string } | null> {
  const raw = String(urlOrDataUri || "").trim();
  if (!raw) return null;

  // Suporta data:image/... enviado diretamente do aparelho do usuário
  const dataMatch = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
  if (dataMatch) {
    const mime_type = dataMatch[1].toLowerCase();
    const data = dataMatch[2].replace(/\s+/g, "");
    if (data.length > 0 && data.length <= 14 * 1024 * 1024) {
      return { data, mime_type };
    }
    return null;
  }

  // Suporta /media/... da Biblioteca de Mídia local ou URL HTTPS
  const resolvedUrl =
    raw.startsWith("/media/") && origin
      ? `${origin.replace(/\/$/, "")}${raw}`
      : raw;

  const safe =
    mediaSegura(resolvedUrl) ||
    (resolvedUrl.startsWith("https://") || resolvedUrl.startsWith("http://") ? resolvedUrl : null);
  if (!safe) return null;
  try {
    const res = await fetchWithTimeout(safe, { method: "GET" }, 20_000);
    if (!res.ok) return null;
    const contentType = (res.headers.get("content-type") || "image/png").split(";")[0].trim() || "image/png";
    const buffer = await res.arrayBuffer();
    if (!buffer.byteLength || buffer.byteLength > 10 * 1024 * 1024) return null;
    return {
      data: bytesToBase64(new Uint8Array(buffer)),
      mime_type: contentType,
    };
  } catch {
    return null;
  }
}

export function isGeminiOmniVideoModel(model?: string): boolean {
  const m = String(model || "").trim().toLowerCase();
  return (
    m === "gemini-omni-1.1-flash" ||
    m === "google/gemini-omni-flash-1-1" ||
    m === "gemini-omni-video" ||
    m.startsWith("gemini-omni")
  );
}

export function isGeminiImageModel(model?: string): boolean {
  const m = String(model || "").trim().toLowerCase();
  return (
    m === "gemini-3.1-flash-lite-image" ||
    m === "gemini-nano-banana-2.1" ||
    m === "gemini-3-pro-image" ||
    m.startsWith("gemini-image")
  );
}

export interface OmniFlashVideoRequest {
  prompt: string;
  key: string;
  slotLabel?: string;
  aspectRatio?: string;
  durationSeconds?: number;
  resolution?: "360p" | "720p" | "1080p" | "4k";
  imageUrls?: string[];
  origin?: string;
  previousInteractionId?: string;
  store?: boolean;
}

export interface OmniFlashVideoResult {
  bytes: Uint8Array;
  mimeType: string;
  interactionId?: string;
  model: typeof GEMINI_OMNI_VIDEO_MODEL;
}

/**
 * Gera vídeo MP4 com `gemini-omni-1.1-flash` via Interactions API (`ai.interactions.create`).
 * Aceita prompt de texto puro (Text-to-Video), imagem inicial/referências (Image-to-Video, até 3 imagens)
 * ou continuação de vídeo anterior (`previousInteractionId`).
 */
export async function generateOmniFlashVideo(params: OmniFlashVideoRequest): Promise<OmniFlashVideoResult> {
  const cleanPrompt = String(params.prompt || "").replace(/\s+/g, " ").trim();
  if (!cleanPrompt) {
    throw new Error("Descreva o vídeo que o Gemini Omni Flash 1.1 deve gerar.");
  }

  const ai = new GoogleGenAI({
    apiKey: params.key.trim(),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });

  const aspectRatio: "16:9" | "9:16" = params.aspectRatio === "16:9" ? "16:9" : "9:16";
  const clampedSeconds = Math.max(2, Math.min(10, Math.round(Number(params.durationSeconds) || 5)));
  const duration: "5s" | "10s" = clampedSeconds > 5 ? "10s" : "5s";
  const resolution = params.resolution || "720p";

  const inlineImages: Array<{ type: "image"; mime_type: string; data: string }> = [];
  if (Array.isArray(params.imageUrls) && params.imageUrls.length > 0) {
    const loaded = await Promise.all(
      params.imageUrls.slice(0, MAX_OMNI_REFERENCE_IMAGES).map((u) => fetchImageAsInlineBase64(u, params.origin)),
    );
    for (const item of loaded) {
      if (item) {
        inlineImages.push({
          type: "image",
          mime_type: item.mime_type,
          data: item.data,
        });
      }
    }
  }

  const inputPayload =
    inlineImages.length > 0
      ? [
          ...inlineImages,
          {
            type: "text" as const,
            text: cleanPrompt,
          },
        ]
      : cleanPrompt;

  const createForModel = (modelId: string) =>
    ai.interactions.create(
      {
        model: modelId,
        input: inputPayload,
        ...(params.previousInteractionId ? { previous_interaction_id: params.previousInteractionId } : {}),
        background: false,
        store: params.store === true,
        stream: false,
        response_format: {
          type: "video",
          aspect_ratio: aspectRatio,
          duration,
          resolution,
        },
      },
      { timeout: 300_000 },
    );

  try {
    let interaction;
    try {
      interaction = await createForModel(GEMINI_OMNI_VIDEO_MODEL);
    } catch (primaryErr) {
      const rawMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      if (/\b404\b|not[_\s-]?found|is not found/i.test(rawMsg)) {
        interaction = await createForModel("gemini-omni-1.2-flash");
      } else {
        throw primaryErr;
      }
    }

    const videoPart = interaction.output_video;
    if (videoPart?.data) {
      const bytes = base64ToBytes(videoPart.data);
      if (bytes.byteLength > 0) {
        return {
          bytes,
          mimeType: videoPart.mime_type || "video/mp4",
          interactionId: interaction.id,
          model: GEMINI_OMNI_VIDEO_MODEL,
        };
      }
    }

    if (videoPart?.uri) {
      const res = await fetchWithTimeout(videoPart.uri, { method: "GET" }, 60_000);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        if (buf.byteLength > 0) {
          return {
            bytes: new Uint8Array(buf),
            mimeType: videoPart.mime_type || res.headers.get("content-type") || "video/mp4",
            interactionId: interaction.id,
            model: GEMINI_OMNI_VIDEO_MODEL,
          };
        }
      }
    }

    // Fallback: procura em interaction.steps por conteúdo de vídeo
    for (const step of interaction.steps || []) {
      if (step.type === "model_output") {
        const videoContent = step.content?.find((c) => c.type === "video") as
          | { type: "video"; data?: string; uri?: string; mime_type?: string }
          | undefined;
        if (videoContent?.data) {
          const bytes = base64ToBytes(videoContent.data);
          if (bytes.byteLength > 0) {
            return {
              bytes,
              mimeType: videoContent.mime_type || "video/mp4",
              interactionId: interaction.id,
              model: GEMINI_OMNI_VIDEO_MODEL,
            };
          }
        }
      }
    }

    throw new Error("O Gemini Omni Flash 1.1 concluiu a chamada mas não devolveu dados de vídeo.");
  } catch (err) {
    throw sanitizeOmniError(err, params.key, params.slotLabel);
  }
}

export interface GeminiImageGenerateRequest {
  prompt: string;
  key: string;
  slotLabel?: string;
  model?: string;
  aspectRatio?: string;
  imageUrls?: string[];
  origin?: string;
}

export interface GeminiImageGenerateResult {
  bytes: Uint8Array;
  mimeType: string;
  base64: string;
  model: GeminiImageModelId;
}

/**
 * Gera imagem com `gemini-3.1-flash-lite-image` ou `gemini-nano-banana-2.1`
 * via Interactions API (`ai.interactions.create`) usando a chave Gemini ativa (1 ou 2).
 */
export async function generateGeminiImageBytes(
  params: GeminiImageGenerateRequest,
): Promise<GeminiImageGenerateResult> {
  const cleanPrompt = String(params.prompt || "").replace(/\s+/g, " ").trim();
  if (!cleanPrompt) {
    throw new Error("Escreva o prompt para gerar a imagem com Google Gemini.");
  }

  const requestedModel = String(params.model || "").trim();
  const model: GeminiImageModelId =
    requestedModel === "gemini-nano-banana-2.1"
      ? "gemini-nano-banana-2.1"
      : requestedModel === "gemini-3-pro-image"
        ? "gemini-3-pro-image"
        : "gemini-3.1-flash-lite-image";

  const ratioRaw = String(params.aspectRatio || "1:1").trim();
  const aspectRatio =
    ratioRaw === "9:16" || ratioRaw === "16:9" || ratioRaw === "4:3" || ratioRaw === "3:4"
      ? ratioRaw
      : ratioRaw === "1.91:1"
        ? "16:9"
        : "1:1";

  const ai = new GoogleGenAI({
    apiKey: params.key.trim(),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });

  const inlineImages: Array<{ type: "image"; mime_type: string; data: string }> = [];
  if (Array.isArray(params.imageUrls) && params.imageUrls.length > 0) {
    const loaded = await Promise.all(
      params.imageUrls.slice(0, MAX_OMNI_REFERENCE_IMAGES).map((u) => fetchImageAsInlineBase64(u, params.origin)),
    );
    for (const item of loaded) {
      if (item) {
        inlineImages.push({
          type: "image",
          mime_type: item.mime_type,
          data: item.data,
        });
      }
    }
  }

  const inputPayload =
    inlineImages.length > 0
      ? [
          ...inlineImages,
          {
            type: "text" as const,
            text: cleanPrompt,
          },
        ]
      : cleanPrompt;

  try {
    const interaction = await ai.interactions.create({
      model,
      input: inputPayload,
      store: false,
      response_modalities: ["image", "text"],
      generation_config: {
        image_config: {
          aspect_ratio: aspectRatio,
          ...(model === "gemini-nano-banana-2.1" || model === "gemini-3-pro-image" ? { image_size: "1K" } : {}),
        },
      },
    });

    const outputImg = interaction.output_image;
    if (outputImg?.data) {
      const bytes = base64ToBytes(outputImg.data);
      return {
        bytes,
        mimeType: outputImg.mime_type || "image/png",
        base64: outputImg.data,
        model,
      };
    }

    for (const step of interaction.steps || []) {
      if (step.type === "model_output") {
        const imgContent = step.content?.find((c) => c.type === "image") as
          | { type: "image"; data?: string; mime_type?: string }
          | undefined;
        if (imgContent?.data) {
          const bytes = base64ToBytes(imgContent.data);
          return {
            bytes,
            mimeType: imgContent.mime_type || "image/png",
            base64: imgContent.data,
            model,
          };
        }
      }
    }

    throw new Error("O Google Gemini respondeu sem dados de imagem.");
  } catch (err) {
    throw sanitizeOmniError(err, params.key, params.slotLabel);
  }
}
