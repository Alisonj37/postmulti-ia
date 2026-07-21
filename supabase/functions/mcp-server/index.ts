import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

// MCP server (Streamable HTTP transport, stateless JSON mode).
// Exposes PostMulti IA's publishing features as MCP tools so external AI
// clients (Claude Code, Claude.ai, ChatGPT/Codex, etc.) can create, schedule,
// publish and search posts on the connected social accounts.
//
// Auth: Bearer token in the Authorization header (or ?token= query param for
// clients that can't set headers). The token is matched against the
// MCP_ACCESS_TOKEN env secret or the "mcp_access_token" row in user_api_keys.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, mcp-session-id, mcp-protocol-version",
  "Access-Control-Expose-Headers": "mcp-session-id, mcp-protocol-version",
};

const ZERNIO_BASE = "https://zernio.com/api/v1";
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

function getSupabase() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

// ---------- Auth ----------

async function isAuthorized(req: Request): Promise<boolean> {
  const url = new URL(req.url);
  const header = req.headers.get("authorization") || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const token = bearer || url.searchParams.get("token") || "";
  if (!token) return false;

  const envToken = Deno.env.get("MCP_ACCESS_TOKEN");
  if (envToken && token === envToken) return true;

  try {
    const sb = getSupabase();
    const { data } = await sb
      .from("user_api_keys")
      .select("id")
      .eq("api_key_name", "mcp_access_token")
      .eq("api_key_value", token)
      .maybeSingle();
    return !!data;
  } catch {
    return false;
  }
}

// ---------- Zernio helpers ----------

function zernioKey(): string {
  const key = Deno.env.get("ZERNIO_API_KEY");
  if (!key) throw new Error("ZERNIO_API_KEY não configurada no Supabase");
  return key;
}

async function zernioFetch(path: string, method = "GET", body?: unknown): Promise<Response> {
  const options: RequestInit = {
    method,
    headers: {
      Authorization: `Bearer ${zernioKey()}`,
      "Content-Type": "application/json",
    },
  };
  if (body !== undefined) options.body = JSON.stringify(body);
  return fetch(`${ZERNIO_BASE}/${path}`, options);
}

async function ensureProfile(): Promise<void> {
  const sb = getSupabase();
  const { data: settings } = await sb
    .from("user_settings")
    .select("zernio_profile_id")
    .eq("user_key", "default")
    .maybeSingle();
  if (settings?.zernio_profile_id) return;

  const listRes = await zernioFetch("profiles");
  if (listRes.ok) {
    const listData = await listRes.json();
    const profiles = listData.profiles || listData.data || (Array.isArray(listData) ? listData : []);
    if (profiles.length > 0) {
      const existingId = profiles[0]._id || profiles[0].id;
      if (existingId) {
        await sb.from("user_settings").upsert(
          { user_key: "default", zernio_profile_id: existingId },
          { onConflict: "user_key" }
        );
        return;
      }
    }
  }

  const res = await zernioFetch("profiles", "POST", { name: "Meu Workspace" });
  if (!res.ok) throw new Error(`Falha ao criar profile Zernio: ${res.status} – ${await res.text()}`);
  const profile = await res.json();
  const profileId = profile._id || profile.id;
  if (!profileId) throw new Error("Zernio não retornou ID do profile");
  await sb.from("user_settings").upsert(
    { user_key: "default", zernio_profile_id: profileId },
    { onConflict: "user_key" }
  );
}

async function fetchAccounts(): Promise<ZernioAccount[]> {
  await ensureProfile();
  const res = await zernioFetch("accounts");
  if (!res.ok) throw new Error(`Erro ao buscar contas: ${res.status} – ${await res.text()}`);
  const data = await res.json();
  return data.accounts || data.data || (Array.isArray(data) ? data : []);
}

// ---------- Tool implementations ----------

async function toolListAccounts(): Promise<unknown> {
  const accounts = await fetchAccounts();
  return {
    accounts: accounts.map((a) => ({
      id: a._id || a.id,
      platform: a.platform,
      name: a.name || a.username || a.platform,
      status: a.status,
    })),
  };
}

function detectMediaType(url: string): string {
  return /\.(mp4|mov|webm|avi|m4v)(\?|$)/i.test(url) ? "video" : "image";
}

async function toolCreatePost(args: Record<string, unknown>): Promise<unknown> {
  const content = String(args.content ?? "").trim();
  if (!content) throw new Error("O campo 'content' é obrigatório");

  const platformsArg = Array.isArray(args.platforms) ? args.platforms.map(String) : [];
  const accountIdsArg = Array.isArray(args.account_ids) ? args.account_ids.map(String) : [];
  const mediaUrls = Array.isArray(args.media_urls) ? args.media_urls.map(String) : [];
  const scheduledAt = args.scheduled_at ? String(args.scheduled_at) : undefined;
  const timezone = args.timezone ? String(args.timezone) : "America/Sao_Paulo";
  const postType = args.post_type ? String(args.post_type) : undefined;
  const publishNow = args.publish_now !== undefined ? Boolean(args.publish_now) : !scheduledAt;

  const accounts = await fetchAccounts();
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
    // No platform filter: post to every connected account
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

  const res = await zernioFetch("posts", "POST", body);
  const text = await res.text();
  if (!res.ok) throw new Error(`Erro ao criar post: ${res.status} – ${text}`);

  let result: unknown;
  try {
    result = JSON.parse(text);
  } catch {
    result = { raw: text };
  }
  return {
    status: scheduledAt ? "agendado" : publishNow ? "publicado" : "rascunho criado",
    platforms: entries.map((e) => e.platform),
    scheduled_for: scheduledAt ?? null,
    result,
  };
}

async function toolListPosts(args: Record<string, unknown>): Promise<unknown> {
  const query = args.query ? String(args.query).toLowerCase() : "";
  const status = args.status ? String(args.status).toLowerCase() : "";
  const limit = Math.min(Number(args.limit) || 20, 100);

  const params = new URLSearchParams({ limit: "200", sortBy: "date", order: "desc" });
  if (args.from_date) params.set("fromDate", String(args.from_date));
  if (args.to_date) params.set("toDate", String(args.to_date));

  const res = await zernioFetch(`posts?${params.toString()}`);
  if (!res.ok) throw new Error(`Erro ao listar posts: ${res.status} – ${await res.text()}`);
  const data = await res.json();
  const rawPosts: Record<string, unknown>[] = Array.isArray(data) ? data : data.posts || data.data || [];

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

async function toolGetAnalytics(args: Record<string, unknown>): Promise<unknown> {
  const refresh = Boolean(args.refresh);
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const url = `${supabaseUrl}/functions/v1/fetch-analytics${refresh ? "?refresh=true" : ""}`;
  const res = await fetch(url, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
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
        timezone: {
          type: "string",
          description: "Fuso horário IANA do agendamento (padrão: America/Sao_Paulo).",
        },
        publish_now: {
          type: "boolean",
          description: "Publicar imediatamente (padrão: true quando não há scheduled_at).",
        },
        post_type: {
          type: "string",
          description: "Tipo de post opcional: story, reels, etc.",
        },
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

async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "list_accounts":
      return toolListAccounts();
    case "create_post":
      return toolCreatePost(args);
    case "list_posts":
      return toolListPosts(args);
    case "get_analytics":
      return toolGetAnalytics(args);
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

async function handleRpc(message: JsonRpcRequest): Promise<Response> {
  const id = message.id ?? null;

  // Notifications (no id) get an empty 202 per the Streamable HTTP spec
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
        const result = await callTool(name, args);
        return jsonResponse(
          rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          })
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Erro desconhecido";
        return jsonResponse(
          rpcResult(id, {
            content: [{ type: "text", text: `Erro: ${msg}` }],
            isError: true,
          })
        );
      }
    }
    default:
      return jsonResponse(rpcError(id, -32601, `Método não suportado: ${message.method}`));
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method === "DELETE") {
    // Session termination — stateless server, nothing to clean up
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse(rpcError(null, -32000, "Use POST para mensagens JSON-RPC do MCP"), 405);
  }

  if (!(await isAuthorized(req))) {
    return jsonResponse(rpcError(null, -32000, "Não autorizado: token MCP ausente ou inválido"), 401);
  }

  let message: JsonRpcRequest;
  try {
    message = await req.json();
  } catch {
    return jsonResponse(rpcError(null, -32700, "JSON inválido"), 400);
  }

  if (Array.isArray(message)) {
    // Minimal batch support: process sequentially, return array of responses
    const responses: unknown[] = [];
    for (const m of message) {
      const res = await handleRpc(m as JsonRpcRequest);
      if (res.status !== 202) responses.push(await res.json());
    }
    return responses.length > 0
      ? jsonResponse(responses)
      : new Response(null, { status: 202, headers: corsHeaders });
  }

  try {
    return await handleRpc(message);
  } catch (e) {
    console.error("mcp-server error:", e);
    const msg = e instanceof Error ? e.message : "Erro interno";
    return jsonResponse(rpcError(message.id ?? null, -32603, msg), 500);
  }
});
