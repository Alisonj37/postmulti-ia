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
    const ZERNIO_API_KEY = Deno.env.get("ZERNIO_API_KEY");
    if (!ZERNIO_API_KEY) {
      return new Response(
        JSON.stringify({ fallback: true, reason: "ZERNIO_API_KEY not configured" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const url = new URL(req.url);
    const endpoint = url.searchParams.get("endpoint") || "analytics";

    const apiUrl = `https://zernio.com/api/v1/${endpoint}`;
    const response = await fetch(apiUrl, {
      headers: { Authorization: `Bearer ${ZERNIO_API_KEY}` },
    });

    if (!response.ok) {
      const text = await response.text();
      console.error("Zernio API error:", response.status, text);
      return new Response(
        JSON.stringify({ fallback: true, reason: `Zernio API returned ${response.status}` }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const data = await response.json();
    return new Response(JSON.stringify(data), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.warn("fetch-analytics error:", e);
    return new Response(
      JSON.stringify({ fallback: true, reason: e instanceof Error ? e.message : "Unknown error" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
