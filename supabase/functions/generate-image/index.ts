import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// STEP 1: Generate a detailed image prompt using the selected text model
async function generateImagePrompt(
  postText: string,
  provider: string,
  modelId: string
): Promise<string> {
  const systemPrompt =
    "You are a visual prompt engineer. Given a social media post text, create a single detailed English prompt for an AI image generator. The prompt should describe a visually striking, professional image that represents the post content. Output ONLY the image prompt, nothing else.";
  const userPrompt = `Create a detailed image generation prompt for this social media post:\n\n${postText}`;

  if (provider === "openai") {
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY not configured. Add it in Settings.");

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: 300,
        temperature: 0.7,
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      console.error("OpenAI prompt gen error:", res.status, t);
      throw new Error(`OpenAI prompt generation failed: ${res.status}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || postText;
  }

  // Gemini or Groq — use the same model the user selected for text
  if (provider === "groq") {
    const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");
    if (!GROQ_API_KEY) throw new Error("GROQ_API_KEY not configured. Add it in Settings.");

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: modelId,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: 300,
        temperature: 0.7,
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      console.error("Groq prompt gen error:", res.status, t);
      throw new Error(`Groq prompt generation failed: ${res.status}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || postText;
  }

  // Gemini
  const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY not configured. Add it in Settings.");

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${GEMINI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: modelId,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_tokens: 300,
        temperature: 0.7,
      }),
    }
  );
  if (!res.ok) {
    const t = await res.text();
    console.error("Gemini prompt gen error:", res.status, t);
    throw new Error(`Gemini prompt generation failed: ${res.status}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || postText;
}

// STEP 2: Generate the image
async function generateImage(
  prompt: string,
  provider: string
): Promise<string> {
  if (provider === "openai") {
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY not configured. Add it in Settings.");

    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "dall-e-3",
        prompt,
        n: 1,
        size: "1024x1024",
      }),
    });
    if (!res.ok) {
      const t = await res.text();
      console.error("DALL-E error:", res.status, t);
      throw new Error(`DALL-E image generation failed: ${res.status}`);
    }
    const data = await res.json();
    const url = data.data?.[0]?.url;
    if (!url) throw new Error("No image returned from DALL-E");
    return url;
  }

  // Gemini or Groq → use Imagen 3.0 via Gemini API
  const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY not configured. Add it in Settings.");

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-001:predict?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: { sampleCount: 1 },
      }),
    }
  );
  if (!res.ok) {
    const t = await res.text();
    console.error("Imagen error:", res.status, t);
    throw new Error(`Imagen image generation failed: ${res.status}`);
  }
  const data = await res.json();
  const b64 = data.predictions?.[0]?.bytesBase64Encoded;
  if (!b64) throw new Error("No image returned from Imagen");
  return `data:image/png;base64,${b64}`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { prompt, provider, modelId } = await req.json();

    if (!prompt || typeof prompt !== "string" || prompt.trim().length === 0) {
      return new Response(
        JSON.stringify({ error: "Escreva o conteúdo do post primeiro" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const resolvedProvider = provider || "gemini";

    console.log(`Step 1: Generating image prompt with ${resolvedProvider}/${modelId}`);
    const imagePrompt = await generateImagePrompt(prompt.trim(), resolvedProvider, modelId || "gemini-2.5-flash");

    console.log(`Step 2: Generating image with ${resolvedProvider === "openai" ? "DALL-E 3" : "Imagen 3.0"}`);
    console.log("Image prompt:", imagePrompt.slice(0, 200));
    const imageUrl = await generateImage(imagePrompt, resolvedProvider);

    return new Response(
      JSON.stringify({ imageUrl }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("generate-image error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
