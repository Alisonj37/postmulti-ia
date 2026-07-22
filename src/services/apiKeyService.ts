// API keys for the AI providers are managed in Settings and stored locally in
// the browser (the app is owner-login-gated). Client-side AI calls read them
// here; edge-function calls pass them in the request body. No Supabase.

const STORE_KEY = "pmia_api_keys";

function readStore(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
  } catch {
    return {};
  }
}
function writeStore(map: Record<string, string>) {
  localStorage.setItem(STORE_KEY, JSON.stringify(map));
}

export function getAllApiKeys(): Record<string, string> {
  return readStore();
}
export function setApiKeyLocal(keyName: string, value: string) {
  const map = readStore();
  map[keyName] = value;
  writeStore(map);
}
export function removeApiKeyLocal(keyName: string) {
  const map = readStore();
  delete map[keyName];
  writeStore(map);
}

/** Resolve a key: build-time env var wins, otherwise the value saved in Settings. */
export async function getApiKey(keyName: string, envVar?: string): Promise<string | null> {
  if (envVar && import.meta.env[envVar]) return import.meta.env[envVar] as string;
  const map = readStore();
  return map[keyName] ?? null;
}

/** Kept for compatibility with existing callers (no cache is used anymore). */
export function invalidateApiKeyCache(_keyName?: string) {
  void _keyName;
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
