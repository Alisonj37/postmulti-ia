import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { imageUrl, text, language, duration, didApiKey } = await req.json();

    if (!imageUrl || !text || !didApiKey) {
      return new Response(
        JSON.stringify({ error: "Missing required fields: imageUrl, text, didApiKey" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const langVoiceMap: Record<string, { voice_id: string; language: string }> = {
      "pt-BR": { voice_id: "pt-BR-AntonioNeural", language: "pt-BR" },
      "en-US": { voice_id: "en-US-ChristopherNeural", language: "en-US" },
      "ht":    { voice_id: "fr-FR-HenriNeural", language: "fr-FR" }, // Closest available
      "es-ES": { voice_id: "es-ES-AlvaroNeural", language: "es-ES" },
    };

    const voiceConfig = langVoiceMap[language] || langVoiceMap["pt-BR"];

    // Ensure the key is properly base64-encoded for Basic auth
    // If it contains a colon, it's raw credentials (email:key) — encode it
    // If it's already pure base64 (no colon), use as-is
    const authToken = didApiKey.includes(":")
      ? btoa(didApiKey)
      : didApiKey;

    console.log("D-ID auth token length:", authToken.length, "| has colon:", didApiKey.includes(":"));

    // Step 1: Create a talk
    const createRes = await fetch("https://api.d-id.com/talks", {
      method: "POST",
      headers: {
        Authorization: `Basic ${authToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        source_url: imageUrl,
        script: {
          type: "text",
          input: text,
          provider: {
            type: "microsoft",
            voice_id: voiceConfig.voice_id,
          },
        },
        config: {
          stitch: true,
          result_format: "mp4",
        },
      }),
    });

    if (!createRes.ok) {
      const errBody = await createRes.text();
      console.error("D-ID create talk error:", createRes.status, errBody);
      return new Response(
        JSON.stringify({ error: `D-ID API error [${createRes.status}]: ${errBody}` }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const createData = await createRes.json();
    const talkId = createData.id;

    // Step 2: Poll until done (max 120s)
    let videoUrl: string | null = null;
    const maxAttempts = 60;

    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((r) => setTimeout(r, 2000));

      const statusRes = await fetch(`https://api.d-id.com/talks/${talkId}`, {
        headers: { Authorization: `Basic ${authToken}` },
      });

      if (!statusRes.ok) continue;

      const statusData = await statusRes.json();

      if (statusData.status === "done" && statusData.result_url) {
        videoUrl = statusData.result_url;
        break;
      }

      if (statusData.status === "error") {
        return new Response(
          JSON.stringify({ error: "D-ID processing failed" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    if (!videoUrl) {
      return new Response(
        JSON.stringify({ error: "Timeout waiting for D-ID video" }),
        { status: 504, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ videoUrl }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("animate-talking-object error:", err);
    return new Response(
      JSON.stringify({ error: err.message || "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
