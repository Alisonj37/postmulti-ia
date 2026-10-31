// Endpoint de inspeção, catálogo e execução direta do Agente Hermes (/api/hermes-agent).
// Aceita tanto a sessão autenticada do painel (Settings / MeuMcp) quanto o token
// Bearer do MCP/Hermes, garantindo paridade total com as 84+ ferramentas do servidor MCP.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { ehDono } from "../../cf-shared/contas";
import { chaveGuardada } from "../../cf-shared/chavesDaConta";
import { planoEfetivo } from "../../cf-shared/recursosDoPlano";
import {
  HERMES_CATEGORIES,
  buildHermesConfigYaml,
  categorizeMcpTool,
  filterHermesTools,
  formatHermesToolResponseXml,
  parseHermesToolCallPayload,
  toHermesXmlToolsPrompt,
  toOpenAiFunctionTools,
} from "../../cf-shared/hermesAgent";
import { buildUniversalPostMultiSkillMarkdown } from "../../cf-shared/universalSkillPack";
import { callTool, ferramentasDoPlano, type Env as McpEnv } from "../_middleware";

type Env = McpEnv & AcessoEnv;

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, x-api-key, x-hermes-token",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const identidade = await identificar(request, env);
  if (!identidade) {
    return json({ error: "Não autorizado" }, 401);
  }
  if (!identidade.veredito.liberado) {
    return json({ error: identidade.veredito.texto, motivo: identidade.veredito.motivo }, 403);
  }

  const kv = kvDoPedido(env, identidade);
  const donoConfigurado = Boolean((env.PMIA_DONO_EMAIL || "").trim());
  const souDono = identidade.conta ? ehDono(identidade.conta, env) : true;
  const plano = planoEfetivo({
    conta: identidade.conta ? { plano: identidade.conta.plano } : null,
    dono: souDono,
    donoConfigurado,
  });

  let scopedEnv: McpEnv = {
    ...env,
    PMIA_KV: kv,
    PMIA_ACCOUNT_PLAN: plano,
  };
  if (identidade.conta) {
    scopedEnv = {
      ...scopedEnv,
      PMIA_ACCOUNT_SCOPE: identidade.conta.id,
      ZERNIO_API_KEY: await chaveGuardada(kv, "zernio"),
    };
  }

  const url = new URL(request.url);
  const origin = url.origin;
  const availableTools = ferramentasDoPlano(plano);

  if (request.method === "GET") {
    const category = url.searchParams.get("category");
    const query = url.searchParams.get("q");
    const format = (url.searchParams.get("format") || "mcp").toLowerCase();
    const filtered = filterHermesTools(availableTools, { category, query });

    const countsByCategory: Record<string, number> = {};
    for (const c of HERMES_CATEGORIES) countsByCategory[c.id] = 0;
    for (const t of availableTools) {
      const cat = categorizeMcpTool(t.name);
      countsByCategory[cat] = (countsByCategory[cat] || 0) + 1;
    }

    return json({
      ok: true,
      agent: "hermes",
      plan: plano,
      totalTools: availableTools.length,
      matchedTools: filtered.length,
      categories: HERMES_CATEGORIES,
      countsByCategory,
      endpoints: {
        hermesGateway: `${origin}/hermes-agent`,
        hermesTools: `${origin}/hermes-agent/tools`,
        hermesCall: `${origin}/hermes-agent/call`,
        hermesSkillMd: `${origin}/hermes-agent/universal-skill.md`,
        hermesConfigYaml: `${origin}/hermes-agent/config.yaml`,
        hermesOpenApi: `${origin}/hermes-agent/openapi.json`,
        mcpServer: `${origin}/mcp-server`,
      },
      configYamlTemplate: buildHermesConfigYaml(origin, "SEU_TOKEN"),
      skillMarkdownTemplate: buildUniversalPostMultiSkillMarkdown(origin, availableTools, "SEU_TOKEN", "universal"),
      ...(format === "hermes_xml"
        ? { systemPromptXml: toHermesXmlToolsPrompt(filtered) }
        : {}),
      tools:
        format === "openai"
          ? toOpenAiFunctionTools(filtered)
          : filtered.map((t) => ({
              name: t.name,
              category: categorizeMcpTool(t.name),
              description: t.description,
              requiredParams: Array.isArray((t.inputSchema as { required?: string[] })?.required)
                ? (t.inputSchema as { required: string[] }).required
                : [],
            })),
    });
  }

  if (request.method === "POST") {
    let body: unknown = null;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Corpo JSON inválido" }, 400);
    }

    const calls = parseHermesToolCallPayload(body);
    if (calls.length === 0) {
      return json(
        {
          error:
            'Nenhuma ferramenta informada. Envie {"name": "list_accounts", "arguments": {}} ou tag <tool_call>.',
        },
        400,
      );
    }

    const results = [];
    for (const call of calls) {
      const startedAt = Date.now();
      try {
        const result = await callTool(scopedEnv, call.name, call.arguments, origin);
        results.push({
          id: call.id,
          name: call.name,
          ok: true,
          latencyMs: Date.now() - startedAt,
          result,
          toolResponseXml: formatHermesToolResponseXml(call.name, result),
        });
      } catch (e) {
        const errMsg = e instanceof Error ? e.message : "Erro ao executar ferramenta";
        results.push({
          id: call.id,
          name: call.name,
          ok: false,
          latencyMs: Date.now() - startedAt,
          error: errMsg,
          toolResponseXml: formatHermesToolResponseXml(call.name, { error: errMsg }),
        });
      }
    }

    return json({
      ok: results.every((r) => r.ok),
      results,
    });
  }

  return json({ error: "Método não suportado" }, 405);
};
