import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const LATE_API_KEY = Deno.env.get("LATE_API_KEY");
    if (!LATE_API_KEY) {
      // Return fallback flag so frontend uses mock data gracefully
      return new Response(
        JSON.stringify({ fallback: true, reason: "LATE_API_KEY not configured" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const url = new URL(req.url);
    const endpoint = url.searchParams.get("endpoint") || "analytics";

    const apiUrl = `https://api.getlate.dev/v1/${endpoint}`;
    const response = await fetch(apiUrl, {
      headers: { Authorization: `Bearer ${LATE_API_KEY}` },
    });

    if (!response.ok) {
      const text = await response.text();
      console.error("Late API error:", response.status, text);
      return new Response(
        JSON.stringify({ fallback: true, reason: `Late API returned ${response.status}` }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const data = await response.json();
    return new Response(JSON.stringify(data), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.warn("fetch-analytics error:", e);
    // Return 200 with fallback flag instead of 500 so frontend degrades gracefully
    return new Response(
      JSON.stringify({ fallback: true, reason: e instanceof Error ? e.message : "Unknown error" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
