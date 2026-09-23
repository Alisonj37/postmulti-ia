// Small shared helpers for the "one JSON array per KV key" pattern used by
// every direct-integration account store (meta/youtube/linkedin-accounts.ts)
// and publish endpoint. Factored out because all three integrations were
// repeating identical read/write/mask/resolve logic.

export interface KVNamespace {
  get(key: string): Promise<string | null>;
  /**
   * O terceiro parâmetro existe porque o KV da Cloudflare sabe expirar chave
   * sozinho, e há registros que NÃO devem viver para sempre — trava de
   * idempotência, estado de job. Sem isso, cada um teria de inventar a própria
   * limpeza, ou o acervo cresceria sem fim.
   *
   * Opcional para não quebrar nenhum chamador nem dublê de teste existente.
   */
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  /** Opcional pelo mesmo motivo: nem todo dublê de teste implementa. */
  delete?(key: string): Promise<void>;
}

export async function readList<T>(kv: KVNamespace | undefined, key: string): Promise<T[]> {
  if (!kv) return [];
  const blob = await kv.get(key);
  if (!blob) return [];
  try {
    return JSON.parse(blob) as T[];
  } catch {
    return [];
  }
}

/** Mesma leitura tolerante, para as chaves que guardam um objeto em vez de uma lista (o mapa de chaves de API). */
export async function readRecord<T>(kv: KVNamespace | undefined, key: string): Promise<T | null> {
  if (!kv) return null;
  const blob = await kv.get(key);
  if (!blob) return null;
  try {
    return JSON.parse(blob) as T;
  } catch {
    return null;
  }
}

export async function writeList<T>(kv: KVNamespace, key: string, list: T[]): Promise<void> {
  await kv.put(key, JSON.stringify(list));
}

export async function removeById<T extends { id: string }>(kv: KVNamespace | undefined, key: string, id: string): Promise<void> {
  if (!kv) return;
  const list = await readList<T>(kv, key);
  await writeList(kv, key, list.filter((item) => item.id !== id));
}

export function maskSecret(value: string): string {
  if (!value || value.length <= 6) return "••••";
  return "••••••••" + value.slice(-4);
}

/** On edit, an omitted secret field means "keep the existing stored value" — the client never gets the real value back from GET, only a masked one. */
export function resolveSecret(provided: string | undefined, existing: string | undefined): string | undefined {
  return provided || existing;
}
