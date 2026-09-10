// Proxy autenticado para geração de texto. O navegador escolhe provedor/modelo,
// mas a credencial é resolvida exclusivamente no KV da própria conta.
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { chatCompletionBody } from "../../cf-shared/openaiChat";

type Provider = "openai" | "openrouter";
interface Env extends AcessoEnv {}

const PROVIDERS: Record<Provider, { url: string; key: string }> = {
  openai: { url: "https://api.openai.com/v1/chat/completions", key: "openai" },
  openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", key: "openrouter" },
};
const cors = { "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, content-type", Vary: "Origin" };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { ...cors, "content-type": "application/json" } });

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  try {
    const body = await request.json() as Record<string, unknown>;
    const provider: Provider = body.provider === "openrouter" ? "openrouter" : "openai";
    const model = String(body.model || "").trim();
    const prompt = String(body.prompt || "").trim();
    if (!model || !prompt) return json({ error: "Modelo e prompt são obrigatórios" }, 400);
    if (prompt.length > 60_000) return json({ error: "Prompt muito longo" }, 413);
    const kv = kvDoPedido(env, identidade);
    const raw = await kv?.get("api_keys");
    const key = raw ? String((JSON.parse(raw) as Record<string, string>)[PROVIDERS[provider].key] || "") : "";
    if (!key) return json({ error: "Chave " + provider + " não configurada." }, 400);
    const headers: Record<string, string> = { authorization: "Bearer " + key, "content-type": "application/json" };
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = new URL(request.url).origin;
      headers["X-Title"] = "PostMulti IA";
    }
    const response = await fetch(PROVIDERS[provider].url, {
      method: "POST",
      headers,
      body: JSON.stringify(chatCompletionBody(provider, {
        model,
        messages: [{ role: "user", content: prompt }],
        maxTokens: Math.min(Math.max(Number(body.maxTokens) || 1600, 64), 16_000),
        temperature: Math.min(Math.max(Number(body.temperature) || 0.8, 0), 2),
        reasoningEffort: "low",
      })),
    });
    const text = await response.text();
    if (!response.ok) return json({ error: "[" + provider + "/" + model + "] HTTP " + response.status + ": " + text.slice(0, 300) }, 502);
    const data = JSON.parse(text) as { choices?: Array<{ message?: { content?: string } }> };
    return json({ content: data.choices?.[0]?.message?.content?.trim() || "" });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 500);
  }
};
