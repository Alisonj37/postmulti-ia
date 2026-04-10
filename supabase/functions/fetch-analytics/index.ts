import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ZERNIO_BASE = "https://zernio.com/api/v1";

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

interface DailyData {
  date: string;
  reach: number;
  engagement: number;
}

async function zernioGet(path: string, apiKey: string): Promise<Response> {
  return fetch(`${ZERNIO_BASE}/${path}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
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

    // 2. Get posts/analytics from Zernio
    const fromDate = new Date();
    fromDate.setDate(fromDate.getDate() - 30);
    const fromStr = fromDate.toISOString().split("T")[0];
    const toStr = new Date().toISOString().split("T")[0];

    // Try analytics endpoint
    const analyticsUrl = new URL(`${ZERNIO_BASE}/analytics`);
    analyticsUrl.searchParams.set("fromDate", fromStr);
    analyticsUrl.searchParams.set("toDate", toStr);
    analyticsUrl.searchParams.set("limit", "200");
    analyticsUrl.searchParams.set("sortBy", "date");
    analyticsUrl.searchParams.set("order", "desc");

    let posts: any[] = [];
    const analyticsRes = await fetch(analyticsUrl.toString(), {
      headers: { Authorization: `Bearer ${zernioApiKey}` },
    });

    if (analyticsRes.ok) {
      const rawData = await analyticsRes.json();
      posts = Array.isArray(rawData) ? rawData : rawData.posts || rawData.data || (rawData.postId ? [rawData] : []);
    } else {
      // Try posts endpoint as fallback
      const postsUrl = new URL(`${ZERNIO_BASE}/posts`);
      postsUrl.searchParams.set("limit", "200");
      postsUrl.searchParams.set("sortBy", "date");
      postsUrl.searchParams.set("order", "desc");
      
      const postsRes = await fetch(postsUrl.toString(), {
        headers: { Authorization: `Bearer ${zernioApiKey}` },
      });
      if (postsRes.ok) {
        const postsData = await postsRes.json();
        posts = Array.isArray(postsData) ? postsData : postsData.posts || postsData.data || [];
      }
    }

    // 3. Build per-platform analytics
    const platformMap: Record<string, PlatformAnalytics> = {};

    // Initialize from accounts
    for (const acc of accounts) {
      const platform = acc.platform || "other";
      if (!platformMap[platform]) {
        platformMap[platform] = {
          platform,
          accountName: acc.name || acc.username || platform,
          accountId: acc._id || acc.id || "",
          impressions: 0,
          reach: 0,
          engagement: 0,
          followers: acc.followers || acc.followerCount || 0,
          followersGained: 0,
          clicks: 0,
          posts: [],
          daily: [],
        };
      }
    }

    // Aggregate posts by platform
    const dailyMap: Record<string, Record<string, { reach: number; engagement: number }>> = {};

    for (const post of posts) {
      const platform = post.platform || "other";
      if (!platformMap[platform]) {
        platformMap[platform] = {
          platform,
          accountName: platform,
          accountId: "",
          impressions: 0,
          reach: 0,
          engagement: 0,
          followers: 0,
          followersGained: 0,
          clicks: 0,
          posts: [],
          daily: [],
        };
      }

      const a = post.analytics || {};
      const reach = a.reach || 0;
      const impressions = a.impressions || 0;
      const likes = a.likes || 0;
      const comments = a.comments || 0;
      const shares = a.shares || 0;
      const clicks = a.clicks || 0;
      const engagement = likes + comments + shares;

      platformMap[platform].reach += reach;
      platformMap[platform].impressions += impressions;
      platformMap[platform].engagement += engagement;
      platformMap[platform].clicks += clicks;

      // Post entry
      platformMap[platform].posts.push({
        id: post._id || post.id || "",
        content: post.content?.slice(0, 120) || "Post",
        platform,
        publishedAt: post.publishedAt || post.scheduledFor || "",
        reach,
        impressions,
        likes,
        comments,
        shares,
        engagement,
        engagementRate: a.engagementRate || (reach > 0 ? (engagement / reach) * 100 : 0),
      });

      // Daily aggregation
      const publishDate = post.publishedAt || post.scheduledFor;
      if (publishDate) {
        const dayKey = publishDate.split("T")[0];
        if (!dailyMap[platform]) dailyMap[platform] = {};
        if (!dailyMap[platform][dayKey]) dailyMap[platform][dayKey] = { reach: 0, engagement: 0 };
        dailyMap[platform][dayKey].reach += reach;
        dailyMap[platform][dayKey].engagement += engagement;
      }
    }

    // Build daily arrays for last 30 days
    for (const platform of Object.keys(platformMap)) {
      const daily: DailyData[] = [];
      for (let i = 0; i < 30; i++) {
        const d = new Date();
        d.setDate(d.getDate() - 29 + i);
        const key = d.toISOString().split("T")[0];
        daily.push({
          date: key,
          reach: dailyMap[platform]?.[key]?.reach || 0,
          engagement: dailyMap[platform]?.[key]?.engagement || 0,
        });
      }
      platformMap[platform].daily = daily;
      // Sort posts by reach desc
      platformMap[platform].posts.sort((a, b) => b.reach - a.reach);
      // Keep top 10
      platformMap[platform].posts = platformMap[platform].posts.slice(0, 10);
    }

    // Try follower stats
    try {
      const followerRes = await zernioGet("accounts/follower-stats", zernioApiKey);
      if (followerRes.ok) {
        const fData = await followerRes.json();
        const fArray = Array.isArray(fData) ? fData : fData.accounts || [];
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

    // Build aggregated totals
    const platforms = Object.values(platformMap);
    const totals = {
      impressions: platforms.reduce((s, p) => s + p.impressions, 0),
      reach: platforms.reduce((s, p) => s + p.reach, 0),
      engagement: platforms.reduce((s, p) => s + p.engagement, 0),
      followers: platforms.reduce((s, p) => s + p.followers, 0),
      followersGained: platforms.reduce((s, p) => s + p.followersGained, 0),
      clicks: platforms.reduce((s, p) => s + p.clicks, 0),
      totalPosts: platforms.reduce((s, p) => s + p.posts.length, 0),
    };

    // Build aggregated daily
    const aggDaily: DailyData[] = [];
    for (let i = 0; i < 30; i++) {
      const d = new Date();
      d.setDate(d.getDate() - 29 + i);
      const key = d.toISOString().split("T")[0];
      let reach = 0, engagement = 0;
      for (const p of platforms) {
        const day = p.daily.find(dd => dd.date === key);
        if (day) { reach += day.reach; engagement += day.engagement; }
      }
      aggDaily.push({ date: key, reach, engagement });
    }

    // All top posts aggregated
    const allPosts = platforms.flatMap(p => p.posts).sort((a, b) => b.reach - a.reach).slice(0, 10);

    // Connected accounts list
    const connectedAccounts = accounts.map((a: any) => ({
      id: a._id || a.id,
      platform: a.platform,
      name: a.name || a.username || a.platform,
      picture: a.picture,
    }));

    return new Response(JSON.stringify({
      noAccounts: false,
      totals,
      daily: aggDaily,
      platforms: Object.fromEntries(platforms.map(p => [p.platform, p])),
      topPosts: allPosts,
      connectedAccounts,
    }), {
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
