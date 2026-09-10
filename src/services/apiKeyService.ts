// API keys for the AI providers are managed in Settings. They are stored
// server-side (Cloudflare KV, via /api/keys) so they sync across devices, and
// O navegador guarda somente presença e configurações não secretas. Chaves de
// provedores nunca voltam do servidor e nunca entram em localStorage.
import { apiFetch } from "@/lib/apiClient";

const STORE_KEY = "pmia_api_keys";
const PRESENT = "__configured_on_server__";
let memoryStore: Record<string, string> = {};

function readStore(): Record<string, string> {
  return { ...memoryStore };
}
function writeStore(map: Record<string, string>) {
  memoryStore = { ...map };
}

// Remove versões antigas que persistiam segredos no dispositivo.
try { localStorage.removeItem(STORE_KEY); } catch { /* SSR/privacidade */ }

export function getAllApiKeys(): Record<string, string> {
  return readStore();
}

/** Pull only presence flags/public configuration from the server after login. */
export async function syncApiKeysFromServer(): Promise<boolean> {
  try {
    const res = await apiFetch("/api/keys");
    if (!res.ok) return false;
    const data = await res.json();
    if (data.kvConfigured && data.configured && typeof data.configured === "object") {
      const next: Record<string, string> = { ...(data.values || {}) };
      for (const [name, configured] of Object.entries(data.configured as Record<string, boolean>)) {
        if (configured && !(name in next)) next[name] = PRESENT;
      }
      writeStore(next);
      return true;
    }
  } catch {
    /* offline / not on Cloudflare — keep the local cache */
  }
  return false;
}

/**
 * Salva uma chave primeiro no servidor e só então marca sua presença na tela.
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
  try {
    const res = await apiFetch("/api/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: keyName, value }),
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => ({}));
    const map = readStore();
    map[keyName] = data?.values?.[keyName] ?? PRESENT;
    writeStore(map);
    return true;
  } catch {
    return false;
  }
}

export async function removeApiKeyLocal(keyName: string): Promise<boolean> {
  try {
    const res = await apiFetch("/api/keys", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: keyName }),
    });
    if (!res.ok) return false;
    const map = readStore();
    delete map[keyName];
    writeStore(map);
    return true;
  } catch {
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
  if (!(keyName in memoryStore)) await syncApiKeysFromServer();
  const map = readStore();
  return map[keyName] ?? null;
}

export async function hasApiKey(keyName: string): Promise<boolean> {
  if (!(keyName in memoryStore)) await syncApiKeysFromServer();
  return Boolean(memoryStore[keyName]);
}

/** Limpa somente metadados em memória; nunca houve segredo neste cache. */
export function invalidateApiKeyCache(keyName?: string) {
  if (!keyName) {
    memoryStore = {};
    return;
  }
  const map = readStore();
  delete map[keyName];
  writeStore(map);
}

export async function validateApiKey(
  keyName: string,
  keyValue: string
): Promise<{ valid: boolean; message: string }> {
  try {
    void keyName;
    if (keyValue.trim().length > 5) return { valid: true, message: "Chave recebida com formato válido" };
    return { valid: false, message: "Chave muito curta" };
  } catch {
    return { valid: false, message: "Erro de rede ao validar chave" };
  }
}
