// Analytics aggregation, ported from the old Supabase fetch-analytics edge
// function to run on Cloudflare. Reads from the Zernio API using the user's
// ZERNIO_API_KEY. The Supabase analytics_cache table dependency was dropped;
// callers may add their own caching (e.g. the Cloudflare Cache API).

import { ZERNIO_BASE } from "./zernio";

interface DailyData { date: string; reach: number; engagement: number; impressions: number }

interface PostAnalytics {
  id: string;
  content: string;
  platform: string;
  publishedAt: string;
  reach: number;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  engagement: number;
  engagementRate: number;
}

interface PlatformAnalytics {
  platform: string;
  accountName: string;
  accountId: string;
  impressions: number;
  reach: number;
  engagement: number;
  followers: number;
  followersGained: number;
  clicks: number;
  posts: PostAnalytics[];
  daily: DailyData[];
}

function zernioGet(path: string, apiKey: string): Promise<Response> {
  return fetch(`${ZERNIO_BASE}/${path}`, { headers: { Authorization: `Bearer ${apiKey}` } });
}

function buildDailyArray(posts: PostAnalytics[], days: number): DailyData[] {
  const dailyMap: Record<string, DailyData> = {};
  for (let i = 0; i < days; i++) {
    const d = new Date();
    d.setDate(d.getDate() - (days - 1) + i);
    const key = d.toISOString().split("T")[0];
    dailyMap[key] = { date: key, reach: 0, engagement: 0, impressions: 0 };
  }
  for (const post of posts) {
    if (!post.publishedAt) continue;
    const dayKey = post.publishedAt.split("T")[0];
    if (dailyMap[dayKey]) {
      dailyMap[dayKey].reach += post.reach;
      dailyMap[dayKey].engagement += post.engagement;
      dailyMap[dayKey].impressions += post.impressions;
    }
  }
  return Object.keys(dailyMap).sort().map((k) => dailyMap[k]);
}

const METRIC_KEYS = ["reach", "impressions", "likes", "like_count", "comments", "comments_count", "shares", "clicks", "saves", "saved"];

function extractPostMetrics(post: Record<string, unknown>) {
  const a = (post.analytics || post.metrics || post.stats || post.insights || {}) as Record<string, number>;
  const p = post as Record<string, number>;
  const reach = a.reach || p.reach || 0;
  const impressions = a.impressions || p.impressions || 0;
  const likes = a.likes || p.likes || p.like_count || 0;
  const comments = a.comments || p.comments || p.comments_count || 0;
  const shares = a.shares || p.shares || 0;
  const clicks = a.clicks || p.clicks || 0;
  const saves = a.saves || p.saved || 0;
  const engagement = likes + comments + shares + saves;
  // Whether the payload carried any metric FIELD at all — not whether it was
  // non-zero. It's the only way to tell "this post got no engagement" apart
  // from "the API never sent metrics", and those need opposite reactions.
  const present = METRIC_KEYS.some((k) => k in a || k in (post as Record<string, unknown>));
  return { reach, impressions, likes, comments, shares, clicks, engagement, saves, present };
}

type Metrics = ReturnType<typeof extractPostMetrics>;

/** Per-network numbers win; the post-level ones are the fallback. */
function preferLeg(leg: Metrics, post: Metrics): Metrics {
  const pick = (a: number, b: number) => (a || b || 0);
  const likes = pick(leg.likes, post.likes);
  const comments = pick(leg.comments, post.comments);
  const shares = pick(leg.shares, post.shares);
  const saves = pick(leg.saves, post.saves);
  return {
    reach: pick(leg.reach, post.reach),
    impressions: pick(leg.impressions, post.impressions),
    likes, comments, shares, saves,
    clicks: pick(leg.clicks, post.clicks),
    engagement: likes + comments + shares + saves,
    present: leg.present || post.present,
  };
}

/** Statuses that mean the post is not live, so it must not count as published. */
const NOT_LIVE = new Set(["draft", "scheduled", "failed", "cancelled", "canceled", "error"]);

/**
 * Zernio sends the leg's account either as a bare id or as a populated object.
 * Returns null when neither shape is present.
 */
function legAccountId(leg: Record<string, unknown>): string | null {
  const raw = leg.accountId ?? leg.account;
  if (typeof raw === "string" && raw) return raw;
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    const id = o._id || o.id;
    if (typeof id === "string" && id) return id;
  }
  return null;
}

type PlatformBucket = { impressions: number; reach: number; engagement: number; clicks: number; postList: PostAnalytics[] };

/**
 * A Zernio post spans several networks, and the per-network detail — platform,
 * status, publish time and the metrics — lives in a nested "platforms" array,
 * exactly as list_posts already flattens it. Reading the top-level
 * post.platform (which Zernio does not set) sent every post to the "other"
 * bucket and left every real platform empty, so the whole dashboard showed
 * zeros. Each network leg is now its own row.
 */
export function buildPlatformMap(
  posts: unknown[],
  allowedAccountIds?: Set<string>
): { map: Record<string, PlatformBucket>; metricsSeen: boolean } {
  const map: Record<string, PlatformBucket> = {};
  let metricsSeen = false;

  // Only filter by account when the payload actually identifies accounts. If
  // Zernio ever stops populating that field, a strict filter would empty the
  // whole dashboard and look like a new bug; degrading to "no profile filter"
  // shows too much rather than nothing, which is the safer way to be wrong.
  const canFilterByAccount =
    !!allowedAccountIds &&
    posts.some((p) => {
      const post = p as Record<string, unknown>;
      const legs = (Array.isArray(post.platforms) ? post.platforms : [post]) as Record<string, unknown>[];
      return legs.some((leg) => legAccountId(leg) !== null);
    });

  for (const rawPost of posts) {
    const post = rawPost as Record<string, unknown>;
    const entries = (Array.isArray(post.platforms) ? post.platforms : []) as Record<string, unknown>[];
    // No nested array means the flat shape (the /analytics endpoint, or a
    // single-network post) — treat the post itself as its one leg.
    const legs = entries.length > 0 ? entries : [post];
    const postMetrics = extractPostMetrics(post);

    for (const leg of legs) {
      const status = String(leg.status || post.status || "").toLowerCase();
      if (NOT_LIVE.has(status)) continue;

      if (canFilterByAccount) {
        const accId = legAccountId(leg);
        if (!accId || !allowedAccountIds!.has(accId)) continue;
      }

      const platform = String(leg.platform || post.platform || "other");
      if (!map[platform]) map[platform] = { impressions: 0, reach: 0, engagement: 0, clicks: 0, postList: [] };

      const m = leg === post ? postMetrics : preferLeg(extractPostMetrics(leg), postMetrics);
      if (m.present) metricsSeen = true;

      map[platform].impressions += m.impressions;
      map[platform].reach += m.reach;
      map[platform].engagement += m.engagement;
      map[platform].clicks += m.clicks;
      map[platform].postList.push({
        id: (post._id || post.id || "") as string,
        content: ((post.content || post.caption || post.message || "") as string).slice(0, 120) || "Post",
        platform,
        publishedAt: (leg.publishedAt || post.publishedAt || leg.scheduledFor || post.scheduledFor || post.created_time || "") as string,
        reach: m.reach,
        impressions: m.impressions,
        likes: m.likes,
        comments: m.comments,
        shares: m.shares,
        engagement: m.engagement,
        engagementRate: m.reach > 0 ? (m.engagement / m.reach) * 100 : 0,
      });
    }
  }
  return { map, metricsSeen };
}

function calcChange(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

/** Where a list of posts can hide in an API envelope, in the order we try. */
const LIST_KEYS = ["posts", "data", "results", "items", "analytics"];

/**
 * Finds the array of posts in a response envelope.
 *
 * The old one-liner was `rawData.posts || rawData.data || []`, which breaks on
 * a nested envelope: if `data` is an *object* (`{overview, posts}`), the result
 * is that object, `.length` is undefined, the "did we get anything?" check
 * fails, and the caller silently falls back to /posts — an endpoint that
 * carries no metrics at all. That is why every number was zero.
 */
export function extractPostList(data: unknown): { posts: unknown[]; path: string } | null {
  if (Array.isArray(data)) return { posts: data, path: "root" };
  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;

  for (const key of LIST_KEYS) {
    if (Array.isArray(obj[key])) return { posts: obj[key] as unknown[], path: key };
  }
  // One level deeper — { data: { posts: [...] } } and friends.
  for (const outer of LIST_KEYS) {
    const inner = obj[outer];
    if (inner && typeof inner === "object" && !Array.isArray(inner)) {
      const innerObj = inner as Record<string, unknown>;
      for (const key of LIST_KEYS) {
        if (Array.isArray(innerObj[key])) return { posts: innerObj[key] as unknown[], path: `${outer}.${key}` };
      }
    }
  }
  return null;
}

/**
 * A one-line sketch of an unknown payload: key names and what sits under them.
 * Carries no values, so it can be surfaced in the UI without leaking content —
 * it exists so a shape we guessed wrong can be seen instead of theorised about.
 */
export function describeShape(data: unknown): string {
  if (Array.isArray(data)) return `array(${data.length})`;
  if (!data || typeof data !== "object") return typeof data;
  return Object.entries(data as Record<string, unknown>)
    .slice(0, 12)
    .map(([k, v]) => {
      if (Array.isArray(v)) return `${k}: array(${v.length})`;
      if (v && typeof v === "object") return `${k}: {${Object.keys(v as object).slice(0, 8).join(", ")}}`;
      return `${k}: ${typeof v}`;
    })
    .join(" · ");
}

export interface AnalyticsOptions {
  /**
   * When given, only these Zernio account ids are reported — this is how the
   * active profile reaches Analytics, the same way it already filters every
   * other account list in the app.
   */
  accountIds?: Set<string>;
}

export async function fetchAnalytics(apiKey: string, options: AnalyticsOptions = {}): Promise<unknown> {
  const accountsRes = await zernioGet("accounts", apiKey);
  if (!accountsRes.ok) {
    return { noAccounts: true, reason: `Erro ao buscar contas: ${accountsRes.status}` };
  }
  const accountsData = await accountsRes.json();
  const allAccounts = accountsData.accounts || accountsData.data || (Array.isArray(accountsData) ? accountsData : []);
  const accounts = options.accountIds
    ? allAccounts.filter((a: Record<string, unknown>) => options.accountIds!.has(String(a._id || a.id || "")))
    : allAccounts;
  if (accounts.length === 0) {
    // "Connect a network" would be wrong advice when networks ARE connected
    // and the active profile simply has none of them assigned.
    return allAccounts.length > 0
      ? {
          noAccounts: true,
          reason:
            "Nenhuma conta do perfil ativo. Vá em Perfis para atribuir contas a ele, ou escolha \"Todos os perfis\" no seletor do topo.",
        }
      : { noAccounts: true };
  }

  const fromDate = new Date();
  fromDate.setDate(fromDate.getDate() - 30);
  const fromStr = fromDate.toISOString().split("T")[0];
  const toStr = new Date().toISOString().split("T")[0];
  const prevFrom = new Date();
  prevFrom.setDate(prevFrom.getDate() - 60);
  const prevFromStr = prevFrom.toISOString().split("T")[0];

  /** Which upstream endpoint supplied the data, and what the analytics one looked like. */
  interface Probe {
    source: "analytics" | "posts" | "none";
    analyticsStatus: number | string;
    analyticsPath: string | null;
    analyticsShape: string;
  }

  async function fetchPosts(from: string, to: string): Promise<{ posts: unknown[]; probe: Probe }> {
    const probe: Probe = { source: "none", analyticsStatus: "-", analyticsPath: null, analyticsShape: "-" };

    const analyticsUrl = new URL(`${ZERNIO_BASE}/analytics`);
    analyticsUrl.searchParams.set("fromDate", from);
    analyticsUrl.searchParams.set("toDate", to);
    analyticsUrl.searchParams.set("limit", "500");
    analyticsUrl.searchParams.set("sortBy", "date");
    analyticsUrl.searchParams.set("order", "desc");
    try {
      const analyticsRes = await fetch(analyticsUrl.toString(), { headers: { Authorization: `Bearer ${apiKey}` } });
      probe.analyticsStatus = analyticsRes.status;
      if (analyticsRes.ok) {
        const rawData = await analyticsRes.json();
        probe.analyticsShape = describeShape(rawData);
        const found = extractPostList(rawData);
        probe.analyticsPath = found?.path ?? null;
        if (found && found.posts.length > 0) {
          probe.source = "analytics";
          return { posts: found.posts, probe };
        }
      }
    } catch (e) {
      probe.analyticsStatus = e instanceof Error ? e.message.slice(0, 60) : "erro";
    }

    // Fallback. This endpoint lists posts without metrics, so landing here is
    // exactly the state that makes the whole dashboard read zero.
    const postsUrl = new URL(`${ZERNIO_BASE}/posts`);
    postsUrl.searchParams.set("fromDate", from);
    postsUrl.searchParams.set("toDate", to);
    postsUrl.searchParams.set("limit", "500");
    postsUrl.searchParams.set("sortBy", "date");
    postsUrl.searchParams.set("order", "desc");
    const postsRes = await fetch(postsUrl.toString(), { headers: { Authorization: `Bearer ${apiKey}` } });
    if (postsRes.ok) {
      const found = extractPostList(await postsRes.json());
      if (found) {
        probe.source = "posts";
        return { posts: found.posts, probe };
      }
    }
    return { posts: [], probe };
  }

  const [current, previous] = await Promise.all([
    fetchPosts(fromStr, toStr),
    fetchPosts(prevFromStr, fromStr),
  ]);
  const currentPosts = current.posts;
  const previousPosts = previous.posts;
  const probe = current.probe;

  const { map: currentMap, metricsSeen } = buildPlatformMap(currentPosts, options.accountIds);
  const { map: previousMap } = buildPlatformMap(previousPosts, options.accountIds);
  const platformMap: Record<string, PlatformAnalytics> = {};

  for (const acc of accounts) {
    const platform = (acc.platform || "other") as string;
    if (!platformMap[platform]) {
      platformMap[platform] = {
        platform,
        accountName: acc.name || acc.username || platform,
        accountId: acc._id || acc.id || "",
        impressions: 0, reach: 0, engagement: 0,
        followers: acc.followers || acc.followerCount || 0,
        followersGained: 0, clicks: 0, posts: [], daily: [],
      };
    }
  }

  for (const [platform, data] of Object.entries(currentMap)) {
    if (!platformMap[platform]) {
      platformMap[platform] = {
        platform, accountName: platform, accountId: "",
        impressions: 0, reach: 0, engagement: 0,
        followers: 0, followersGained: 0, clicks: 0, posts: [], daily: [],
      };
    }
    platformMap[platform].impressions = data.impressions;
    platformMap[platform].reach = data.reach;
    platformMap[platform].engagement = data.engagement;
    platformMap[platform].clicks = data.clicks;
    platformMap[platform].posts = data.postList.sort((a, b) => b.reach - a.reach).slice(0, 10);
  }

  for (const platform of Object.keys(platformMap)) {
    const posts = currentMap[platform]?.postList || [];
    platformMap[platform].daily = buildDailyArray(posts, 30);
  }

  try {
    const followerRes = await zernioGet("accounts/follower-stats", apiKey);
    if (followerRes.ok) {
      const fData = await followerRes.json();
      const fArray = Array.isArray(fData) ? fData : fData.accounts || fData.data || [];
      for (const f of fArray) {
        const platform = f.platform;
        if (platform && platformMap[platform]) {
          platformMap[platform].followersGained = f.netChange || f.newFollowers || 0;
          if (f.followers || f.followerCount) platformMap[platform].followers = f.followers || f.followerCount;
        }
      }
    }
  } catch { /* ignore */ }

  const platforms = Object.values(platformMap);
  const currentTotals = {
    impressions: platforms.reduce((s, p) => s + p.impressions, 0),
    reach: platforms.reduce((s, p) => s + p.reach, 0),
    engagement: platforms.reduce((s, p) => s + p.engagement, 0),
    followers: platforms.reduce((s, p) => s + p.followers, 0),
    followersGained: platforms.reduce((s, p) => s + p.followersGained, 0),
    clicks: platforms.reduce((s, p) => s + p.clicks, 0),
    totalPosts: platforms.reduce((s, p) => s + p.posts.length, 0),
  };

  const prevTotals = { impressions: 0, reach: 0, engagement: 0, clicks: 0 };
  for (const data of Object.values(previousMap)) {
    prevTotals.impressions += data.impressions;
    prevTotals.reach += data.reach;
    prevTotals.engagement += data.engagement;
    prevTotals.clicks += data.clicks;
  }

  const changes = {
    impressions: calcChange(currentTotals.impressions, prevTotals.impressions),
    reach: calcChange(currentTotals.reach, prevTotals.reach),
    engagement: calcChange(currentTotals.engagement, prevTotals.engagement),
    clicks: calcChange(currentTotals.clicks, prevTotals.clicks),
  };

  const platformChanges: Record<string, { impressions: number; reach: number; engagement: number }> = {};
  for (const p of Object.keys(platformMap)) {
    const prev = previousMap[p];
    const curr = currentMap[p];
    platformChanges[p] = {
      impressions: calcChange(curr?.impressions || 0, prev?.impressions || 0),
      reach: calcChange(curr?.reach || 0, prev?.reach || 0),
      engagement: calcChange(curr?.engagement || 0, prev?.engagement || 0),
    };
  }

  const aggDaily: DailyData[] = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date();
    d.setDate(d.getDate() - 29 + i);
    const key = d.toISOString().split("T")[0];
    let reach = 0, engagement = 0, impressions = 0;
    for (const p of platforms) {
      const day = p.daily.find((dd) => dd.date === key);
      if (day) { reach += day.reach; engagement += day.engagement; impressions += day.impressions; }
    }
    aggDaily.push({ date: key, reach, engagement, impressions });
  }

  const allPosts = platforms.flatMap((p) => p.posts).sort((a, b) => b.reach - a.reach).slice(0, 10);
  const connectedAccounts = accounts.map((a: Record<string, unknown>) => ({
    id: a._id || a.id,
    platform: a.platform,
    name: a.name || a.username || a.platform,
    picture: a.picture,
    status: a.status,
  }));

  // A dashboard full of zeros is ambiguous: it reads as "nobody saw your
  // posts", when it may simply mean the upstream API sent no metric fields at
  // all. Say which one it is instead of letting the reader guess.
  const metricsAvailable = metricsSeen || currentTotals.totalPosts === 0;

  // When metrics are missing, the useful question is "which endpoint answered".
  // /posts has no metrics by design, so landing there explains the zeros
  // completely — and the shape line shows where the analytics list really is
  // if we looked in the wrong place.
  const diagnosis = metricsAvailable
    ? undefined
    : probe.source === "posts"
      ? `A resposta veio do endpoint /posts, que não traz métricas. O /analytics respondeu HTTP ${probe.analyticsStatus} e o formato foi: ${probe.analyticsShape}`
      : `Origem dos dados: ${probe.source}. /analytics respondeu HTTP ${probe.analyticsStatus}, lista encontrada em "${probe.analyticsPath ?? "nenhum campo"}", formato: ${probe.analyticsShape}`;

  return {
    noAccounts: false,
    totals: currentTotals,
    changes,
    platformChanges,
    daily: aggDaily,
    platforms: Object.fromEntries(platforms.map((p) => [p.platform, p])),
    topPosts: allPosts,
    connectedAccounts,
    metricsAvailable,
    ...(metricsAvailable
      ? {}
      : {
          metricsNote:
            "A Zernio devolveu as publicações, mas nenhum campo de métrica (alcance, impressões, curtidas) veio junto. Os zeros abaixo significam 'sem dados', não 'sem desempenho'.",
          metricsDiagnosis: diagnosis,
        }),
    cachedAt: new Date().toISOString(),
  };
}
