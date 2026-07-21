import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

// Manages the MCP access token server-side (service role bypasses RLS, and no
// dependency on the table's unique constraint), so the Settings page works
// regardless of the production database's policy state.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const TOKEN_NAME = "mcp_access_token";

function getSupabase() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `pmia_${hex}`;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { action } = await req.json().catch(() => ({ action: "" }));
    const sb = getSupabase();

    const { data: existing, error: readError } = await sb
      .from("user_api_keys")
      .select("id, api_key_value")
      .eq("api_key_name", TOKEN_NAME)
      .limit(1)
      .maybeSingle();
    if (readError) throw readError;

    switch (action) {
      case "get":
        return jsonResponse({ token: existing?.api_key_value ?? null });

      case "generate": {
        const token = generateToken();
        if (existing) {
          const { error } = await sb
            .from("user_api_keys")
            .update({ api_key_value: token, updated_at: new Date().toISOString() })
            .eq("id", existing.id);
          if (error) throw error;
        } else {
          const { error } = await sb
            .from("user_api_keys")
            .insert({ user_key: "default", api_key_name: TOKEN_NAME, api_key_value: token });
          if (error) throw error;
        }
        return jsonResponse({ token });
      }

      case "revoke": {
        const { error } = await sb
          .from("user_api_keys")
          .delete()
          .eq("api_key_name", TOKEN_NAME);
        if (error) throw error;
        return jsonResponse({ ok: true });
      }

      default:
        return jsonResponse({ error: "Ação inválida. Use: get, generate ou revoke." }, 400);
    }
  } catch (e) {
    console.error("mcp-token error:", e);
    const message = e instanceof Error ? e.message : "Erro desconhecido";
    return jsonResponse({ error: message }, 500);
  }
});
