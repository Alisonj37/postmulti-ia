// API keys for the AI providers are managed in Settings. They are stored
// server-side (Cloudflare KV, via /api/keys) so they sync across devices, and
// mirrored to localStorage as a fast/offline cache. Client-side AI calls read
// the cache here; edge-function calls pass keys in the request body.
import { apiFetch } from "@/lib/apiClient";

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

/** Pull the keys from the server store into the local cache (call after login). */
export async function syncApiKeysFromServer(): Promise<boolean> {
  try {
    const res = await apiFetch("/api/keys");
    if (!res.ok) return false;
    const data = await res.json();
    if (data.kvConfigured && data.keys && typeof data.keys === "object") {
      writeStore(data.keys);
      return true;
    }
  } catch {
    /* offline / not on Cloudflare — keep the local cache */
  }
  return false;
}

/**
 * Salva uma chave: atualiza o cache local na hora, depois grava no servidor.
 *
 * Devolve se a gravação no servidor deu certo. Isso importa porque chamadas
 * de servidor (create_article, o MCP, qualquer /api/*) leem a chave do KV do
 * Cloudflare, não deste cache do navegador — se só o cache local for
 * atualizado, a tela mostraria a chave "salva" enquanto o resto do app
 * continua sem enxergá-la. Foi exatamente o que aconteceu com a tag de
 * afiliado da Amazon: salva no navegador, nunca chegou ao servidor, e
 * create_article seguiu devolvendo has_affiliate_url:false sem ninguém saber
 * por quê — o toast de sucesso escondia o problema.
 */
export async function setApiKeyLocal(keyName: string, value: string): Promise<boolean> {
  const map = readStore();
  map[keyName] = value;
  writeStore(map);
  try {
    const res = await apiFetch("/api/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: keyName, value }),
    });
    return res.ok;
  } catch {
    /* stays in local cache; will re-sync when the server is reachable */
    return false;
  }
}

export async function removeApiKeyLocal(keyName: string): Promise<boolean> {
  const map = readStore();
  delete map[keyName];
  writeStore(map);
  try {
    const res = await apiFetch("/api/keys", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: keyName }),
    });
    return res.ok;
  } catch {
    /* stays removed locally */
    return false;
  }
}

/**
 * A chave vem do cofre, e SÓ do cofre.
 *
 * Havia aqui um atalho: a variável de build VITE_ tinha prioridade sobre o
 * valor guardado. Uma variável VITE_ definida no build é COLADA no JavaScript
 * entregue ao navegador — a chave virava parte pública do site, sem sessão que
 * a protegesse. `scripts/checar-bundle.mjs` agora recusa o build que leve
 * qualquer uma; este parâmetro sumiu para que não haja como reintroduzir.
 */
export async function getApiKey(keyName: string): Promise<string | null> {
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
      case "openrouter": {
        const res = await fetch("https://openrouter.ai/api/v1/auth/key", {
          headers: { Authorization: `Bearer ${keyValue}` },
        });
        if (res.ok) return { valid: true, message: "Chave OpenRouter válida" };
        if (res.status === 401) return { valid: false, message: "Chave OpenRouter inválida" };
        return { valid: false, message: `Erro OpenRouter: ${res.status}` };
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
