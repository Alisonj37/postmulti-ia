// Integração oficial do Agente Hermes (Nous Research Hermes Agent) com o PostMulti IA.
// Dá ao Agente Hermes acesso total às 84+ ferramentas do ecossistema PostMulti IA
// com paridade completa com o servidor MCP:
//   1. Transporte MCP HTTP / Streamable HTTP / SSE (para ~/.hermes/config.yaml e `hermes mcp add`)
//   2. Formato OpenAI Function Calling (`type: "function"`)
//   3. Protocolo nativo Hermes XML (`<tools>` / `<tool_call>` / `<tool_response>`)
//   4. Gerador de `SKILL.md` e `config.yaml` prontos para `~/.hermes/`
//   5. Normalização automática de nomes com namespace (`mcp__postmulti__<tool>`)

import type { ActivityCategory } from "./activityLog";

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export type HermesToolCategory =
  | "social"
  | "wordpress"
  | "content_studio"
  | "media_ai"
  | "video"
  | "automations";

export interface HermesCategoryMeta {
  id: HermesToolCategory;
  label: string;
  description: string;
}

export const HERMES_CATEGORIES: HermesCategoryMeta[] = [
  {
    id: "social",
    label: "Redes Sociais & Publicação Direta",
    description:
      "Zernio, Instagram, Facebook (Meta), YouTube, LinkedIn e TikTok — publicar, agendar, comentar e gerir canais.",
  },
  {
    id: "wordpress",
    label: "Gestão Completa de Sites WordPress",
    description:
      "Posts, páginas, categorias, menus, widgets, plugins, Rank Math SEO, robots.txt, IndexNow e arquivos de tema.",
  },
  {
    id: "content_studio",
    label: "Content Studio, SEO/AEO & Afiliados",
    description:
      "Artigos otimizados para SEO/AEO/GEO, busca de produtos Amazon, catálogo de links de afiliado, lotes e Search Console.",
  },
  {
    id: "media_ai",
    label: "Imagem IA, Carrossel, Criativos & Acervo",
    description:
      "Workers AI (grátis), Kie.ai, carrosséis MarkupGo, Social Cards, Robô de Criativos de venda e biblioteca R2.",
  },
  {
    id: "video",
    label: "Estúdio de Vídeo, Voz, Legendas & Séries",
    description:
      "Veo 3.1, BytePlus Seedance, Talking Objects, narração TTS, legendas karaokê Whisper/FFmpeg, editor Pro e séries.",
  },
  {
    id: "automations",
    label: "Automações, Perfis, Scraping & Analytics",
    description:
      "Regras de repost/webhook, múltiplos perfis de clientes, métricas diretas, Central de Scraping e Inteligência Viral.",
  },
];

/**
 * Remove prefixos de namespace que o Agente Hermes ou pontes MCP adicionam
 * automaticamente (ex.: `mcp__postmulti__create_post` -> `create_post`).
 */
export function normalizeHermesToolName(rawName: string): string {
  const trimmed = String(rawName || "").trim();
  if (!trimmed) return "";
  // Padrão do Hermes Agent: mcp__<server_name>__<tool_name>
  const mcpMatch = /^mcp__[a-zA-Z0-9_-]+__(.+)$/.exec(trimmed);
  if (mcpMatch) return mcpMatch[1];
  // Padrão alternativo: postmulti__<tool_name> ou hermes__<tool_name>
  const prefixMatch = /^(?:postmulti(?:_ia)?|hermes)__(.+)$/i.exec(trimmed);
  if (prefixMatch) return prefixMatch[1];
  return trimmed;
}

/**
 * Classifica qualquer ferramenta do MCP em uma das 6 categorias funcionais do Agente Hermes.
 */
export function categorizeMcpTool(toolName: string): HermesToolCategory {
  const name = normalizeHermesToolName(toolName);

  if (
    name.includes("wordpress") ||
    name.includes("theme_file") ||
    name === "list_sites" ||
    name === "publish_article" ||
    name === "ping_indexnow"
  ) {
    return "wordpress";
  }

  if (
    name === "create_article" ||
    name === "search_products" ||
    name.includes("affiliate") ||
    name.includes("content_") ||
    name.includes("editorial") ||
    name.includes("search_console") ||
    name.includes("gsc") ||
    name.includes("interlink") ||
    name.includes("technical_seo")
  ) {
    return "content_studio";
  }

  if (
    name.includes("video") ||
    name.includes("hyperframes") ||
    name.includes("render") ||
    name.includes("subtitle") ||
    name === "generate_speech"
  ) {
    return "video";
  }

  if (
    name.includes("image") ||
    name.includes("carousel") ||
    name.includes("social_card") ||
    name.includes("criativos") ||
    name.includes("media")
  ) {
    return "media_ai";
  }

  if (
    name.includes("automation") ||
    name.includes("profile") ||
    name.includes("analytics") ||
    name.includes("scrape") ||
    name === "search_web" ||
    name.includes("viral")
  ) {
    return "automations";
  }

  return "social";
}

/**
 * Mapeia o nome da ferramenta executada pelo Agente Hermes / MCP para a categoria
 * correspondente do Activity Log (`post_creation`, `automation_trigger`, `account_connection`).
 */
export function mapToolToActivityCategory(toolName: string): ActivityCategory {
  const name = normalizeHermesToolName(toolName);
  if (
    name.includes("automation") ||
    name.includes("viral") ||
    name.includes("scrape") ||
    name === "search_web"
  ) {
    return "automation_trigger";
  }
  if (
    name.includes("account") ||
    name.includes("profile") ||
    name.includes("plugin") ||
    name.includes("rank_math") ||
    name.includes("robots_txt") ||
    name === "list_sites"
  ) {
    return "account_connection";
  }
  return "post_creation";
}

/**
 * Filtra as ferramentas disponíveis por categoria e/ou termo de busca semântica
 * (compatível com a camada Tool Search do Hermes Agent).
 */
export function filterHermesTools<T extends McpToolDefinition>(
  tools: T[],
  options?: { category?: string | null; query?: string | null },
): T[] {
  const category = options?.category?.trim().toLowerCase();
  const query = options?.query?.trim().toLowerCase();

  return tools.filter((tool) => {
    if (category && category !== "all") {
      if (categorizeMcpTool(tool.name) !== category) return false;
    }
    if (query) {
      const haystack = `${tool.name} ${tool.description}`.toLowerCase();
      const terms = query.split(/\s+/).filter(Boolean);
      if (!terms.every((term) => haystack.includes(term))) return false;
    }
    return true;
  });
}

/**
 * Converte ferramentas MCP para o formato OpenAI / Nous Hermes Function Calling.
 */
export function toOpenAiFunctionTools(tools: McpToolDefinition[]) {
  return tools.map((t) => ({
    type: "function" as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.inputSchema,
    },
  }));
}

/**
 * Gera o bloco `<tools>...</tools>` nativo dos modelos Nous Hermes para system prompts.
 */
export function toHermesXmlToolsPrompt(tools: McpToolDefinition[]): string {
  const fnTools = toOpenAiFunctionTools(tools);
  return [
    "You are Hermes, an autonomous AI agent connected with full access to PostMulti IA.",
    "You are provided with function signatures within <tools></tools> XML tags. You may call one or more functions to assist with the user query.",
    "<tools>",
    ...fnTools.map((fn) => JSON.stringify(fn)),
    "</tools>",
    'For each function call, return a json object with function name and arguments within <tool_call></tool_call> XML tags:',
    '<tool_call>',
    '{"name": "<function-name>", "arguments": <args-dict>}',
    '</tool_call>',
  ].join("\n");
}

export interface ParsedHermesCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

/**
 * Extrai uma ou mais chamadas de ferramenta de qualquer formato enviado pelo Agente Hermes:
 * - Objeto direto `{ name, arguments }` ou `{ tool, args }`
 * - Array OpenAI `tool_calls: [{ id, function: { name, arguments } }]`
 * - Lote `{ calls: [...] }`
 * - Texto ou campo `raw` contendo tags XML `<tool_call>{"name": "...", "arguments": {...}}</tool_call>`
 */
export function parseHermesToolCallPayload(input: unknown): ParsedHermesCall[] {
  const calls: ParsedHermesCall[] = [];

  const parseXmlString = (rawText: string) => {
    const regex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
    let match: RegExpExecArray | null;
    let idx = 0;
    while ((match = regex.exec(rawText)) !== null) {
      idx++;
      try {
        const parsed = JSON.parse(match[1].trim()) as Record<string, unknown>;
        const name = normalizeHermesToolName(String(parsed.name || parsed.tool || ""));
        const args =
          parsed.arguments && typeof parsed.arguments === "object"
            ? (parsed.arguments as Record<string, unknown>)
            : parsed.args && typeof parsed.args === "object"
              ? (parsed.args as Record<string, unknown>)
              : {};
        if (name) {
          calls.push({ id: `hermes_xml_${idx}`, name, arguments: args });
        }
      } catch {
        // Ignora bloco malformado
      }
    }
  };

  if (typeof input === "string") {
    parseXmlString(input);
    if (calls.length > 0) return calls;
    try {
      input = JSON.parse(input);
    } catch {
      return [];
    }
  }

  if (!input || typeof input !== "object") return [];
  const obj = input as Record<string, unknown>;

  if (typeof obj.raw === "string" && obj.raw.includes("<tool_call>")) {
    parseXmlString(obj.raw);
    if (calls.length > 0) return calls;
  }

  if (Array.isArray(obj.tool_calls)) {
    for (let i = 0; i < obj.tool_calls.length; i++) {
      const tc = obj.tool_calls[i] as Record<string, unknown>;
      const fn = (tc?.function ?? tc) as Record<string, unknown>;
      const name = normalizeHermesToolName(String(fn?.name || ""));
      if (!name) continue;
      let args: Record<string, unknown> = {};
      if (typeof fn.arguments === "string") {
        try {
          args = JSON.parse(fn.arguments);
        } catch {
          args = {};
        }
      } else if (fn.arguments && typeof fn.arguments === "object") {
        args = fn.arguments as Record<string, unknown>;
      }
      calls.push({
        id: String(tc.id || `call_${i + 1}`),
        name,
        arguments: args,
      });
    }
    if (calls.length > 0) return calls;
  }

  if (Array.isArray(obj.calls)) {
    for (let i = 0; i < obj.calls.length; i++) {
      const sub = parseHermesToolCallPayload(obj.calls[i]);
      calls.push(...sub);
    }
    if (calls.length > 0) return calls;
  }

  const directName = normalizeHermesToolName(
    String(obj.name || obj.tool || obj.function_name || ""),
  );
  if (directName) {
    const rawArgs = obj.arguments ?? obj.args ?? obj.parameters ?? {};
    let parsedArgs: Record<string, unknown> = {};
    if (typeof rawArgs === "string") {
      try {
        parsedArgs = JSON.parse(rawArgs);
      } catch {
        parsedArgs = {};
      }
    } else if (rawArgs && typeof rawArgs === "object") {
      parsedArgs = rawArgs as Record<string, unknown>;
    }
    calls.push({
      id: String(obj.id || `hermes_${Date.now().toString(36)}`),
      name: directName,
      arguments: parsedArgs,
    });
  }

  return calls;
}

/**
 * Formata a resposta de execução de ferramenta na tag `<tool_response>` esperada pelo Hermes Agent.
 */
export function formatHermesToolResponseXml(name: string, result: unknown): string {
  return `<tool_response>\n${JSON.stringify({ name, result }, null, 2)}\n</tool_response>`;
}

/**
 * Gera a configuração pronta para o arquivo `~/.hermes/config.yaml` do Hermes Agent.
 */
export function buildHermesConfigYaml(origin: string, tokenPlaceholder = "SEU_TOKEN_AQUI"): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return [
    "# Configuração do PostMulti IA para o Agente Hermes (~/.hermes/config.yaml)",
    "# Dá ao Hermes acesso total às 84+ ferramentas do PostMulti IA via MCP e REST.",
    "mcp_servers:",
    "  postmulti:",
    `    url: "${cleanOrigin}/hermes-agent"`,
    "    headers:",
    `      Authorization: "Bearer ${tokenPlaceholder}"`,
    "    connect_timeout: 60",
    "    timeout: 300",
  ].join("\n");
}

/**
 * Gera o arquivo `SKILL.md` completo para instalar em `~/.hermes/skills/postmulti-ia/SKILL.md`.
 */
export function buildHermesSkillMarkdown(
  origin: string,
  tools: McpToolDefinition[],
  tokenPlaceholder = "SEU_TOKEN_AQUI",
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const byCat = new Map<HermesToolCategory, McpToolDefinition[]>();
  for (const cat of HERMES_CATEGORIES) byCat.set(cat.id, []);
  for (const t of tools) {
    const cat = categorizeMcpTool(t.name);
    byCat.get(cat)?.push(t);
  }

  const lines: string[] = [
    "---",
    "name: postmulti-ia",
    "description: Acesso total ao ecossistema PostMulti IA pelo Agente Hermes — publicar e agendar posts nas redes sociais (Zernio, Meta, YouTube, LinkedIn, TikTok), criar artigos SEO/AEO no Content Studio, gerir sites WordPress completos, gerar imagens/vídeos/carrosséis/criativos com IA, editar vídeos com FFmpeg e controlar automações.",
    "---",
    "",
    "# PostMulti IA — Skill Oficial para Agente Hermes",
    "",
    "Esta skill conecta o **Agente Hermes** diretamente a todas as ferramentas do **PostMulti IA** com os mesmos privilégios e recursos do servidor MCP.",
    "",
    "## 1. Conexão via MCP Nativo (`~/.hermes/config.yaml`)",
    "",
    "Adicione o bloco abaixo no seu `~/.hermes/config.yaml` ou execute o comando no terminal:",
    "",
    "```yaml",
    buildHermesConfigYaml(cleanOrigin, tokenPlaceholder),
    "```",
    "",
    "Ou via linha de comando do Hermes:",
    "",
    "```bash",
    `hermes mcp add postmulti --url "${cleanOrigin}/hermes-agent" --header "Authorization: Bearer ${tokenPlaceholder}"`,
    "```",
    "",
    "## 2. Chamada Direta via HTTP / REST (Sem cliente MCP)",
    "",
    "O Agente Hermes também pode listar e executar qualquer ferramenta via `curl` ou requisição HTTP direta:",
    "",
    "### Listar todas as ferramentas (ou filtrar por categoria/busca)",
    "```bash",
    `curl -s "${cleanOrigin}/hermes-agent/tools?format=openai" \\`,
    `  -H "Authorization: Bearer ${tokenPlaceholder}"`,
    "```",
    "",
    "### Executar qualquer ferramenta do PostMulti IA",
    "```bash",
    `curl -s -X POST "${cleanOrigin}/hermes-agent/call" \\`,
    `  -H "Authorization: Bearer ${tokenPlaceholder}" \\`,
    '  -H "Content-Type: application/json" \\',
    '  -d \'{"name": "list_accounts", "arguments": {}}\'',
    "```",
    "",
    `## 3. Catálogo Completo de Ferramentas Liberadas (${tools.length} ferramentas)`,
    "",
  ];

  for (const cat of HERMES_CATEGORIES) {
    const list = byCat.get(cat.id) || [];
    if (list.length === 0) continue;
    lines.push(`### ${cat.label} (${list.length})`);
    lines.push(`${cat.description}`);
    lines.push("");
    for (const tool of list) {
      lines.push(`- **\`${tool.name}\`**: ${tool.description.slice(0, 220)}${tool.description.length > 220 ? "..." : ""}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Gera especificação OpenAPI 3.1.0 para o gateway `/hermes-agent`.
 */
export function buildHermesOpenApiSpec(origin: string, tools: McpToolDefinition[]) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return {
    openapi: "3.1.0",
    info: {
      title: "PostMulti IA — Hermes Agent & MCP Gateway",
      version: "2.11.0",
      description:
        "Gateway unificado que concede ao Agente Hermes acesso total a todas as ferramentas do PostMulti IA (redes sociais, WordPress, Content Studio SEO/AEO, geração de mídia IA, edição de vídeo e automações).",
    },
    servers: [{ url: cleanOrigin }],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: "http",
          scheme: "bearer",
          description: "Token de acesso MCP / Hermes (pmia_...)",
        },
      },
    },
    security: [{ BearerAuth: [] }],
    paths: {
      "/hermes-agent/tools": {
        get: {
          operationId: "listHermesTools",
          summary: "Lista todas as ferramentas disponíveis para o Agente Hermes",
          parameters: [
            {
              name: "format",
              in: "query",
              schema: { type: "string", enum: ["mcp", "openai", "hermes_xml"] },
            },
            {
              name: "category",
              in: "query",
              schema: {
                type: "string",
                enum: ["all", ...HERMES_CATEGORIES.map((c) => c.id)],
              },
            },
            {
              name: "q",
              in: "query",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "Catálogo de ferramentas retornado com sucesso",
            },
          },
        },
      },
      "/hermes-agent/call": {
        post: {
          operationId: "callHermesTool",
          summary: `Executa qualquer uma das ${tools.length} ferramentas do PostMulti IA`,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    name: {
                      type: "string",
                      enum: tools.map((t) => t.name),
                      description: "Nome da ferramenta a executar",
                    },
                    arguments: {
                      type: "object",
                      description: "Argumentos da ferramenta",
                    },
                  },
                  required: ["name"],
                },
              },
            },
          },
          responses: {
            "200": {
              description: "Resultado da execução da ferramenta",
            },
          },
        },
      },
    },
  };
}
