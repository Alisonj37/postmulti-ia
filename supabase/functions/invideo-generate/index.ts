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
    const { topic, style, format, duration, language, invideoApiKey } = await req.json();

    if (!topic || !invideoApiKey) {
      return new Response(
        JSON.stringify({ error: "Missing required fields: topic, invideoApiKey" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const stylePromptMap: Record<string, string> = {
      educational: "educational, informative, clear explanations with data and facts",
      entertainment: "entertaining, fun, engaging with humor and dynamic pacing",
      sales: "persuasive, commercial, highlight benefits and call to action",
      motivational: "inspirational, energetic, uplifting with powerful quotes",
      kids: "child-friendly, colorful, playful with simple language",
      cartoon: "animated cartoon style, vibrant colors, fun characters",
    };

    const langMap: Record<string, string> = {
      "pt-BR": "Brazilian Portuguese",
      "en-US": "English",
      "ht": "Haitian Creole",
      "es-ES": "Spanish",
      "fr-FR": "French",
    };

    const prompt = `Create a ${stylePromptMap[style] || "educational"} video about: ${topic}. Language: ${langMap[language] || "Brazilian Portuguese"}. Duration: approximately ${duration} seconds.`;

    // Step 1: Create video job via InVideo API
    const createRes = await fetch("https://api.invideo.io/v1/videos", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${invideoApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt,
        aspect_ratio: format,
        duration: parseInt(String(duration)),
        language: language,
      }),
    });

    if (!createRes.ok) {
      const errBody = await createRes.text();
      console.error("InVideo create error:", createRes.status, errBody);
      return new Response(
        JSON.stringify({ error: `InVideo API error [${createRes.status}]: ${errBody}` }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const createData = await createRes.json();
    const jobId = createData.id;

    if (!jobId) {
      return new Response(
        JSON.stringify({ error: "No job ID returned from InVideo" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Step 2: Poll until done (max 5 minutes)
    let videoUrl: string | null = null;
    const maxAttempts = 150; // 5 min at 2s intervals

    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((r) => setTimeout(r, 2000));

      const statusRes = await fetch(`https://api.invideo.io/v1/videos/${jobId}`, {
        headers: { Authorization: `Bearer ${invideoApiKey}` },
      });

      if (!statusRes.ok) continue;

      const statusData = await statusRes.json();

      if (statusData.status === "completed" && statusData.download_url) {
        videoUrl = statusData.download_url;
        break;
      }

      if (statusData.status === "done" && statusData.result_url) {
        videoUrl = statusData.result_url;
        break;
      }

      if (statusData.status === "failed" || statusData.status === "error") {
        return new Response(
          JSON.stringify({ error: `InVideo processing failed: ${statusData.error || "unknown"}` }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    if (!videoUrl) {
      return new Response(
        JSON.stringify({ error: "Timeout: vídeo ainda está sendo processado. Tente novamente em alguns minutos." }),
        { status: 504, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ videoUrl }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("invideo-generate error:", err);
    return new Response(
      JSON.stringify({ error: err.message || "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
