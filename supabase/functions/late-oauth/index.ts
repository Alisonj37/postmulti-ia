import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const lateApiKey = Deno.env.get("LATE_API_KEY");
  if (!lateApiKey) {
    return new Response(
      JSON.stringify({ error: "LATE_API_KEY not configured" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const { searchParams } = new URL(req.url);
  const platform = searchParams.get("platform");
  const redirectUri = searchParams.get("redirect_uri");

  if (!platform) {
    return new Response(
      JSON.stringify({ error: "platform query param is required" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  if (!redirectUri) {
    return new Response(
      JSON.stringify({ error: "redirect_uri query param is required" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    const lateUrl = `https://api.getlate.dev/v1/oauth/connect?platform=${encodeURIComponent(platform)}&redirect_uri=${encodeURIComponent(redirectUri)}`;

    const response = await fetch(lateUrl, {
      method: "GET",
      headers: { Authorization: `Bearer ${lateApiKey}` },
    });

    const body = await response.text();

    if (!response.ok) {
      console.error("Late OAuth error:", response.status, body);
      return new Response(
        JSON.stringify({ error: `Late API returned ${response.status}`, detail: body }),
        { status: response.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(body, {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("late-oauth error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
