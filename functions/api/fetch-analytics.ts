// Cloudflare replacement for the Supabase "fetch-analytics" edge function.
// Aggregates 30-day metrics from Zernio. Route: /api/fetch-analytics
// Uses the Cloudflare Cache API for a 1-hour cache (replacing the old
// Supabase analytics_cache table).

import { fetchAnalytics } from "../../cf-shared/analytics";
import { requireSession } from "../../cf-shared/session";

interface Env {
  ZERNIO_API_KEY?: string;
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

const CACHE_URL = "https://cache.internal/analytics_30d";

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

  const forceRefresh = new URL(request.url).searchParams.get("refresh") === "true";
  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(CACHE_URL);

  if (!forceRefresh) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const body = await cached.text();
      return new Response(body, { headers: { ...cors, "Content-Type": "application/json" } });
    }
  }

  try {
    const result = await fetchAnalytics(env.ZERNIO_API_KEY);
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
