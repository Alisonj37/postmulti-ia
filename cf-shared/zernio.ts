// Shared Zernio (social publishing API) helpers for Cloudflare Pages Functions.
// Replaces the old Supabase edge functions (late-proxy / late-oauth) — the
// backend now runs on Cloudflare, under the user's control, reading the
// ZERNIO_API_KEY from a Cloudflare environment variable.
//
// Stateless: the Zernio profile id used to be cached in the Supabase
// user_settings table; here we simply list-or-create it on each call, so no
// database is needed.

import { DEFAULT_FETCH_TIMEOUT_MS, fetchWithTimeout, MEDIA_TIMEOUT_MS } from "./timeout";
export const ZERNIO_BASE = "https://zernio.com/api/v1";

/** Cache em memória por chave de API para evitar round-trip repetido em /profiles. */
const profileIdCache = new Map<string, string>();

export function zernioHeaders(apiKey: string): Record<string, string> {
  return { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
}

/** Ensure a Zernio profile exists and return its id (cached in memory per worker instance). */
export async function getProfileId(apiKey: string): Promise<string> {
  const cached = profileIdCache.get(apiKey);
  if (cached) return cached;

  const listRes = await fetchWithTimeout(`${ZERNIO_BASE}/profiles`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (listRes.ok) {
    const listData = await listRes.json();
    const profiles =
      listData.profiles || listData.data || (Array.isArray(listData) ? listData : []);
    if (profiles.length > 0) {
      const existing = profiles[0]._id || profiles[0].id;
      if (existing) {
        profileIdCache.set(apiKey, existing);
        return existing;
      }
    }
  }

  const res = await fetchWithTimeout(`${ZERNIO_BASE}/profiles`, {
    method: "POST",
    headers: zernioHeaders(apiKey),
    body: JSON.stringify({ name: "Meu Workspace" }),
  });
  if (!res.ok) {
    throw new Error(`Falha ao criar profile Zernio: ${res.status} – ${await res.text()}`);
  }
  const profile = await res.json();
  const id = profile._id || profile.id;
  if (!id) throw new Error("Zernio não retornou o ID do profile");
  profileIdCache.set(apiKey, id);
  return id;
}

/**
 * Generic passthrough to the Zernio API (mirrors the old late-proxy).
 * Skips redundant /profiles round-trip on POST /posts and media/presign, and
 * uses MEDIA_TIMEOUT_MS (120s) for publishing/media endpoints so video
 * transcoding and publishing never abort prematurely at 30s.
 */
export async function zernioProxy(
  apiKey: string,
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
  body?: string
): Promise<{ status: number; body: string }> {
  const cleanPath = path.replace(/^\/+/, "");
  const isPostOrMedia =
    cleanPath.startsWith("posts") || cleanPath.startsWith("media");

  // Only ensure a workspace profile when listing accounts (first-time setup),
  // never block an active post publication or media presign on /profiles.
  if (!isPostOrMedia && !profileIdCache.has(apiKey)) {
    try {
      await getProfileId(apiKey);
    } catch {
      // Non-fatal for passthrough calls; let the target endpoint respond.
    }
  }

  const options: RequestInit = { method, headers: zernioHeaders(apiKey) };
  if (body !== undefined && method !== "GET") options.body = body;

  const timeoutMs =
    method !== "GET" || isPostOrMedia ? MEDIA_TIMEOUT_MS : DEFAULT_FETCH_TIMEOUT_MS;

  let res = await fetchWithTimeout(`${ZERNIO_BASE}/${cleanPath}`, options, timeoutMs);
  // Retry once on transient gateway errors (502/503/504) for idempotent GETs or presign
  if ((res.status === 502 || res.status === 503 || res.status === 504) && (method === "GET" || cleanPath.startsWith("media/presign"))) {
    await new Promise((r) => setTimeout(r, 600));
    res = await fetchWithTimeout(`${ZERNIO_BASE}/${cleanPath}`, options, timeoutMs);
  }
  return { status: res.status, body: await res.text() };
}

/** Start the OAuth connect flow for a platform; returns Zernio's response. */
export async function connectPlatform(
  apiKey: string,
  platform: string
): Promise<{ status: number; body: string }> {
  const profileId = await getProfileId(apiKey);
  const url = `${ZERNIO_BASE}/connect/${encodeURIComponent(platform)}?profileId=${encodeURIComponent(profileId)}`;
  const res = await fetchWithTimeout(url, { headers: { Authorization: `Bearer ${apiKey}` } });
  return { status: res.status, body: await res.text() };
}

// ---- Typed helpers used by the MCP tools ----

export interface ZernioAccount {
  _id?: string;
  id?: string;
  platform?: string;
  name?: string;
  username?: string;
  status?: string;
}

export async function listAccounts(apiKey: string): Promise<ZernioAccount[]> {
  const { status, body } = await zernioProxy(apiKey, "accounts");
  if (status < 200 || status >= 300) throw new Error(`Erro ao buscar contas: ${status} – ${body}`);
  const data = JSON.parse(body);
  return data.accounts || data.data || (Array.isArray(data) ? data : []);
}

export async function createPostRaw(apiKey: string, payload: unknown): Promise<unknown> {
  const { status, body } = await zernioProxy(apiKey, "posts", "POST", JSON.stringify(payload));
  if (status < 200 || status >= 300) throw new Error(`Erro ao criar post: ${status} – ${body}`);
  try {
    return JSON.parse(body);
  } catch {
    return { raw: body };
  }
}

export async function listPostsRaw(apiKey: string, query: string): Promise<Record<string, unknown>[]> {
  const { status, body } = await zernioProxy(apiKey, `posts?${query}`);
  if (status < 200 || status >= 300) throw new Error(`Erro ao listar posts: ${status} – ${body}`);
  const data = JSON.parse(body);
  return Array.isArray(data) ? data : data.posts || data.data || [];
}

/** Removes a post that's already LIVE on the platform(s) it was published to. Scheduled/draft posts aren't "unpublished" — use deletePostRaw for those instead. */
export async function unpublishPostRaw(apiKey: string, postId: string): Promise<unknown> {
  const { status, body } = await zernioProxy(apiKey, `posts/${postId}/unpublish`, "POST");
  if (status < 200 || status >= 300) throw new Error(`Erro ao despublicar post: ${status} – ${body}`);
  try {
    return JSON.parse(body);
  } catch {
    return { raw: body };
  }
}

/** Cancels a scheduled/draft post that hasn't gone live yet. Already-published posts must be removed via unpublishPostRaw instead. */
export async function deletePostRaw(apiKey: string, postId: string): Promise<unknown> {
  const { status, body } = await zernioProxy(apiKey, `posts/${postId}`, "DELETE");
  if (status < 200 || status >= 300) throw new Error(`Erro ao excluir post: ${status} – ${body}`);
  try {
    return JSON.parse(body);
  } catch {
    return { raw: body };
  }
}
