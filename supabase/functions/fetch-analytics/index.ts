import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ZERNIO_BASE = "https://zernio.com/api/v1";

async function getProfileId(zernioApiKey: string): Promise<string | null> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const sb = createClient(supabaseUrl, serviceKey);

  const { data } = await sb
    .from("user_settings")
    .select("zernio_profile_id")
    .eq("user_key", "default")
    .maybeSingle();

  if (data?.zernio_profile_id) return data.zernio_profile_id;

  // Try listing profiles
  const listRes = await fetch(`${ZERNIO_BASE}/profiles`, {
    headers: { Authorization: `Bearer ${zernioApiKey}` },
  });
  if (listRes.ok) {
    const listData = await listRes.json();
    const profiles = listData.profiles || listData.data || (Array.isArray(listData) ? listData : []);
    if (profiles.length > 0) {
      const id = profiles[0]._id || profiles[0].id;
      if (id) {
        await sb.from("user_settings").upsert(
          { user_key: "default", zernio_profile_id: id },
          { onConflict: "user_key" }
        );
        return id;
      }
    }
  }
  return null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const zernioApiKey = Deno.env.get("ZERNIO_API_KEY");
    if (!zernioApiKey) {
      return new Response(
        JSON.stringify({ noAccounts: true, reason: "ZERNIO_API_KEY not configured" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Check if there are connected accounts
    const accountsRes = await fetch(`${ZERNIO_BASE}/accounts`, {
      headers: { Authorization: `Bearer ${zernioApiKey}` },
    });

    let hasAccounts = false;
    if (accountsRes.ok) {
      const accountsData = await accountsRes.json();
      const accounts = accountsData.accounts || [];
      hasAccounts = accounts.length > 0;
    }

    if (!hasAccounts) {
      return new Response(
        JSON.stringify({ noAccounts: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Get analytics - last 30 days
    const fromDate = new Date();
    fromDate.setDate(fromDate.getDate() - 30);
    const fromStr = fromDate.toISOString().split("T")[0];
    const toStr = new Date().toISOString().split("T")[0];

    const profileId = await getProfileId(zernioApiKey);

    const analyticsUrl = new URL(`${ZERNIO_BASE}/analytics`);
    analyticsUrl.searchParams.set("fromDate", fromStr);
    analyticsUrl.searchParams.set("toDate", toStr);
    analyticsUrl.searchParams.set("limit", "100");
    analyticsUrl.searchParams.set("sortBy", "date");
    analyticsUrl.searchParams.set("order", "desc");
    if (profileId) analyticsUrl.searchParams.set("profileId", profileId);

    const analyticsRes = await fetch(analyticsUrl.toString(), {
      headers: { Authorization: `Bearer ${zernioApiKey}` },
    });

    if (!analyticsRes.ok) {
      const text = await analyticsRes.text();
      console.error("Zernio analytics error:", analyticsRes.status, text);
      return new Response(
        JSON.stringify({ noAccounts: false, noData: true, reason: `API ${analyticsRes.status}` }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const rawData = await analyticsRes.json();

    // rawData can be a single post or an array/paginated list
    const posts = Array.isArray(rawData) ? rawData : rawData.posts || rawData.data || (rawData.postId ? [rawData] : []);

    // Aggregate KPIs from all posts
    let totalReach = 0;
    let totalEngagement = 0;
    let totalClicks = 0;
    let totalImpressions = 0;

    // Build daily aggregation
    const dailyMap: Record<string, { reach: number; engagement: number }> = {};

    // Top posts by engagement
    const postsList: Array<{
      title: string;
      platform: string;
      reach: number;
      engagementRate: number;
    }> = [];

    // Platform engagement aggregation
    const platformMap: Record<string, number> = {};

    for (const post of posts) {
      const a = post.analytics || {};
      const reach = a.reach || 0;
      const likes = a.likes || 0;
      const comments = a.comments || 0;
      const shares = a.shares || 0;
      const clicks = a.clicks || 0;
      const impressions = a.impressions || 0;
      const engagement = likes + comments + shares;

      totalReach += reach;
      totalEngagement += engagement;
      totalClicks += clicks;
      totalImpressions += impressions;

      // Daily
      const publishDate = post.publishedAt || post.scheduledFor;
      if (publishDate) {
        const dayKey = publishDate.split("T")[0];
        if (!dailyMap[dayKey]) dailyMap[dayKey] = { reach: 0, engagement: 0 };
        dailyMap[dayKey].reach += reach;
        dailyMap[dayKey].engagement += engagement;
      }

      // Platform
      const platform = post.platform || "other";
      platformMap[platform] = (platformMap[platform] || 0) + engagement;

      // Top posts
      postsList.push({
        title: post.content?.slice(0, 50) || "Post",
        platform,
        reach,
        engagementRate: a.engagementRate || 0,
      });
    }

    // Sort top posts by reach
    postsList.sort((a, b) => b.reach - a.reach);
    const topPosts = postsList.slice(0, 4).map((p) => ({
      title: p.title,
      platform: p.platform,
      reach: p.reach >= 1000 ? `${(p.reach / 1000).toFixed(1)}K` : String(p.reach),
      engagement: `${p.engagementRate.toFixed(1)}%`,
    }));

    // Build daily array for last 30 days
    const daily: Array<{ date: string; reach: number; engagement: number }> = [];
    for (let i = 0; i < 30; i++) {
      const d = new Date();
      d.setDate(d.getDate() - 29 + i);
      const key = d.toISOString().split("T")[0];
      daily.push({
        date: key,
        reach: dailyMap[key]?.reach || 0,
        engagement: dailyMap[key]?.engagement || 0,
      });
    }

    // Platform engagement for chart
    const PLATFORM_COLORS: Record<string, string> = {
      instagram: "#E1306C",
      facebook: "#1877F2",
      tiktok: "#000000",
      linkedin: "#0A66C2",
      youtube: "#FF0000",
      twitter: "#1DA1F2",
      pinterest: "#E60023",
      bluesky: "#0085FF",
      threads: "#666666",
    };

    const platformEngagement = Object.entries(platformMap).map(([name, value]) => ({
      name: name.charAt(0).toUpperCase() + name.slice(1),
      value,
      fill: PLATFORM_COLORS[name] || "#888888",
    }));

    // Try follower stats
    let newFollowers = 0;
    try {
      const followerRes = await fetch(`${ZERNIO_BASE}/accounts/follower-stats`, {
        headers: { Authorization: `Bearer ${zernioApiKey}` },
      });
      if (followerRes.ok) {
        const fData = await followerRes.json();
        // Sum net change across all accounts
        if (Array.isArray(fData)) {
          newFollowers = fData.reduce((sum: number, a: any) => sum + (a.netChange || a.newFollowers || 0), 0);
        } else if (fData.accounts) {
          newFollowers = fData.accounts.reduce((sum: number, a: any) => sum + (a.netChange || a.newFollowers || 0), 0);
        } else {
          newFollowers = fData.newFollowers || fData.netChange || 0;
        }
      }
    } catch { /* ignore */ }

    return new Response(JSON.stringify({
      noAccounts: false,
      reach: totalReach,
      engagement: totalEngagement,
      clicks: totalClicks,
      impressions: totalImpressions,
      newFollowers,
      daily,
      topPosts,
      platformEngagement,
      totalPosts: posts.length,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("fetch-analytics error:", e);
    return new Response(
      JSON.stringify({ noAccounts: false, noData: true, reason: e instanceof Error ? e.message : "Unknown error" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
