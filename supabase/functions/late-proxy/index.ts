import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const LATE_BASE = "https://api.getlate.dev/api/v1";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const LATE_API_KEY = Deno.env.get("LATE_API_KEY");
    if (!LATE_API_KEY) {
      return new Response(
        JSON.stringify({ error: "LATE_API_KEY not configured" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const url = new URL(req.url);
    // The "path" query param tells us which Late endpoint to hit
    const path = url.searchParams.get("path") || "accounts";

    const lateUrl = `${LATE_BASE}/${path}`;
    const lateHeaders: Record<string, string> = {
      Authorization: `Bearer ${LATE_API_KEY}`,
      "Content-Type": "application/json",
    };

    const fetchOptions: RequestInit = {
      method: req.method === "GET" ? "GET" : "POST",
      headers: lateHeaders,
    };

    // Forward body for POST requests
    if (req.method === "POST" || req.method === "PUT") {
      fetchOptions.method = req.method;
      fetchOptions.body = await req.text();
    }

    const response = await fetch(lateUrl, fetchOptions);
    const data = await response.text();

    return new Response(data, {
      status: response.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("late-proxy error:", e);
    const message = e instanceof Error ? e.message : "Unknown error";
    const isDns = message.includes("dns error") || message.includes("failed to lookup");
    return new Response(
      JSON.stringify({ error: message, accounts: [], fallback: true }),
      { status: isDns ? 200 : 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
