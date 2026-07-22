// Cloudflare replacement for the Supabase "generate-image" edge function.
// Generates image(s) from post text via OpenAI DALL-E or Google Imagen, using
// keys sent in the request body (managed in Settings). Route: /api/generate-image

import { requireSession } from "../../cf-shared/session";

interface Env {
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

// gpt-image-1 supported sizes (DALL-E 3's 1792 sizes are not valid here).
const ASPECT_TO_SIZE: Record<string, string> = {
  "1:1": "1024x1024",
  "9:16": "1024x1536",
  "16:9": "1536x1024",
  "1.91:1": "1536x1024",
};

const OPENAI_IMAGE_MODEL = "gpt-image-1";
const VALID_QUALITY = ["low", "medium", "high", "auto"];

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

type Keys = { openai: string | null; gemini: string | null; groq: string | null };

async function chat(url: string, key: string, model: string, system: string, user: string): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      max_tokens: 300,
      temperature: 0.7,
    }),
  });
  if (!res.ok) throw new Error(`Geração de prompt falhou: ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || user;
}

async function generateImagePrompt(postText: string, provider: string, modelId: string, keys: Keys, ctx?: string): Promise<string> {
  const base =
    "You are a visual prompt engineer. Given a social media post text, create a single detailed English prompt for an AI image generator describing a visually striking, professional image. Output ONLY the image prompt.";
  const system = ctx ? `${base}\n\nIMPORTANT: part of a carousel set. ${ctx}. Keep a consistent visual style across images.` : base;
  const user = `Create a detailed image generation prompt for this social media post:\n\n${postText}`;

  if (provider === "openai") {
    if (!keys.openai) throw new Error("Chave OpenAI não configurada. Adicione em Configurações.");
    return chat("https://api.openai.com/v1/chat/completions", keys.openai, "gpt-4.1-mini", system, user);
  }
  if (provider === "groq") {
    if (!keys.groq) throw new Error("Chave Groq não configurada. Adicione em Configurações.");
    return chat("https://api.groq.com/openai/v1/chat/completions", keys.groq, modelId, system, user);
  }
  if (!keys.gemini) throw new Error("Chave Gemini não configurada. Adicione em Configurações.");
  return chat("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", keys.gemini, modelId, system, user);
}

async function generateImage(prompt: string, provider: string, keys: Keys, aspectRatio?: string, quality?: string, imageStyle?: string): Promise<string> {
  const size = ASPECT_TO_SIZE[aspectRatio || "1:1"] || "1024x1024";
  if (provider === "openai") {
    if (!keys.openai) throw new Error("Chave OpenAI não configurada. Adicione em Configurações.");
    // gpt-image-1: returns base64 (no url), no "style" param, quality is low/medium/high/auto.
    const body: Record<string, unknown> = { model: OPENAI_IMAGE_MODEL, prompt, n: 1, size };
    if (quality && VALID_QUALITY.includes(quality)) body.quality = quality;
    void imageStyle; // not supported by gpt-image-1
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${keys.openai}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Geração de imagem (OpenAI) falhou: ${res.status} - ${await res.text()}`);
    const data = await res.json();
    const item = data.data?.[0];
    if (item?.b64_json) return `data:image/png;base64,${item.b64_json}`;
    if (item?.url) return item.url;
    throw new Error("Nenhuma imagem retornada pela OpenAI");
  }
  if (!keys.gemini) throw new Error("Chave Gemini não configurada. Adicione em Configurações.");
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-001:predict?key=${keys.gemini}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instances: [{ prompt }], parameters: { sampleCount: 1, aspectRatio: aspectRatio || "1:1" } }),
    }
  );
  if (!res.ok) throw new Error(`Imagen falhou: ${res.status}`);
  const data = await res.json();
  const b64 = data.predictions?.[0]?.bytesBase64Encoded;
  if (!b64) throw new Error("Nenhuma imagem retornada pelo Imagen");
  return `data:image/png;base64,${b64}`;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const b = await request.json();
    const prompt: string = b.prompt;
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return json({ error: "Escreva o conteúdo do post primeiro" }, 400);
    }
    const keys: Keys = {
      openai: (b.openaiApiKey || "").trim() || null,
      gemini: (b.geminiApiKey || "").trim() || null,
      groq: (b.groqApiKey || "").trim() || null,
    };
    const provider = b.provider || "gemini";
    const modelId = b.modelId || "gemini-2.5-flash";
    const count = Math.min(Math.max(b.quantity || 1, 1), 10);

    const imageUrls: string[] = [];
    for (let i = 0; i < count; i++) {
      const ctx = count > 1 ? `This is slide ${i + 1} of ${count}. Unique focus per slide, consistent style.` : undefined;
      const imagePrompt = await generateImagePrompt(prompt.trim(), provider, modelId, keys, ctx);
      imageUrls.push(await generateImage(imagePrompt, provider, keys, b.aspectRatio, b.quality, b.imageStyle));
    }
    return json(count === 1 ? { imageUrl: imageUrls[0] } : { imageUrls });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
