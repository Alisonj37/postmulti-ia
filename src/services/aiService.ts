const getKey = (envVar: string, storageKey: string): string | undefined =>
  import.meta.env[envVar] || localStorage.getItem(storageKey) || undefined;

const PROVIDERS = {
  groq: {
    baseUrl: "https://api.groq.com/openai/v1/chat/completions",
    getKey: () => getKey("VITE_GROQ_API_KEY", "multipost_groq_key"),
  },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    getKey: () => getKey("VITE_GEMINI_API_KEY", "multipost_gemini_key"),
  },
  openai: {
    baseUrl: "https://api.openai.com/v1/chat/completions",
    getKey: () => getKey("VITE_OPENAI_API_KEY", "multipost_openai_key"),
  },
} as const;

type Provider = keyof typeof PROVIDERS;

interface ModelDef {
  id: string;
  provider: Provider;
  label: string;
  free: boolean;
}

export const AI_MODELS: ModelDef[] = [
  // Groq (free)
  { id: "meta-llama/llama-4-scout-17b-16e-instruct", provider: "groq", label: "Llama 4 Scout (Groq)", free: true },
  { id: "meta-llama/llama-4-maverick-17b-128e-instruct", provider: "groq", label: "Llama 4 Maverick (Groq)", free: true },
  { id: "llama-3.3-70b-versatile", provider: "groq", label: "Llama 3.3 70B (Groq)", free: true },
  // Gemini (free)
  { id: "gemini-2.5-flash", provider: "gemini", label: "Gemini 2.5 Flash", free: true },
  { id: "gemini-2.5-pro", provider: "gemini", label: "Gemini 2.5 Pro", free: false },
  // OpenAI (paid)
  { id: "gpt-4.1", provider: "openai", label: "GPT-4.1", free: false },
  { id: "gpt-4.1-mini", provider: "openai", label: "GPT-4.1 Mini", free: false },
  { id: "gpt-4.1-nano", provider: "openai", label: "GPT-4.1 Nano", free: false },
  { id: "o3", provider: "openai", label: "o3", free: false },
  { id: "o4-mini", provider: "openai", label: "o4-mini", free: false },
];

const FALLBACK_ORDER = [
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "meta-llama/llama-4-maverick-17b-128e-instruct",
  "gemini-2.5-flash",
];

const PLATFORM_HINTS: Record<string, string> = {
  instagram: "Use emojis, hashtags, short punchy sentences. Max ~2200 chars.",
  facebook: "Conversational tone, can be longer. Use emojis moderately.",
  tiktok: "Gen-Z language, trending references, very short and catchy.",
  linkedin: "Professional tone, insightful, use bullet points.",
  youtube: "Engaging description with keywords, CTAs, and timestamps.",
  x: "Concise, max 280 chars. Punchy and shareable.",
  pinterest: "Descriptive, keyword-rich, inspirational tone.",
};

async function callModel(modelId: string, provider: Provider, prompt: string): Promise<string> {
  const { baseUrl, getKey } = PROVIDERS[provider];
  const apiKey = getKey();

  if (!apiKey) {
    throw new Error(`API key not configured for ${provider}`);
  }

  const res = await fetch(baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: modelId,
      messages: [{ role: "user", content: prompt }],
      max_tokens: 1024,
      temperature: 0.8,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`[${provider}/${modelId}] ${res.status}: ${text}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

export async function generateContent(
  prompt: string,
  platform: string,
  modelId: string
): Promise<{ content: string; model_used: string }> {
  const model = AI_MODELS.find((m) => m.id === modelId) ?? AI_MODELS[0];
  const platformHint = PLATFORM_HINTS[platform.toLowerCase()] ?? "";
  const fullPrompt = platformHint
    ? `You are a social media content creator. Platform: ${platform}. ${platformHint}\n\nUser request: ${prompt}`
    : prompt;

  // Try requested model first
  try {
    const content = await callModel(model.id, model.provider, fullPrompt);
    return { content, model_used: model.label };
  } catch (err) {
    console.warn("Primary model failed, trying fallback:", err);
  }

  // Fallback through free models
  for (const fallbackId of FALLBACK_ORDER) {
    if (fallbackId === model.id) continue;
    const fb = AI_MODELS.find((m) => m.id === fallbackId);
    if (!fb) continue;
    try {
      const content = await callModel(fb.id, fb.provider, fullPrompt);
      return { content, model_used: `${fb.label} (fallback)` };
    } catch (err) {
      console.warn(`Fallback ${fb.id} failed:`, err);
    }
  }

  throw new Error("All AI models failed. Please check your API keys.");
}
