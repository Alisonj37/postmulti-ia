// Cloudflare replacement for the Supabase "generate-image" edge function.
// Image RENDERING goes through Kie.ai via the shared client in
// cf-shared/kieai.ts. Writing the (optional) enriched prompt from the raw
// post text still uses a text LLM — OpenAI if configured, else OpenRouter,
// else the raw post text is used as the prompt directly.
// Route: /api/generate-image

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { podeHerdarChaveDoDono } from "../../cf-shared/chavesDaConta";
import { generateKieImage, type KieAspectRatio } from "../../cf-shared/kieai";
import { generateFreeImage, FREE_ENGINE, type WorkersAiBinding } from "../../cf-shared/workersAi";
import { chatCompletionBody } from "../../cf-shared/openaiChat";
import { DEFAULT_SERVER_MODEL } from "../../cf-shared/aiModels";
import { copyToBucket, type R2Bucket } from "../../cf-shared/mediaStore";
import { mediaSegura } from "../../cf-shared/hyperframesTemplates";

/** O KV já no escopo da conta — é o que estas funções auxiliares recebem. */
type KVDoPedido =
  | {
      get(key: string): Promise<string | null>;
      put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
    }
  | undefined;

interface Env extends AcessoEnv {
  /** Workers AI binding — free image engine. Absent until it's added in the Pages dashboard. */
  AI?: WorkersAiBinding;
  BYTEPLUS_API_KEY?: string;
  BYTEPLUS_API_BASE_URL?: string;
  BYTEPLUS_IMAGE_MODEL?: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  PMIA_MEDIA?: R2Bucket;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

// Kie.ai doesn't support LinkedIn's 1.91:1 — 16:9 is the closest fit it offers.
const ASPECT_TO_KIE: Record<string, KieAspectRatio> = {
  "1:1": "1:1",
  "9:16": "9:16",
  "16:9": "16:9",
  "1.91:1": "16:9",
};

const SEEDREAM_MODEL_IDS: Record<string, string> = {
  "seedream": "seedream-4-5-251128",
  "seedream-4.5": "seedream-4-5-251128",
  "bytedance-seedream-4.5": "seedream-4-5-251128",
  "seedream-4.0": "seedream-4-0-250828",
  "bytedance-seedream-4.0": "seedream-4-0-250828",
};

function resolveSeedreamModelId(model: string | undefined, fallback?: string): string {
  const key = (model || "").trim().toLowerCase();
  if (SEEDREAM_MODEL_IDS[key]) return SEEDREAM_MODEL_IDS[key];
  if (fallback && SEEDREAM_MODEL_IDS[fallback.trim().toLowerCase()]) {
    return SEEDREAM_MODEL_IDS[fallback.trim().toLowerCase()];
  }
  if (key.startsWith("seedream-") || key.startsWith("ep-")) return model!.trim();
  return fallback?.trim() || "seedream-4-5-251128";
}

function seedreamSizeForAspect(aspectRatio: string): string {
  if (aspectRatio === "16:9" || aspectRatio === "1.91:1") return "2560x1440";
  if (aspectRatio === "9:16") return "1440x2560";
  if (aspectRatio === "4:5") return "1728x2160";
  return "1920x1920";
}

function extractSeedreamUrl(payload: Record<string, unknown>): string | undefined {
  const seen = new Set<unknown>();
  const visit = (value: unknown): string | undefined => {
    if (!value || typeof value !== "object" || seen.has(value)) return undefined;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = visit(item);
        if (found) return found;
      }
      return undefined;
    }
    const item = value as Record<string, unknown>;
    for (const k of ["url", "image_url", "download_url"]) {
      if (typeof item[k] === "string" && item[k].length > 0) return item[k] as string;
    }
    for (const child of Object.values(item)) {
      const found = visit(child);
      if (found) return found;
    }
    return undefined;
  };
  return visit(payload.data) || visit(payload);
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

type Keys = {
  openai: string | null;
  openrouter: string | null;
  gemini: string | null;
  kieai: string | null;
  byteplus: string | null;
  byteplusBaseUrl: string | null;
  byteplusImageModel: string | null;
};

async function chat(url: string, key: string, model: string, system: string, user: string, extraHeaders?: Record<string, string>): Promise<string> {
  const vendor = url.includes("openrouter.ai")
    ? "openrouter"
    : url.includes("googleapis.com")
      ? "gemini"
      : "openai";
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...extraHeaders },
    // Com reasoningEffort: "low", o modelo não desperdiça milhares de tokens
    // em raciocínio oculto para escrever um prompt visual de 40-70 palavras.
    body: JSON.stringify(
      chatCompletionBody(vendor, {
        model,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        maxTokens: 500,
        temperature: 0.7,
        reasoningEffort: vendor === "openai" ? "low" : undefined,
      })
    ),
  });
  if (!res.ok) {
    throw new Error(`Geração de prompt falhou: ${res.status} ${(await res.text().catch(() => "")).slice(0, 160)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || user;
}

/** Best-effort: turn the raw post text into a richer image prompt. Never throws — falls back to the raw text if no text-model key is configured or the call fails. */
async function generateImagePrompt(postText: string, keys: Keys, ctx?: string): Promise<string> {
  const base = [
    "You are a professional art director writing prompts for a text-to-image model.",
    "Read the social media post and identify its concrete SUBJECT — the product, person, place, object or concept it is really about. The image must show that subject. Never illustrate the post's wording, hashtags, links or call to action.",
    "Then write ONE English prompt, 40-70 words, that specifies, in this order:",
    "1. the subject and what it is doing;",
    "2. the setting and the composition (camera angle, framing, depth of field);",
    "3. the lighting (e.g. soft window light, golden hour, studio softbox, dramatic rim light);",
    "4. the visual style and finish (e.g. editorial photography, 3D render, flat vector illustration), plus a quality cue such as sharp focus, high detail.",
    "Hard rules: no text, letters, numbers, logos or watermarks in the image. No collages, no split screens, no borders. One clear focal point.",
    "Output ONLY the prompt itself — no preamble, no quotes, no explanation.",
  ].join("\n");
  const system = ctx
    ? `${base}\n\nIMPORTANT: this is part of a carousel set. ${ctx}. Keep the same lighting, palette and style across every image so the set looks like one series.`
    : base;
  const user = `Write the image prompt for this social media post:\n\n${postText}`;

  try {
    if (keys.openai) {
      return await chat("https://api.openai.com/v1/chat/completions", keys.openai, DEFAULT_SERVER_MODEL, system, user);
    }
    if (keys.gemini) {
      return await chat(
        "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        keys.gemini,
        "gemini-2.5-flash",
        system,
        user,
      );
    }
    if (keys.openrouter) {
      return await chat("https://openrouter.ai/api/v1/chat/completions", keys.openrouter, "openrouter/auto", system, user, {
        "HTTP-Referer": "https://multipost-ai-suite.pages.dev",
        "X-Title": "PostMulti IA",
      });
    }
  } catch (err) {
    console.warn("[generate-image] Prompt enrichment failed, using raw text:", err);
  }
  return postText;
}

async function generateImage(prompt: string, aspectRatio: string, keys: Keys): Promise<string> {
  if (!keys.kieai) throw new Error("Chave Kie.ai não configurada. Adicione em Configurações para gerar imagens com IA.");
  return generateKieImage(keys.kieai, { prompt, aspectRatio: ASPECT_TO_KIE[aspectRatio] || "1:1" });
}

async function generateSeedreamImage(
  prompt: string,
  aspectRatio: string,
  model: string | undefined,
  keys: Keys,
  env: Env,
  origin: string,
): Promise<string> {
  if (!keys.byteplus) {
    throw new Error("Adicione sua chave do BytePlus (Seedream) em Configurações → APIs de IA para gerar imagens com o Seedream.");
  }
  const baseUrl = (keys.byteplusBaseUrl || "https://ark.ap-southeast.bytepluses.com/api/v3").replace(/\/$/, "");
  const selectedModel = resolveSeedreamModelId(model, keys.byteplusImageModel || undefined);
  const size = seedreamSizeForAspect(aspectRatio);

  const response = await fetch(`${baseUrl}/images/generations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${keys.byteplus}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: selectedModel,
      prompt,
      size,
      response_format: "url",
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const raw = payload.message || payload.error || payload.detail || payload;
    const msg = typeof raw === "string" ? raw : JSON.stringify(raw);
    throw new Error(`BytePlus Seedream (${response.status}): ${msg}`);
  }

  const remoteUrl = extractSeedreamUrl(payload);
  if (!remoteUrl) {
    throw new Error("BytePlus Seedream não devolveu a URL da imagem gerada.");
  }

  const safeUrl = mediaSegura(remoteUrl) || remoteUrl;
  if (env.PMIA_MEDIA && safeUrl) {
    try {
      const copied = await copyToBucket(env.PMIA_MEDIA, safeUrl, origin);
      if (copied?.url) return copied.url;
    } catch (err) {
      console.warn("[generate-image] Could not copy Seedream image to R2, returning remote URL:", err);
    }
  }
  return safeUrl;
}

/** The app stores every provider key in one KV blob under "api_keys". */
async function getStoredKey(kv: KVDoPedido, name: string): Promise<string | null> {
  if (!kv) return null;
  try {
    const blob = await kv.get("api_keys");
    if (!blob) return null;
    return (JSON.parse(blob) as Record<string, string>)[name] || null;
  } catch {
    return null;
  }
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // A geração usa a chave de API do cliente.
  const kv = kvDoPedido(env, identidade);
  const herdarEnv = podeHerdarChaveDoDono(env, identidade);

  try {
    const b = await request.json();
    const prompt: string = b.prompt;
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return json({ error: "Escreva o conteúdo do post primeiro" }, 400);
    }
    const keys: Keys = {
      openai: (await getStoredKey(kv, "openai")) || (herdarEnv ? env.OPENAI_API_KEY || null : null),
      openrouter: (await getStoredKey(kv, "openrouter")) || (herdarEnv ? env.OPENROUTER_API_KEY || null : null),
      gemini: (await getStoredKey(kv, "gemini")) || (herdarEnv ? env.GEMINI_API_KEY || null : null),
      kieai: await getStoredKey(kv, "kieai"),
      byteplus: (await getStoredKey(kv, "byteplus")) || (herdarEnv ? env.BYTEPLUS_API_KEY || null : null),
      byteplusBaseUrl:
        (await getStoredKey(kv, "byteplus_base_url")) || (herdarEnv ? env.BYTEPLUS_API_BASE_URL || null : null),
      byteplusImageModel:
        (await getStoredKey(kv, "byteplus_image_model")) || (herdarEnv ? env.BYTEPLUS_IMAGE_MODEL || null : null),
    };
    const aspectRatio = b.aspectRatio || "1:1";
    const count = Math.min(Math.max(b.quantity || 1, 1), 10);
    const rawPrompt = b.rawPrompt === true;

    const free = b.engine === FREE_ENGINE;
    const isSeedream =
      b.engine === "seedream" ||
      (typeof b.model === "string" && b.model.trim().toLowerCase().startsWith("seedream"));
    const freeModel = typeof b.model === "string" && b.model.startsWith("@cf/") ? b.model : undefined;
    const seedreamModel = typeof b.model === "string" ? b.model : undefined;
    const cloudinary = free
      ? {
          cloud: await getStoredKey(kv, "cloudinary_cloud"),
          preset: await getStoredKey(kv, "cloudinary_preset"),
        }
      : null;
    const origin = new URL(request.url).origin;

    const imageUrls = await Promise.all(
      Array.from({ length: count }, async (_, i) => {
        const ctx = count > 1 ? `This is slide ${i + 1} of ${count}. Unique focus per slide, consistent style.` : undefined;
        const imagePrompt = rawPrompt ? prompt.trim() : await generateImagePrompt(prompt.trim(), keys, ctx);
        if (cloudinary) {
          return generateFreeImage(env.AI, cloudinary, { prompt: imagePrompt, aspectRatio, model: freeModel });
        }
        if (isSeedream) {
          return generateSeedreamImage(imagePrompt, aspectRatio, seedreamModel, keys, env, origin);
        }
        return generateImage(imagePrompt, aspectRatio, keys);
      })
    );
    return json(count === 1 ? { imageUrl: imageUrls[0], imageUrls } : { imageUrls });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
