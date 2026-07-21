// MCP server as a Cloudflare Pages Function.
// Route: /mcp-server (a file in /functions maps to that path automatically).
//
// Exposes PostMulti IA's publishing features as MCP tools so external AI
// clients (Claude Code, Claude.ai, ChatGPT/Codex, Cursor, etc.) can create,
// schedule, publish and search posts on the connected social accounts —
// without opening the app.
//
// It reuses the app's already-deployed Supabase edge functions (late-proxy,
// fetch-analytics) via the public anon key, so it needs no access to the
// Supabase dashboard. The only secret is MCP_ACCESS_TOKEN, set as a Cloudflare
// environment variable — clients authenticate with it as a bearer token.

interface Env {
  MCP_ACCESS_TOKEN?: string;
  // Optional overrides; default to the app's public values.
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

// Public values (same ones committed in the frontend .env). Safe to inline —
// the anon key is a public client key, not a secret.
const DEFAULT_SUPABASE_URL = "https://jtvegdcgafzujgzyktps.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp0dmVnZGNnYWZ6dWpnenlrdHBzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU1MTg0NjAsImV4cCI6MjA5MTA5NDQ2MH0.hcAdhNBoio71YkG_WA7HLYfdkOgjBdtThDqM4-3p8tg";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS, DELETE",
  "Access-Control-Allow-Headers":
    "authorization, content-type, mcp-session-id, mcp-protocol-version",
  "Access-Control-Expose-Headers": "mcp-session-id, mcp-protocol-version",
};

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "postmulti-ia", version: "1.0.0" };

const PLATFORM_ALIASES: Record<string, string> = {
  instagram: "instagram",
  facebook: "facebook",
  tiktok: "tiktok",
  linkedin: "linkedin",
  youtube: "youtube",
  twitter: "twitter",
  x: "twitter",
  pinterest: "pinterest",
};

interface JsonRpcRequest {
  jsonrpc: string;
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

interface ZernioAccount {
  _id?: string;
  id?: string;
  platform?: string;
  name?: string;
  username?: string;
  status?: string;
}

// ---------- Backend helpers (reuse deployed Supabase functions) ----------

function supabaseUrl(env: Env): string {
  return (env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/$/, "");
}
function anonKey(env: Env): string {
  return env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
}

async function lateProxy(
  env: Env,
  path: string,
  method: "GET" | "POST" = "GET",
  body?: unknown
): Promise<unknown> {
  const url = `${supabaseUrl(env)}/functions/v1/late-proxy?path=${encodeURIComponent(path)}`;
  const options: RequestInit = {
    method,
    headers: {
      apikey: anonKey(env),
      Authorization: `Bearer ${anonKey(env)}`,
      "Content-Type": "application/json",
    },
  };
  if (body !== undefined) options.body = JSON.stringify(body);
  const res = await fetch(url, options);
  const text = await res.text();
  if (!res.ok) throw new Error(`Backend late-proxy (${path}) falhou: ${res.status} – ${text}`);
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function fetchAccounts(env: Env): Promise<ZernioAccount[]> {
  const data = (await lateProxy(env, "accounts")) as Record<string, unknown>;
  return (data.accounts || data.data || (Array.isArray(data) ? data : [])) as ZernioAccount[];
}

function detectMediaType(url: string): string {
  return /\.(mp4|mov|webm|avi|m4v)(\?|$)/i.test(url) ? "video" : "image";
}

// ---------- Tool implementations ----------

async function toolListAccounts(env: Env): Promise<unknown> {
  const accounts = await fetchAccounts(env);
  return {
    accounts: accounts.map((a) => ({
      id: a._id || a.id,
      platform: a.platform,
      name: a.name || a.username || a.platform,
      status: a.status,
    })),
  };
}

async function toolCreatePost(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const content = String(args.content ?? "").trim();
  if (!content) throw new Error("O campo 'content' é obrigatório");

  const platformsArg = Array.isArray(args.platforms) ? args.platforms.map(String) : [];
  const accountIdsArg = Array.isArray(args.account_ids) ? args.account_ids.map(String) : [];
  const mediaUrls = Array.isArray(args.media_urls) ? args.media_urls.map(String) : [];
  const scheduledAt = args.scheduled_at ? String(args.scheduled_at) : undefined;
  const timezone = args.timezone ? String(args.timezone) : "America/Sao_Paulo";
  const postType = args.post_type ? String(args.post_type) : undefined;
  const publishNow = args.publish_now !== undefined ? Boolean(args.publish_now) : !scheduledAt;

  const accounts = await fetchAccounts(env);
  let entries: { platform: string; accountId: string }[] = [];

  if (accountIdsArg.length > 0) {
    entries = accountIdsArg
      .map((id) => {
        const acc = accounts.find((a) => (a._id || a.id) === id);
        return acc ? { platform: acc.platform || "", accountId: id } : null;
      })
      .filter((e): e is { platform: string; accountId: string } => !!e);
  } else if (platformsArg.length > 0) {
    entries = platformsArg
      .map((name) => {
        const normalized = PLATFORM_ALIASES[name.toLowerCase()];
        if (!normalized) return null;
        const acc = accounts.find((a) => a.platform === normalized);
        if (!acc) return null;
        return { platform: normalized, accountId: (acc._id || acc.id)! };
      })
      .filter((e): e is { platform: string; accountId: string } => !!e);
  } else {
    entries = accounts
      .filter((a) => a._id || a.id)
      .map((a) => ({ platform: a.platform || "", accountId: (a._id || a.id)! }));
  }

  if (entries.length === 0) {
    throw new Error(
      "Nenhuma conta conectada encontrada para as plataformas pedidas. Use list_accounts para ver as contas disponíveis."
    );
  }

  const body: Record<string, unknown> = { content, platforms: entries };
  if (mediaUrls.length > 0) {
    body.mediaItems = mediaUrls.map((url) => ({ url, type: detectMediaType(url) }));
  }
  if (postType) body.postType = postType;
  if (scheduledAt) {
    body.scheduledFor = scheduledAt;
    body.timezone = timezone;
  } else if (publishNow) {
    body.publishNow = true;
  }

  const result = await lateProxy(env, "posts", "POST", body);
  return {
    status: scheduledAt ? "agendado" : publishNow ? "publicado" : "rascunho criado",
    platforms: entries.map((e) => e.platform),
    scheduled_for: scheduledAt ?? null,
    result,
  };
}

async function toolListPosts(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const query = args.query ? String(args.query).toLowerCase() : "";
  const status = args.status ? String(args.status).toLowerCase() : "";
  const limit = Math.min(Number(args.limit) || 20, 100);

  const params = new URLSearchParams({ limit: "200", sortBy: "date", order: "desc" });
  if (args.from_date) params.set("fromDate", String(args.from_date));
  if (args.to_date) params.set("toDate", String(args.to_date));

  const data = (await lateProxy(env, `posts?${params.toString()}`)) as Record<string, unknown>;
  const rawPosts = (Array.isArray(data) ? data : data.posts || data.data || []) as Record<string, unknown>[];

  const posts = rawPosts
    .map((p) => ({
      id: p._id || p.id || "",
      content: String(p.content || p.caption || p.message || ""),
      platform: p.platform || "",
      status: String(p.status || ""),
      published_at: p.publishedAt || p.scheduledFor || p.created_time || null,
    }))
    .filter((p) => !query || p.content.toLowerCase().includes(query))
    .filter((p) => !status || p.status.toLowerCase() === status)
    .slice(0, limit);

  return { total: posts.length, posts };
}

async function toolGetAnalytics(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const refresh = Boolean(args.refresh);
  const url = `${supabaseUrl(env)}/functions/v1/fetch-analytics${refresh ? "?refresh=true" : ""}`;
  const res = await fetch(url, {
    headers: { apikey: anonKey(env), Authorization: `Bearer ${anonKey(env)}` },
  });
  if (!res.ok) throw new Error(`Erro ao buscar analytics: ${res.status} – ${await res.text()}`);
  return res.json();
}

// ---------- MCP tool registry ----------

const TOOLS = [
  {
    name: "list_accounts",
    description:
      "Lista as contas de redes sociais conectadas ao PostMulti IA (Instagram, Facebook, TikTok, LinkedIn, YouTube, X/Twitter, Pinterest). Retorna id, plataforma, nome e status de cada conta.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "create_post",
    description:
      "Cria uma publicação nas redes sociais conectadas. Pode publicar imediatamente (padrão) ou agendar para uma data futura. Sem 'platforms' nem 'account_ids', publica em TODAS as contas conectadas.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "Texto/legenda da publicação" },
        platforms: {
          type: "array",
          items: { type: "string" },
          description:
            "Plataformas alvo: instagram, facebook, tiktok, linkedin, youtube, twitter (ou x), pinterest. Omitir para publicar em todas as contas conectadas.",
        },
        account_ids: {
          type: "array",
          items: { type: "string" },
          description: "IDs específicos de contas (obtidos via list_accounts). Tem prioridade sobre 'platforms'.",
        },
        media_urls: {
          type: "array",
          items: { type: "string" },
          description: "URLs públicas de imagens ou vídeos a anexar (tipo detectado pela extensão).",
        },
        scheduled_at: {
          type: "string",
          description: "Data/hora ISO 8601 para agendar (ex.: 2026-07-25T14:30:00). Omitir para publicar agora.",
        },
        timezone: { type: "string", description: "Fuso horário IANA do agendamento (padrão: America/Sao_Paulo)." },
        publish_now: { type: "boolean", description: "Publicar imediatamente (padrão: true quando não há scheduled_at)." },
        post_type: { type: "string", description: "Tipo de post opcional: story, reels, etc." },
      },
      required: ["content"],
      additionalProperties: false,
    },
  },
  {
    name: "list_posts",
    description:
      "Lista e pesquisa publicações já criadas (publicadas ou agendadas). Suporta filtro por texto, status e intervalo de datas.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Texto a pesquisar no conteúdo dos posts" },
        status: { type: "string", description: "Filtrar por status (ex.: published, scheduled, failed)" },
        from_date: { type: "string", description: "Data inicial YYYY-MM-DD" },
        to_date: { type: "string", description: "Data final YYYY-MM-DD" },
        limit: { type: "number", description: "Máximo de resultados (padrão 20, máx 100)" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_analytics",
    description:
      "Retorna métricas de desempenho dos últimos 30 dias: alcance, impressões, engajamento, seguidores, top posts e comparação com o período anterior, por plataforma e agregado.",
    inputSchema: {
      type: "object",
      properties: {
        refresh: { type: "boolean", description: "Forçar atualização ignorando o cache de 1 hora" },
      },
      additionalProperties: false,
    },
  },
];

async function callTool(env: Env, name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "list_accounts":
      return toolListAccounts(env);
    case "create_post":
      return toolCreatePost(env, args);
    case "list_posts":
      return toolListPosts(env, args);
    case "get_analytics":
      return toolGetAnalytics(env, args);
    default:
      throw new Error(`Ferramenta desconhecida: ${name}`);
  }
}

// ---------- JSON-RPC handling ----------

function rpcResult(id: number | string | null, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}
function rpcError(id: number | string | null, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}
function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function handleRpc(env: Env, message: JsonRpcRequest): Promise<Response> {
  const id = message.id ?? null;

  if (message.id === undefined || message.method.startsWith("notifications/")) {
    return new Response(null, { status: 202, headers: corsHeaders });
  }

  switch (message.method) {
    case "initialize": {
      const requested = String(
        (message.params as Record<string, unknown> | undefined)?.protocolVersion ?? ""
      );
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : SUPPORTED_PROTOCOL_VERSIONS[0];
      return jsonResponse(
        rpcResult(id, {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
          instructions:
            "Servidor MCP do PostMulti IA. Use list_accounts para ver as redes conectadas, create_post para publicar ou agendar, list_posts para pesquisar publicações e get_analytics para métricas.",
        })
      );
    }
    case "ping":
      return jsonResponse(rpcResult(id, {}));
    case "tools/list":
      return jsonResponse(rpcResult(id, { tools: TOOLS }));
    case "tools/call": {
      const params = (message.params ?? {}) as Record<string, unknown>;
      const name = String(params.name ?? "");
      const args = (params.arguments ?? {}) as Record<string, unknown>;
      try {
        const result = await callTool(env, name, args);
        return jsonResponse(
          rpcResult(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] })
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Erro desconhecido";
        return jsonResponse(
          rpcResult(id, { content: [{ type: "text", text: `Erro: ${msg}` }], isError: true })
        );
      }
    }
    default:
      return jsonResponse(rpcError(id, -32601, `Método não suportado: ${message.method}`));
  }
}

function isAuthorized(request: Request, env: Env): boolean {
  const expected = env.MCP_ACCESS_TOKEN;
  if (!expected) return false; // no token configured → deny (fail closed)
  const url = new URL(request.url);
  const header = request.headers.get("authorization") || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const token = bearer || url.searchParams.get("token") || "";
  return token === expected;
}

// ---------- Cloudflare Pages Function entry point ----------

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;

  if (request.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (request.method === "DELETE") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(rpcError(null, -32000, "Use POST para mensagens JSON-RPC do MCP"), 405);
  }

  if (!env.MCP_ACCESS_TOKEN) {
    return jsonResponse(
      rpcError(null, -32000, "Servidor MCP sem token configurado. Defina MCP_ACCESS_TOKEN nas variáveis de ambiente do Cloudflare."),
      503
    );
  }
  if (!isAuthorized(request, env)) {
    return jsonResponse(rpcError(null, -32000, "Não autorizado: token MCP ausente ou inválido"), 401);
  }

  let message: JsonRpcRequest | JsonRpcRequest[];
  try {
    message = await request.json();
  } catch {
    return jsonResponse(rpcError(null, -32700, "JSON inválido"), 400);
  }

  if (Array.isArray(message)) {
    const responses: unknown[] = [];
    for (const m of message) {
      const res = await handleRpc(env, m);
      if (res.status !== 202) responses.push(await res.json());
    }
    return responses.length > 0
      ? jsonResponse(responses)
      : new Response(null, { status: 202, headers: corsHeaders });
  }

  try {
    return await handleRpc(env, message);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro interno";
    return jsonResponse(rpcError(message.id ?? null, -32603, msg), 500);
  }
};
