import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ZERNIO_BASE = "https://zernio.com/api/v1";

async function getOrCreateProfileId(zernioApiKey: string): Promise<string> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const sb = createClient(supabaseUrl, serviceKey);

  const { data: settings } = await sb
    .from("user_settings")
    .select("zernio_profile_id")
    .eq("user_key", "default")
    .maybeSingle();

  if (settings?.zernio_profile_id) {
    return settings.zernio_profile_id;
  }

  // Try to list existing profiles first
  const listRes = await fetch(`${ZERNIO_BASE}/profiles`, {
    headers: { Authorization: `Bearer ${zernioApiKey}` },
  });

  if (listRes.ok) {
    const listData = await listRes.json();
    const profiles = listData.profiles || listData.data || (Array.isArray(listData) ? listData : []);
    if (profiles.length > 0) {
      const existingId = profiles[0]._id || profiles[0].id;
      if (existingId) {
        await sb.from("user_settings").upsert(
          { user_key: "default", zernio_profile_id: existingId },
          { onConflict: "user_key" }
        );
        return existingId;
      }
    }
  }

  // Create new profile
  const res = await fetch(`${ZERNIO_BASE}/profiles`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${zernioApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: "Meu Workspace" }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to create Zernio profile: ${res.status} – ${text}`);
  }

  const profile = await res.json();
  const profileId = profile._id || profile.id;

  if (!profileId) {
    throw new Error("Zernio profile creation did not return an ID");
  }

  await sb.from("user_settings").upsert(
    { user_key: "default", zernio_profile_id: profileId },
    { onConflict: "user_key" }
  );

  return profileId;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const zernioApiKey = Deno.env.get("ZERNIO_API_KEY");
    if (!zernioApiKey) {
      return new Response(
        JSON.stringify({ error: "ZERNIO_API_KEY not configured" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const url = new URL(req.url);
    let path = url.searchParams.get("path") || "accounts";

    // Auto-inject profile_id into paths
    const profileId = await getOrCreateProfileId(zernioApiKey);

    if (path === "accounts" || path.startsWith("accounts/")) {
      path = `profiles/${profileId}/${path}`;
    } else if (path === "posts" || path.startsWith("posts/")) {
      path = `profiles/${profileId}/${path}`;
    } else if (path.startsWith("media/")) {
      path = `profiles/${profileId}/${path}`;
    }

    const zernioUrl = `${ZERNIO_BASE}/${path}`;
    const zernioHeaders: Record<string, string> = {
      Authorization: `Bearer ${zernioApiKey}`,
      "Content-Type": "application/json",
    };

    const fetchOptions: RequestInit = {
      method: req.method === "GET" ? "GET" : "POST",
      headers: zernioHeaders,
    };

    if (req.method === "POST" || req.method === "PUT") {
      fetchOptions.method = req.method;
      fetchOptions.body = await req.text();
    }

    const response = await fetch(zernioUrl, fetchOptions);
    const data = await response.text();

    return new Response(data, {
      status: response.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("late-proxy error:", e);
    const message = e instanceof Error ? e.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
