// Server-side entry point for every Kie.ai generation started from the app's
// own pages (Criar Post, Vídeo com IA, Talking Objects).
//
// Previously the browser called api.kie.ai directly with the key pulled from
// localStorage. That had three problems at once: it shipped the API key to
// the browser, it depended on api.kie.ai sending permissive CORS headers, and
// it used endpoints that don't exist in Kie.ai's current API. Routing through
// this function fixes all three — the key stays server-side (read from the
// same Cloudflare KV blob as the other integrations) and the request shape
// lives in one audited place (cf-shared/kieai.ts).
//
// Route: /api/kie-generate   POST { kind: "image" | "video" | "talking", ... }

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { type KVNamespace } from "../../cf-shared/kvStore";
import {
  generateKieImage,
  generateKieVideo,
  generateKieTalkingVideo,
  type KieAspectRatio,
  type KieVideoAspectRatio,
} from "../../cf-shared/kieai";
import { generateFreeImage, FREE_ENGINE, type WorkersAiBinding } from "../../cf-shared/workersAi";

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

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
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

async function getKieKey(kv: KVDoPedido, fallback?: string): Promise<string | null> {
  if (fallback && fallback.trim()) return fallback.trim();
  return getStoredKey(kv, "kieai");
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // A geração usa a chave da Kie.ai do cliente.
  const kv = kvDoPedido(env, identidade);

  try {
    const b = (await request.json()) as Record<string, unknown>;
    const kind = String(b.kind ?? "");

    // The free engine runs on the Workers AI binding, so it needs no Kie.ai
    // key at all — this branch has to come before the key check below.
    if (kind === "image" && b.engine === FREE_ENGINE) {
      const prompt = String(b.prompt ?? "").trim();
      if (!prompt) return json({ error: "O prompt é obrigatório." }, 400);
      const [cloud, preset] = await Promise.all([
        getStoredKey(kv, "cloudinary_cloud"),
        getStoredKey(kv, "cloudinary_preset"),
      ]);
      const url = await generateFreeImage(env.AI, { cloud, preset }, {
        prompt,
        model: typeof b.model === "string" && b.model.startsWith("@cf/") ? b.model : undefined,
        aspectRatio: typeof b.aspectRatio === "string" ? b.aspectRatio : undefined,
      });
      return json({ url });
    }

    const apiKey = await getKieKey(kv, typeof b.kieaiApiKey === "string" ? b.kieaiApiKey : undefined);
    if (!apiKey) {
      return json({ error: "Chave Kie.ai não configurada. Adicione em Configurações." }, 400);
    }

    if (kind === "image") {
      const prompt = String(b.prompt ?? "").trim();
      if (!prompt) return json({ error: "O prompt é obrigatório." }, 400);
      const url = await generateKieImage(apiKey, {
        prompt,
        model: typeof b.model === "string" ? b.model : undefined,
        aspectRatio: typeof b.aspectRatio === "string" ? (b.aspectRatio as KieAspectRatio) : undefined,
        inputImage: typeof b.inputImage === "string" && b.inputImage.trim() ? b.inputImage.trim() : undefined,
      });
      return json({ url });
    }

    if (kind === "video") {
      const prompt = String(b.prompt ?? "").trim();
      if (!prompt) return json({ error: "O prompt é obrigatório." }, 400);
      const url = await generateKieVideo(apiKey, {
        prompt,
        model: typeof b.model === "string" ? b.model : undefined,
        aspectRatio: typeof b.aspectRatio === "string" ? (b.aspectRatio as KieVideoAspectRatio) : undefined,
        imageUrls: Array.isArray(b.imageUrls) ? b.imageUrls.map((u) => String(u)) : undefined,
        duration: Number(b.duration) === 10 ? 10 : 5,
      });
      return json({ url });
    }

    if (kind === "talking") {
      const imageUrl = String(b.imageUrl ?? "").trim();
      const audioUrl = String(b.audioUrl ?? "").trim();
      if (!imageUrl || !audioUrl) return json({ error: "imageUrl e audioUrl são obrigatórios." }, 400);
      const url = await generateKieTalkingVideo(apiKey, {
        imageUrl,
        audioUrl,
        prompt: typeof b.prompt === "string" ? b.prompt : undefined,
      });
      return json({ url });
    }

    return json({ error: `Tipo desconhecido: "${kind}". Use image, video ou talking.` }, 400);
  } catch (e) {
    // Kie.ai's own message is carried through verbatim — it names the model
    // when an id is wrong, which is the failure worth seeing.
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
