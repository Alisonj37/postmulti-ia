// Cloudflare replacement for the Supabase "fetch-analytics" edge function.
// Aggregates 30-day metrics from Zernio. Route: /api/fetch-analytics
// Uses the Cloudflare Cache API for a 1-hour cache (replacing the old
// Supabase analytics_cache table).

import { fetchAnalytics } from "../../cf-shared/analytics";
import { requireSession } from "../../cf-shared/session";
import { type KVNamespace } from "../../cf-shared/kvStore";
import { accountsForProfile } from "../../cf-shared/profiles";

interface Env {
  ZERNIO_API_KEY?: string;
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

// The profile is part of the key: two profiles have different accounts, so a
// single shared entry would serve one brand's numbers to the other.
const cacheUrlFor = (profileId: string) =>
  `https://cache.internal/analytics_30d?profile=${encodeURIComponent(profileId)}`;

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  if (!(await requireSession(request, env))) {
    return new Response(JSON.stringify({ noAccounts: false, error: "Não autorizado — faça login" }), {
      status: 401,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
  if (!env.ZERNIO_API_KEY) {
    return new Response(JSON.stringify({ noAccounts: true, reason: "ZERNIO_API_KEY não configurada" }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  const url = new URL(request.url);
  const forceRefresh = url.searchParams.get("refresh") === "true";
  const { profileId, accountIds } = await accountsForProfile(env.PMIA_KV, url.searchParams.get("profile_id"));
  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(cacheUrlFor(profileId));

  if (!forceRefresh) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const body = await cached.text();
      return new Response(body, { headers: { ...cors, "Content-Type": "application/json" } });
    }
  }

  try {
    const result = await fetchAnalytics(env.ZERNIO_API_KEY, { accountIds });
    const payload = JSON.stringify(result);
    // Cache successful results for 1 hour.
    if (!(result as { noAccounts?: boolean }).noAccounts) {
      await cache.put(
        cacheKey,
        new Response(payload, { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=3600" } })
      );
    }
    return new Response(payload, { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(
      JSON.stringify({ noAccounts: false, error: e instanceof Error ? e.message : "Erro desconhecido" }),
      { status: 200, headers: { ...cors, "Content-Type": "application/json" } }
    );
  }
};
