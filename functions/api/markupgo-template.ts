// Diagnóstico dos templates hospedados no MarkupGo: quais variáveis eles usam.
// Rota: /api/markupgo-template            → inspeciona capa, conteúdo e CTA
//       /api/markupgo-template?id=<id>    → inspeciona um template específico
//
// Roda no Cloudflare, que alcança api.markupgo.com — diferente do ambiente de
// desenvolvimento, onde o host é bloqueado. É por isso que este diagnóstico
// existe do lado do servidor e não como um teste local.

import { requireSession } from "../../cf-shared/session";
import { inspectTemplate, type TemplateInspection } from "../../cf-shared/markupgoInspect";
import {
  MARKUPGO_TEMPLATE_KEY_NAMES,
  SLIDE_KINDS,
  resolveTemplateIds,
  type SlideKind,
} from "../../cf-shared/markupgoTemplates";

interface KVNamespace {
  get(key: string): Promise<string | null>;
}
interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

async function storedKeys(env: Env): Promise<Record<string, string>> {
  if (!env.PMIA_KV) return {};
  try {
    const blob = await env.PMIA_KV.get("api_keys");
    return blob ? (JSON.parse(blob) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const keys = await storedKeys(env);
  const apiKey = keys.markupgo;
  if (!apiKey) return json({ error: "MarkupGo não configurado. Defina a chave em Configurações." }, 400);

  const explicitId = new URL(request.url).searchParams.get("id");
  if (explicitId) {
    return json({ templates: { custom: await inspectTemplate(apiKey, explicitId) } });
  }

  const ids = resolveTemplateIds(
    Object.fromEntries(
      SLIDE_KINDS.map((kind) => [kind, keys[MARKUPGO_TEMPLATE_KEY_NAMES[kind]]]),
    ) as Partial<Record<SlideKind, string>>,
  );

  const results = await Promise.all(SLIDE_KINDS.map((kind) => inspectTemplate(apiKey, ids[kind])));
  const templates: Record<string, TemplateInspection> = {};
  SLIDE_KINDS.forEach((kind, i) => {
    templates[kind] = results[i];
  });

  return json({ templates });
};
