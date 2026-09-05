// Cloudflare replacement for the Supabase "fetch-analytics" edge function.
// Aggregates 30-day metrics from Zernio. Route: /api/fetch-analytics
// Uses the Cloudflare Cache API for a 1-hour cache (replacing the old
// Supabase analytics_cache table).

import { fetchAnalytics } from "../../cf-shared/analytics";
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { chaveZernio } from "../../cf-shared/chavesDaConta";
import { type KVNamespace } from "../../cf-shared/kvStore";
import { accountsForProfile } from "../../cf-shared/profiles";

interface Env extends AcessoEnv {
  ZERNIO_API_KEY?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

// The profile is part of the key: two profiles have different accounts, so a
// single shared entry would serve one brand's numbers to the other.
/**
 * A CHAVE DO CACHE PRECISA DA CONTA.
 *
 * Sem o id da conta aqui, o resultado guardado para o perfil "all" de um
 * cliente seria servido ao perfil "all" de outro — um vazamento que não passa
 * pelo KV nem pela sessão, e que nenhum isolamento de armazenamento pegaria.
 */
const cacheUrlFor = (profileId: string, contaId: string) =>
  `https://cache.internal/analytics_30d?conta=${encodeURIComponent(contaId)}&profile=${encodeURIComponent(profileId)}`;

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const identidade = await identificar(request, env);
  if (!identidade) {
    return new Response(JSON.stringify({ noAccounts: false, error: "Não autorizado — faça login" }), {
      status: 401,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  // Os números são das contas do cliente.
  const kv = kvDoPedido(env, identidade);
  // A chave é de quem pediu: com uma chave global, o painel do cliente mostraria
  // os números do dono. Sem chave, "nenhuma conta" — que é a verdade para ele.
  const zernio = await chaveZernio(env, kv, identidade);
  if (!zernio) {
    return new Response(JSON.stringify({ noAccounts: true, reason: "Chave do Zernio não cadastrada" }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  const url = new URL(request.url);
  const forceRefresh = url.searchParams.get("refresh") === "true";
  const { profileId, accountIds } = await accountsForProfile(kv, url.searchParams.get("profile_id"));
  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(cacheUrlFor(profileId, identidade.conta?.id || "dono"));

  if (!forceRefresh) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const body = await cached.text();
      return new Response(body, { headers: { ...cors, "Content-Type": "application/json" } });
    }
  }

  try {
    const result = await fetchAnalytics(zernio, { accountIds });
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
