// Central de Scraping — extract clean content from a URL, or search the web,
// via Jina AI, Firecrawl, Tavily or Exa. Keys are sent in the request body
// (managed in Settings), same pattern as generate-image.ts. Route: /api/scrape

import { requireSession } from "../../cf-shared/session";
import { extractUrl, searchQuery, extractAuto, searchAuto, PROVIDERS, type ScrapeKeys, type Provider, type SearchTopic } from "../../cf-shared/scraping";

interface Env {
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

function isProvider(value: unknown): value is Provider {
  return typeof value === "string" && (PROVIDERS as readonly string[]).includes(value);
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const body = (await request.json()) as {
      mode?: "extract" | "search";
      provider?: string;
      target?: string;
      topic?: string;
      keys?: ScrapeKeys;
    };
    const mode = body.mode === "search" ? "search" : "extract";
    const target = String(body.target || "").trim();
    const keys = body.keys || {};

    if (!target) {
      return json({ error: mode === "search" ? "Informe a palavra-chave ou pergunta" : "Informe a URL" }, 400);
    }

    if (mode === "extract") {
      const result = isProvider(body.provider) ? await extractUrl(body.provider, target, keys) : await extractAuto(target, keys);
      return json({ ok: true, result });
    }

    const topic: SearchTopic =
      body.topic === "news" || body.topic === "finance" ? body.topic : "web";
    const results = isProvider(body.provider)
      ? await searchQuery(body.provider, target, keys, topic)
      : await searchAuto(target, keys, topic);
    return json({ ok: true, results });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
