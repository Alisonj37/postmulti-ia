// Cloudflare replacement for the Supabase "generate-image" edge function.
// Image RENDERING always goes through Kie.ai (same /image/generate + poll
// pattern as src/services/kieai.ts's generateAIImage/getTaskStatus — kept in
// sync with that client rather than inventing a second Kie.ai integration).
// Writing the (optional) enriched prompt from the raw post text still uses a
// text LLM — OpenAI if configured, else OpenRouter, else the raw post text is
// used as the prompt directly. Route: /api/generate-image

import { requireSession } from "../../cf-shared/session";

interface Env {
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const KIE_BASE = "https://api.kie.ai/api/v1";
type KieImageModel = "4o-image" | "flux-kontext" | "nano-banana";
type KieAspectRatio = "1:1" | "16:9" | "9:16" | "3:2" | "2:3";

// Kie.ai doesn't support LinkedIn's 1.91:1 — 16:9 is the closest fit it offers.
const ASPECT_TO_KIE: Record<string, KieAspectRatio> = {
  "1:1": "1:1",
  "9:16": "9:16",
  "16:9": "16:9",
  "1.91:1": "16:9",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

type Keys = { openai: string | null; openrouter: string | null; kieai: string | null };

async function chat(url: string, key: string, model: string, system: string, user: string, extraHeaders?: Record<string, string>): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...extraHeaders },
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

/** Best-effort: turn the raw post text into a richer image prompt. Never throws — falls back to the raw text if no text-model key is configured or the call fails. */
async function generateImagePrompt(postText: string, keys: Keys, ctx?: string): Promise<string> {
  const base =
    "You are a visual prompt engineer. Given a social media post text, create a single detailed English prompt for an AI image generator describing a visually striking, professional image. Output ONLY the image prompt.";
  const system = ctx ? `${base}\n\nIMPORTANT: part of a carousel set. ${ctx}. Keep a consistent visual style across images.` : base;
  const user = `Create a detailed image generation prompt for this social media post:\n\n${postText}`;

  try {
    if (keys.openai) {
      return await chat("https://api.openai.com/v1/chat/completions", keys.openai, "gpt-5.5", system, user);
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
  // Fallback (no key configured, or the enrichment call failed): send the
  // clean post text — never the instruction wrapper built for the LLM call,
  // which would otherwise leak into the image prompt itself.
  return postText;
}

async function kieCreateImageTask(prompt: string, aspectRatio: string, apiKey: string, model: KieImageModel = "4o-image"): Promise<string> {
  const res = await fetch(`${KIE_BASE}/image/generate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt, aspect_ratio: ASPECT_TO_KIE[aspectRatio] || "1:1" }),
  });
  if (!res.ok) throw new Error(`Kie.ai (imagem) falhou ao criar tarefa: ${res.status} - ${await res.text()}`);
  const data = await res.json();
  const taskId = data.taskId || data.data?.taskId;
  if (!taskId) throw new Error("Kie.ai não retornou um taskId para a imagem");
  return taskId;
}

async function kiePollImageTask(taskId: string, apiKey: string, maxAttempts = 24, intervalMs = 3000): Promise<string> {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await fetch(`${KIE_BASE}/task/image/${taskId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (res.ok) {
      const data = await res.json();
      if (data.status === "completed" && data.resultUrl) return data.resultUrl;
      if (data.status === "failed") throw new Error("Kie.ai falhou ao gerar a imagem.");
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error("Tempo esgotado aguardando a imagem do Kie.ai. Tente novamente.");
}

async function generateImage(prompt: string, aspectRatio: string, keys: Keys): Promise<string> {
  if (!keys.kieai) throw new Error("Chave Kie.ai não configurada. Adicione em Configurações para gerar imagens com IA.");
  const taskId = await kieCreateImageTask(prompt, aspectRatio, keys.kieai);
  return kiePollImageTask(taskId, keys.kieai);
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
      openrouter: (b.openrouterApiKey || "").trim() || null,
      kieai: (b.kieaiApiKey || "").trim() || null,
    };
    const aspectRatio = b.aspectRatio || "1:1";
    const count = Math.min(Math.max(b.quantity || 1, 1), 10);
    // Some callers (carousel cover/CTA slides, Talking Objects character art)
    // already send a complete, hand-written image-generation prompt — not
    // raw post text. Running that through the "turn this post into a prompt"
    // enrichment step would misinterpret the finished prompt as the post
    // being described. Those callers set rawPrompt to skip enrichment.
    const rawPrompt = b.rawPrompt === true;

    // Run every slide's prompt-write + Kie.ai create-and-poll concurrently —
    // sequentially, up to 10 slides each waiting up to ~72s for Kie.ai would
    // add up to 12 minutes on one request, which real browsers/proxies can
    // time out on well before Cloudflare itself would.
    const imageUrls = await Promise.all(
      Array.from({ length: count }, async (_, i) => {
        const ctx = count > 1 ? `This is slide ${i + 1} of ${count}. Unique focus per slide, consistent style.` : undefined;
        const imagePrompt = rawPrompt ? prompt.trim() : await generateImagePrompt(prompt.trim(), keys, ctx);
        return generateImage(imagePrompt, aspectRatio, keys);
      })
    );
    return json(count === 1 ? { imageUrl: imageUrls[0] } : { imageUrls });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
