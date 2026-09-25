// Cloudflare replacement for the Supabase "generate-image" edge function.
// Image RENDERING goes through Kie.ai via the shared client in
// cf-shared/kieai.ts. Writing the (optional) enriched prompt from the raw
// post text still uses a text LLM — OpenAI if configured, else OpenRouter,
// else the raw post text is used as the prompt directly.
// Route: /api/generate-image

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { type KVNamespace } from "../../cf-shared/kvStore";
import { generateKieImage, type KieAspectRatio } from "../../cf-shared/kieai";
import { generateFreeImage, FREE_ENGINE, type WorkersAiBinding } from "../../cf-shared/workersAi";
import { chatCompletionBody } from "../../cf-shared/openaiChat";
import { DEFAULT_SERVER_MODEL } from "../../cf-shared/aiModels";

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

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

type Keys = { openai: string | null; openrouter: string | null; kieai: string | null };

async function chat(url: string, key: string, model: string, system: string, user: string, extraHeaders?: Record<string, string>): Promise<string> {
  const vendor = url.includes("openrouter.ai") ? "openrouter" : "openai";
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...extraHeaders },
    // 1500, not 300: reasoning tokens come out of the same budget, and a
    // prompt that runs out mid-thought returns empty — which silently
    // degraded every generated image to the raw post text as its prompt.
    body: JSON.stringify(
      chatCompletionBody(vendor, {
        model,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        maxTokens: 1500,
        temperature: 0.7,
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
  // Written as explicit rules rather than a one-line brief. The two failures
  // this addresses are images that ignore what the post is about, and images
  // that look amateurish: the first comes from prompts that echo the post's
  // wording instead of naming a subject, the second from prompts that never
  // state a lens, a light or a composition.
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

async function generateImage(prompt: string, aspectRatio: string, keys: Keys): Promise<string> {
  if (!keys.kieai) throw new Error("Chave Kie.ai não configurada. Adicione em Configurações para gerar imagens com IA.");
  return generateKieImage(keys.kieai, { prompt, aspectRatio: ASPECT_TO_KIE[aspectRatio] || "1:1" });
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

  try {
    const b = await request.json();
    const prompt: string = b.prompt;
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return json({ error: "Escreva o conteúdo do post primeiro" }, 400);
    }
    const keys: Keys = {
      openai: await getStoredKey(kv, "openai"),
      openrouter: await getStoredKey(kv, "openrouter"),
      kieai: await getStoredKey(kv, "kieai"),
    };
    const aspectRatio = b.aspectRatio || "1:1";
    const count = Math.min(Math.max(b.quantity || 1, 1), 10);
    // Some callers (carousel cover/CTA slides, Talking Objects character art)
    // already send a complete, hand-written image-generation prompt — not
    // raw post text. Running that through the "turn this post into a prompt"
    // enrichment step would misinterpret the finished prompt as the post
    // being described. Those callers set rawPrompt to skip enrichment.
    const rawPrompt = b.rawPrompt === true;

    // "workers-ai" renders on Cloudflare's free daily allocation instead of
    // Kie.ai. Prompt enrichment is unchanged — only the renderer differs.
    const free = b.engine === FREE_ENGINE;
    const freeModel = typeof b.model === "string" && b.model.startsWith("@cf/") ? b.model : undefined;
    const cloudinary = free
      ? {
          cloud: await getStoredKey(kv, "cloudinary_cloud"),
          preset: await getStoredKey(kv, "cloudinary_preset"),
        }
      : null;

    // Run every slide's prompt-write + create-and-poll concurrently —
    // sequentially, up to 10 slides each waiting up to ~72s for Kie.ai would
    // add up to 12 minutes on one request, which real browsers/proxies can
    // time out on well before Cloudflare itself would.
    const imageUrls = await Promise.all(
      Array.from({ length: count }, async (_, i) => {
        const ctx = count > 1 ? `This is slide ${i + 1} of ${count}. Unique focus per slide, consistent style.` : undefined;
        const imagePrompt = rawPrompt ? prompt.trim() : await generateImagePrompt(prompt.trim(), keys, ctx);
        return cloudinary
          ? generateFreeImage(env.AI, cloudinary, { prompt: imagePrompt, aspectRatio, model: freeModel })
          : generateImage(imagePrompt, aspectRatio, keys);
      })
    );
    return json(count === 1 ? { imageUrl: imageUrls[0] } : { imageUrls });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
