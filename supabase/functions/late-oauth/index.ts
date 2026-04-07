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

  const zernioApiKey = Deno.env.get("ZERNIO_API_KEY");
  if (!zernioApiKey) {
    return new Response(
      JSON.stringify({ error: "ZERNIO_API_KEY not configured" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const { searchParams } = new URL(req.url);
  const platform = searchParams.get("platform");
  const profileId = searchParams.get("profile_id");

  if (!platform) {
    return new Response(
      JSON.stringify({ error: "platform query param is required" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  if (!profileId) {
    return new Response(
      JSON.stringify({ error: "profile_id query param is required" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    const zernioUrl = `https://zernio.com/api/v1/profiles/${encodeURIComponent(profileId)}/accounts/connect/${encodeURIComponent(platform)}`;

    const response = await fetch(zernioUrl, {
      method: "GET",
      headers: { Authorization: `Bearer ${zernioApiKey}` },
    });

    const body = await response.text();

    if (!response.ok) {
      console.error("Zernio OAuth error:", response.status, body);
      return new Response(
        JSON.stringify({ error: `Zernio API returned ${response.status}`, detail: body }),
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
