import { supabase } from "@/integrations/supabase/client";

const cache: Record<string, { value: string; ts: number }> = {};
const CACHE_TTL = 60_000;

async function getCurrentUserId(): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id ?? null;
}

export async function getApiKey(keyName: string, envVar?: string): Promise<string | null> {
  if (envVar && import.meta.env[envVar]) return import.meta.env[envVar] as string;

  const cached = cache[keyName];
  if (cached && Date.now() - cached.ts < CACHE_TTL) return cached.value;

  try {
    const userId = await getCurrentUserId();
    if (!userId) return null;
    const { data, error } = await supabase
      .from("user_api_keys")
      .select("api_key_value")
      .eq("user_key", userId)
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

export function invalidateApiKeyCache(keyName?: string) {
  if (keyName) {
    delete cache[keyName];
  } else {
    Object.keys(cache).forEach((k) => delete cache[k]);
  }
}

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
        if (keyValue.trim().length > 5) {
          return { valid: true, message: "Chave salva (validação automática não disponível)" };
        }
        return { valid: false, message: "Chave muito curta" };
    }
  } catch {
    return { valid: false, message: "Erro de rede ao validar chave" };
  }
}
