import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ASPECT_TO_SIZE: Record<string, string> = {
  "1:1": "1024x1024",
  "9:16": "1024x1792",
  "16:9": "1792x1024",
  "1.91:1": "1792x1024",
};

// STEP 1: Generate a detailed image prompt using the selected text model
async function generateImagePrompt(
  postText: string,
  provider: string,
  modelId: string,
  carouselContext?: string
): Promise<string> {
  const baseInstruction =
    "You are a visual prompt engineer. Given a social media post text, create a single detailed English prompt for an AI image generator. The prompt should describe a visually striking, professional image that represents the post content. Output ONLY the image prompt, nothing else.";
  const systemPrompt = carouselContext
    ? `${baseInstruction}\n\nIMPORTANT: This image is part of a carousel set. ${carouselContext}. Keep the same visual style, color palette, and design language across all images.`
    : baseInstruction;
  const userPrompt = `Create a detailed image generation prompt for this social media post:\n\n${postText}`;

  if (provider === "openai") {
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY not configured.");
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }],
        max_tokens: 300, temperature: 0.7,
      }),
    });
    if (!res.ok) throw new Error(`OpenAI prompt generation failed: ${res.status}`);
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || postText;
  }

  if (provider === "groq") {
    const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");
    if (!GROQ_API_KEY) throw new Error("GROQ_API_KEY not configured.");
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${GROQ_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }],
        max_tokens: 300, temperature: 0.7,
      }),
    });
    if (!res.ok) throw new Error(`Groq prompt generation failed: ${res.status}`);
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || postText;
  }

  // Gemini
  const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY not configured.");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${GEMINI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: modelId,
      messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }],
      max_tokens: 300, temperature: 0.7,
    }),
  });
  if (!res.ok) throw new Error(`Gemini prompt generation failed: ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || postText;
}

// STEP 2: Generate the image
async function generateImage(prompt: string, provider: string, aspectRatio?: string): Promise<string> {
  const size = ASPECT_TO_SIZE[aspectRatio || "1:1"] || "1024x1024";

  if (provider === "openai") {
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY not configured.");
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "dall-e-3", prompt, n: 1, size }),
    });
    if (!res.ok) throw new Error(`DALL-E image generation failed: ${res.status}`);
    const data = await res.json();
    const url = data.data?.[0]?.url;
    if (!url) throw new Error("No image returned from DALL-E");
    return url;
  }

  // Gemini or Groq → Imagen 3.0
  const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY not configured.");
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-001:predict?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio: aspectRatio || "1:1",
        },
      }),
    }
  );
  if (!res.ok) throw new Error(`Imagen image generation failed: ${res.status}`);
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
    const { prompt, provider, modelId, quantity, aspectRatio, carouselIndex, carouselTotal } = await req.json();

    if (!prompt || typeof prompt !== "string" || prompt.trim().length === 0) {
      return new Response(
        JSON.stringify({ error: "Escreva o conteúdo do post primeiro" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const resolvedProvider = provider || "gemini";
    const count = Math.min(Math.max(quantity || 1, 1), 10);

    // Build carousel context if generating multiple
    let carouselContext: string | undefined;
    if (count > 1 || (carouselIndex !== undefined && carouselTotal)) {
      const idx = carouselIndex !== undefined ? carouselIndex + 1 : undefined;
      const total = carouselTotal || count;
      carouselContext = idx
        ? `This is slide ${idx} of ${total}. Each slide should have a unique visual focus but maintain consistency.`
        : `This carousel has ${total} slides. Create a unique visual focus for each slide while maintaining consistency.`;
    }

    const imageUrls: string[] = [];
    for (let i = 0; i < count; i++) {
      const ctx = count > 1
        ? `This is slide ${i + 1} of ${count}. Each slide should have a unique visual focus but maintain consistency.`
        : carouselContext;

      console.log(`Generating image ${i + 1}/${count} with ${resolvedProvider}`);
      const imagePrompt = await generateImagePrompt(prompt.trim(), resolvedProvider, modelId || "gemini-2.5-flash", ctx);
      console.log(`Image prompt ${i + 1}:`, imagePrompt.slice(0, 150));
      const imageUrl = await generateImage(imagePrompt, resolvedProvider, aspectRatio);
      imageUrls.push(imageUrl);
    }

    return new Response(
      JSON.stringify(count === 1 ? { imageUrl: imageUrls[0] } : { imageUrls }),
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
