import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ZERNIO_BASE = "https://zernio.com/api/v1";
const CACHE_KEY = "analytics_30d";
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

interface DailyData { date: string; reach: number; engagement: number; impressions: number }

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
  error?: string;
}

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

function getSupabase() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

async function getCachedData(sb: ReturnType<typeof createClient>): Promise<unknown | null> {
  try {
    const { data } = await sb
      .from("analytics_cache")
      .select("data, cached_at")
      .eq("cache_key", CACHE_KEY)
      .maybeSingle();

    if (!data) return null;

    const cachedAt = new Date(data.cached_at).getTime();
    if (Date.now() - cachedAt > CACHE_TTL_MS) return null;

    return data.data;
  } catch { return null; }
}

async function setCachedData(sb: ReturnType<typeof createClient>, payload: unknown) {
  try {
    await sb.from("analytics_cache").upsert(
      { cache_key: CACHE_KEY, data: payload, cached_at: new Date().toISOString() },
      { onConflict: "cache_key" }
    );
  } catch (e) { console.error("Cache write failed:", e); }
}

async function zernioGet(path: string, apiKey: string): Promise<Response> {
  return fetch(`${ZERNIO_BASE}/${path}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
}

function buildDailyArray(posts: PostAnalytics[], days: number): DailyData[] {
  const dailyMap: Record<string, DailyData> = {};
  const result: DailyData[] = [];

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

  const sortedKeys = Object.keys(dailyMap).sort();
  for (const k of sortedKeys) result.push(dailyMap[k]);
  return result;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const zernioApiKey = Deno.env.get("ZERNIO_API_KEY");
    if (!zernioApiKey) {
      return new Response(
        JSON.stringify({ noAccounts: true, reason: "API key não configurada" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Check for force refresh
    const url = new URL(req.url);
    const forceRefresh = url.searchParams.get("refresh") === "true";

    const sb = getSupabase();

    // Try cache first (unless forced)
    if (!forceRefresh) {
      const cached = await getCachedData(sb);
      if (cached) {
        console.log("Returning cached analytics data");
        return new Response(JSON.stringify(cached), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // 1. Get connected accounts
    const accountsRes = await zernioGet("accounts", zernioApiKey);
    if (!accountsRes.ok) {
      const text = await accountsRes.text();
      console.error("Accounts fetch failed:", accountsRes.status, text);
      return new Response(
        JSON.stringify({ noAccounts: true, reason: `Erro ao buscar contas: ${accountsRes.status}` }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const accountsData = await accountsRes.json();
    const accounts = accountsData.accounts || accountsData.data || (Array.isArray(accountsData) ? accountsData : []);

    if (accounts.length === 0) {
      return new Response(
        JSON.stringify({ noAccounts: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Fetch posts/analytics
    const fromDate = new Date();
    fromDate.setDate(fromDate.getDate() - 30);
    const fromStr = fromDate.toISOString().split("T")[0];
    const toStr = new Date().toISOString().split("T")[0];

    // Previous period (30 days before that) for comparison
    const prevFrom = new Date();
    prevFrom.setDate(prevFrom.getDate() - 60);
    const prevFromStr = prevFrom.toISOString().split("T")[0];

    let currentPosts: unknown[] = [];
    let previousPosts: unknown[] = [];

    // Fetch current period posts
    async function fetchPosts(from: string, to: string): Promise<unknown[]> {
      // Try analytics endpoint first
      const analyticsUrl = new URL(`${ZERNIO_BASE}/analytics`);
      analyticsUrl.searchParams.set("fromDate", from);
      analyticsUrl.searchParams.set("toDate", to);
      analyticsUrl.searchParams.set("limit", "500");
      analyticsUrl.searchParams.set("sortBy", "date");
      analyticsUrl.searchParams.set("order", "desc");

      const analyticsRes = await fetch(analyticsUrl.toString(), {
        headers: { Authorization: `Bearer ${zernioApiKey}` },
      });

      if (analyticsRes.ok) {
        const rawData = await analyticsRes.json();
        const posts = Array.isArray(rawData) ? rawData : rawData.posts || rawData.data || [];
        if (posts.length > 0) return posts;
      }

      // Fallback to posts endpoint
      const postsUrl = new URL(`${ZERNIO_BASE}/posts`);
      postsUrl.searchParams.set("fromDate", from);
      postsUrl.searchParams.set("toDate", to);
      postsUrl.searchParams.set("limit", "500");
      postsUrl.searchParams.set("sortBy", "date");
      postsUrl.searchParams.set("order", "desc");

      const postsRes = await fetch(postsUrl.toString(), {
        headers: { Authorization: `Bearer ${zernioApiKey}` },
      });
      if (postsRes.ok) {
        const postsData = await postsRes.json();
        return Array.isArray(postsData) ? postsData : postsData.posts || postsData.data || [];
      }
      return [];
    }

    // Fetch both periods in parallel
    [currentPosts, previousPosts] = await Promise.all([
      fetchPosts(fromStr, toStr),
      fetchPosts(prevFromStr, fromStr),
    ]);

    // 3. Build per-platform analytics
    function extractPostMetrics(post: Record<string, unknown>) {
      const a = (post.analytics || post.metrics || post.stats || {}) as Record<string, number>;
      const reach = a.reach || (post as Record<string, number>).reach || 0;
      const impressions = a.impressions || (post as Record<string, number>).impressions || 0;
      const likes = a.likes || (post as Record<string, number>).likes || (post as Record<string, number>).like_count || 0;
      const comments = a.comments || (post as Record<string, number>).comments || (post as Record<string, number>).comments_count || 0;
      const shares = a.shares || (post as Record<string, number>).shares || 0;
      const clicks = a.clicks || 0;
      const saves = a.saves || (post as Record<string, number>).saved || 0;
      const engagement = likes + comments + shares + saves;
      return { reach, impressions, likes, comments, shares, clicks, engagement, saves };
    }

    function buildPlatformMap(posts: unknown[]): Record<string, { impressions: number; reach: number; engagement: number; clicks: number; postList: PostAnalytics[] }> {
      const map: Record<string, { impressions: number; reach: number; engagement: number; clicks: number; postList: PostAnalytics[] }> = {};

      for (const rawPost of posts) {
        const post = rawPost as Record<string, unknown>;
        const platform = (post.platform as string) || "other";
        if (!map[platform]) {
          map[platform] = { impressions: 0, reach: 0, engagement: 0, clicks: 0, postList: [] };
        }

        const m = extractPostMetrics(post);
        map[platform].impressions += m.impressions;
        map[platform].reach += m.reach;
        map[platform].engagement += m.engagement;
        map[platform].clicks += m.clicks;

        map[platform].postList.push({
          id: (post._id || post.id || "") as string,
          content: ((post.content || post.caption || post.message || "") as string).slice(0, 120) || "Post",
          platform,
          publishedAt: (post.publishedAt || post.scheduledFor || post.created_time || "") as string,
          reach: m.reach,
          impressions: m.impressions,
          likes: m.likes,
          comments: m.comments,
          shares: m.shares,
          engagement: m.engagement,
          engagementRate: m.reach > 0 ? (m.engagement / m.reach) * 100 : 0,
        });
      }
      return map;
    }

    const currentMap = buildPlatformMap(currentPosts);
    const previousMap = buildPlatformMap(previousPosts);

    // Initialize platforms from accounts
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
          followersGained: 0, clicks: 0,
          posts: [], daily: [],
        };
      }
    }

    // Merge post data
    for (const [platform, data] of Object.entries(currentMap)) {
      if (!platformMap[platform]) {
        platformMap[platform] = {
          platform,
          accountName: platform,
          accountId: "",
          impressions: 0, reach: 0, engagement: 0,
          followers: 0, followersGained: 0, clicks: 0,
          posts: [], daily: [],
        };
      }
      platformMap[platform].impressions = data.impressions;
      platformMap[platform].reach = data.reach;
      platformMap[platform].engagement = data.engagement;
      platformMap[platform].clicks = data.clicks;
      platformMap[platform].posts = data.postList.sort((a, b) => b.reach - a.reach).slice(0, 10);
    }

    // Build daily arrays
    for (const platform of Object.keys(platformMap)) {
      const posts = currentMap[platform]?.postList || [];
      platformMap[platform].daily = buildDailyArray(posts, 30);
    }

    // Try follower stats
    try {
      const followerRes = await zernioGet("accounts/follower-stats", zernioApiKey);
      if (followerRes.ok) {
        const fData = await followerRes.json();
        const fArray = Array.isArray(fData) ? fData : fData.accounts || fData.data || [];
        for (const f of fArray) {
          const platform = f.platform;
          if (platform && platformMap[platform]) {
            platformMap[platform].followersGained = f.netChange || f.newFollowers || 0;
            if (f.followers || f.followerCount) {
              platformMap[platform].followers = f.followers || f.followerCount;
            }
          }
        }
      }
    } catch { /* ignore */ }

    // Calculate percentage changes (current vs previous period)
    function calcChange(current: number, previous: number): number {
      if (previous === 0) return current > 0 ? 100 : 0;
      return Math.round(((current - previous) / previous) * 100);
    }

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

    // Previous period totals
    const prevTotals = {
      impressions: 0, reach: 0, engagement: 0, clicks: 0,
    };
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

    // Per-platform changes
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

    // Build aggregated daily
    const aggDaily: DailyData[] = [];
    for (let i = 0; i < 30; i++) {
      const d = new Date();
      d.setDate(d.getDate() - 29 + i);
      const key = d.toISOString().split("T")[0];
      let reach = 0, engagement = 0, impressions = 0;
      for (const p of platforms) {
        const day = p.daily.find(dd => dd.date === key);
        if (day) { reach += day.reach; engagement += day.engagement; impressions += day.impressions; }
      }
      aggDaily.push({ date: key, reach, engagement, impressions });
    }

    const allPosts = platforms.flatMap(p => p.posts).sort((a, b) => b.reach - a.reach).slice(0, 10);

    const connectedAccounts = accounts.map((a: Record<string, unknown>) => ({
      id: a._id || a.id,
      platform: a.platform,
      name: a.name || a.username || a.platform,
      picture: a.picture,
      status: a.status,
    }));

    const result = {
      noAccounts: false,
      totals: currentTotals,
      changes,
      platformChanges,
      daily: aggDaily,
      platforms: Object.fromEntries(platforms.map(p => [p.platform, p])),
      topPosts: allPosts,
      connectedAccounts,
      cachedAt: new Date().toISOString(),
    };

    // Save to cache
    await setCachedData(sb, result);

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("fetch-analytics error:", e);
    return new Response(
      JSON.stringify({ noAccounts: false, error: e instanceof Error ? e.message : "Erro desconhecido" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
