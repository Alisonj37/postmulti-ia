// Central de Scraping — extract clean content from a URL, or search the web,
// via Jina AI, Firecrawl, Tavily or Exa. Keys are sent in the request body
// (managed in Settings), same pattern as generate-image.ts. Route: /api/scrape

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { extrairEconomizando, pesquisarEconomizando } from "../../cf-shared/economiaDeScraping";
import { extractUrl, searchQuery, PROVIDERS, type ScrapeKeys, type Provider, type SearchTopic } from "../../cf-shared/scraping";

type Env = AcessoEnv;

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

function errorStatus(message: string): number {
  if (/URL inválida|Informe|Configure a chave|Nenhum provedor|Digite uma palavra-chave/i.test(message)) return 400;
  if (/\b429\b|limite/i.test(message)) return 429;
  if (/\b(401|402|403)\b|cr[eé]dito|unauthori[sz]ed|billing|quota/i.test(message)) return 400;
  return 502;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  let body: {
    mode?: "extract" | "search";
    provider?: string;
    target?: string;
    topic?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Corpo JSON inválido" }, 400);
  }

  try {
    const mode = body.mode === "search" ? "search" : "extract";
    const target = String(body.target || "").trim();
    const kv = kvDoPedido(env, identidade);
    const blob = await kv?.get("api_keys");
    let stored: Record<string, string> = {};
    if (blob) {
      try {
        stored = JSON.parse(blob) as Record<string, string>;
      } catch {
        stored = {};
      }
    }
    const keys: ScrapeKeys = {
      jina: stored.jina,
      firecrawl: stored.firecrawl,
      tavily: stored.tavily,
      exa: stored.exa,
    };

    if (!target) {
      return json({ error: mode === "search" ? "Informe a palavra-chave ou pergunta" : "Informe a URL" }, 400);
    }

    if (mode === "extract") {
      const result = isProvider(body.provider) ? await extractUrl(body.provider, target, keys) : await extrairEconomizando(kv ?? undefined, target, keys);
      return json({ ok: true, result });
    }

    const topic: SearchTopic =
      body.topic === "news" || body.topic === "finance" ? body.topic : "web";
    const results = isProvider(body.provider)
      ? await searchQuery(body.provider, target, keys, topic)
      : (await pesquisarEconomizando(kv ?? undefined, target, keys, topic)).results;
    return json({ ok: true, results });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erro desconhecido";
    return json({ error: message }, errorStatus(message));
  }
};
