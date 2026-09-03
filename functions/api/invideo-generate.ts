// Cloudflare replacement for the Supabase "invideo-generate" edge function —
// CREATE step only. Cloudflare Workers can't poll for 5 minutes (subrequest/
// time limits), so this just starts the InVideo job and returns its id; the
// frontend polls /api/invideo-status. Route: /api/invideo-generate

import { requireSession } from "../../cf-shared/session";

interface Env {
  APP_PASSWORD?: string;
  /** Rollback-only switch. The InVideo UI is intentionally hidden. */
  INVIDEO_ENABLED?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

const STYLE_MAP: Record<string, string> = {
  educational: "educational, informative, clear explanations with data and facts",
  entertainment: "entertaining, fun, engaging with humor and dynamic pacing",
  sales: "persuasive, commercial, highlight benefits and call to action",
  motivational: "inspirational, energetic, uplifting with powerful quotes",
  kids: "child-friendly, colorful, playful with simple language",
  cartoon: "animated cartoon style, vibrant colors, fun characters",
};
const LANG_MAP: Record<string, string> = {
  "pt-BR": "Brazilian Portuguese",
  "en-US": "English",
  ht: "Haitian Creole",
  "es-ES": "Spanish",
  "fr-FR": "French",
};

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);
  if (env.INVIDEO_ENABLED !== "true") {
    return json({ error: "A integração InVideo está desativada. Use o Estúdio de Vídeo." }, 410);
  }

  try {
    const { topic, style, format, duration, language, invideoApiKey } = await request.json();
    if (!topic || !invideoApiKey) return json({ error: "Campos obrigatórios: topic, invideoApiKey" }, 400);

    const prompt = `Create a ${STYLE_MAP[style] || "educational"} video about: ${topic}. Language: ${
      LANG_MAP[language] || "Brazilian Portuguese"
    }. Duration: approximately ${duration} seconds.`;

    const createRes = await fetch("https://api.invideo.io/v1/videos", {
      method: "POST",
      headers: { Authorization: `Bearer ${invideoApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt,
        aspect_ratio: format,
        duration: parseInt(String(duration)),
        language,
      }),
    });
    if (!createRes.ok) {
      return json({ error: `InVideo [${createRes.status}]: ${await createRes.text()}` }, 500);
    }
    const createData = await createRes.json();
    const jobId = createData.id;
    if (!jobId) return json({ error: "InVideo não retornou o ID do job" }, 500);
    return json({ jobId });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
