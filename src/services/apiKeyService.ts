import { supabase } from "@/integrations/supabase/client";

const USER_KEY = "default";

// In-memory cache to avoid repeated DB calls within the same session
const cache: Record<string, { value: string; ts: number }> = {};
const CACHE_TTL = 60_000; // 1 minute

/**
 * Fetch an API key from the user_api_keys table in Supabase.
 * Falls back to env var if available.
 */
export async function getApiKey(keyName: string, envVar?: string): Promise<string | null> {
  // 1. Check env var first
  if (envVar && import.meta.env[envVar]) {
    return import.meta.env[envVar] as string;
  }

  // 2. Check cache
  const cached = cache[keyName];
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    return cached.value;
  }

  // 3. Fetch from Supabase
  try {
    const { data, error } = await supabase
      .from("user_api_keys")
      .select("api_key_value")
      .eq("user_key", USER_KEY)
      .eq("api_key_name", keyName)
      .maybeSingle();

    if (error) {
      console.error(`Error fetching API key "${keyName}":`, error);
      return null;
    }

    if (data?.api_key_value) {
      cache[keyName] = { value: data.api_key_value, ts: Date.now() };
      return data.api_key_value;
    }
  } catch (err) {
    console.error(`Error fetching API key "${keyName}":`, err);
  }

  return null;
}

/** Invalidate cache for a specific key (call after saving) */
export function invalidateApiKeyCache(keyName?: string) {
  if (keyName) {
    delete cache[keyName];
  } else {
    Object.keys(cache).forEach((k) => delete cache[k]);
  }
}

/** Validate an API key by making a lightweight test call */
export async function validateApiKey(
  keyName: string,
  keyValue: string
): Promise<{ valid: boolean; message: string }> {
  try {
    switch (keyName) {
      case "openai": {
        const res = await fetch("https://api.openai.com/v1/models", {
          headers: { Authorization: `Bearer ${keyValue}` },
        });
        if (res.ok) return { valid: true, message: "Chave OpenAI válida" };
        if (res.status === 401) return { valid: false, message: "Chave OpenAI inválida" };
        return { valid: false, message: `Erro OpenAI: ${res.status}` };
      }
      case "groq": {
        const res = await fetch("https://api.groq.com/openai/v1/models", {
          headers: { Authorization: `Bearer ${keyValue}` },
        });
        if (res.ok) return { valid: true, message: "Chave Groq válida" };
        if (res.status === 401) return { valid: false, message: "Chave Groq inválida" };
        return { valid: false, message: `Erro Groq: ${res.status}` };
      }
      case "gemini": {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${keyValue}`
        );
        if (res.ok) return { valid: true, message: "Chave Gemini válida" };
        if (res.status === 400 || res.status === 403)
          return { valid: false, message: "Chave Gemini inválida" };
        return { valid: false, message: `Erro Gemini: ${res.status}` };
      }
      default:
        // For keys we can't validate, assume valid if non-empty
        if (keyValue.trim().length > 5) {
          return { valid: true, message: "Chave salva (validação automática não disponível)" };
        }
        return { valid: false, message: "Chave muito curta" };
    }
  } catch (err) {
    return { valid: false, message: "Erro de rede ao validar chave" };
  }
}
