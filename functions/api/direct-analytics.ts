// Métricas lidas direto das APIs das redes (Meta Business, YouTube, LinkedIn),
// sem passar pela Zernio — cujo /analytics responde HTTP 402 nesta conta.
// Rota: /api/direct-analytics
//
// Cada conta é consultada em paralelo e falha isoladamente: uma permissão que
// faltou em uma conta não pode apagar os números das outras.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, type KVNamespace } from "../../cf-shared/kvStore";
import {
  fetchFacebookAnalytics,
  fetchInstagramAnalytics,
  fetchYouTubeAnalytics,
  fetchLinkedInAnalytics,
  aggregateDirect,
  type DirectAccountAnalytics,
} from "../../cf-shared/directAnalytics";
import { accountsForProfile, loadAssignments, accountRef, ALL_PROFILES } from "../../cf-shared/profiles";

type Env = AcessoEnv;

interface StoredMeta { id: string; label: string; pageId: string; pageAccessToken: string; igAccessToken?: string; igUserId?: string }
interface StoredYouTube { id: string; label: string; clientId: string; clientSecret: string; refreshToken: string }
interface StoredLinkedIn { id: string; label: string; accessToken: string; authorUrn: string }

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

const cacheUrlFor = (profileId: string, days: number) =>
  `https://cache.internal/direct_analytics?profile=${encodeURIComponent(profileId)}&days=${days}`;

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // Os números são das contas do cliente.
  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ accounts: [], totals: null, reason: "KV não configurado" });

  const url = new URL(request.url);
  const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 30, 1), 90);
  const forceRefresh = url.searchParams.get("refresh") === "true";
  const { profileId } = await accountsForProfile(kv, url.searchParams.get("profile_id"));

  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(cacheUrlFor(profileId, days));
  if (!forceRefresh) {
    const cached = await cache.match(cacheKey);
    if (cached) return new Response(await cached.text(), { headers: { ...cors, "Content-Type": "application/json" } });
  }

  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
  const assignments = profileId === ALL_PROFILES ? {} : await loadAssignments(kv);
  // Each backend keeps its own account list, so the profile check is done per
  // source using the same "source:id" key the rest of the app uses.
  const inProfile = (source: "meta" | "youtube" | "linkedin", id: string) =>
    profileId === ALL_PROFILES || assignments[accountRef(source, id)] === profileId;

  const [meta, youtube, linkedin] = await Promise.all([
    readList<StoredMeta>(kv, "meta_accounts"),
    readList<StoredYouTube>(kv, "youtube_accounts"),
    readList<StoredLinkedIn>(kv, "linkedin_accounts"),
  ]);

  const jobs: Promise<DirectAccountAnalytics>[] = [];
  for (const acc of meta) {
    if (!inProfile("meta", acc.id)) continue;
    // One stored Meta account can hold a Page and an Instagram profile; they
    // are different networks with different numbers, so each gets its own row.
    if (acc.pageId) jobs.push(fetchFacebookAnalytics(acc, sinceIso));
    if (acc.igUserId) {
      jobs.push(fetchInstagramAnalytics({ ...acc, igUserId: acc.igUserId }, sinceIso));
    }
  }
  for (const acc of youtube) {
    if (inProfile("youtube", acc.id)) jobs.push(fetchYouTubeAnalytics(acc, sinceIso));
  }
  for (const acc of linkedin) {
    if (inProfile("linkedin", acc.id)) jobs.push(fetchLinkedInAnalytics(acc));
  }

  // allSettled, not all: a thrown error in one fetcher must not take the page
  // down — it becomes that row's error message instead.
  const settled = await Promise.allSettled(jobs);
  const accounts: DirectAccountAnalytics[] = settled.map((r, i) =>
    r.status === "fulfilled"
      ? r.value
      : {
          source: "meta",
          platform: "desconhecida",
          accountId: String(i),
          label: "Conta",
          followers: 0,
          totals: { posts: 0, likes: 0, comments: 0, shares: 0, views: 0, reach: 0, engagement: 0 },
          posts: [],
          error: r.reason instanceof Error ? r.reason.message : "Erro desconhecido",
        }
  );

  const payload = JSON.stringify({
    accounts,
    totals: aggregateDirect(accounts),
    days,
    profileId,
    cachedAt: new Date().toISOString(),
  });

  if (accounts.length > 0) {
    await cache.put(
      cacheKey,
      new Response(payload, { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=1800" } })
    );
  }
  return new Response(payload, { headers: { ...cors, "Content-Type": "application/json" } });
};
