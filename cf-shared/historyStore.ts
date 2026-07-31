// Shared "recent publish attempts" log — used by meta/youtube/linkedin
// publish + history endpoints, which all repeated the same
// read-prepend-cap-write pattern independently.

import { readList, writeList, type KVNamespace } from "./kvStore";

const DEFAULT_LIMIT = 200;

/** Best-effort: a history write failure should never break the publish response. */
export async function recordHistory<T>(kv: KVNamespace | undefined, key: string, entry: T, limit = DEFAULT_LIMIT): Promise<void> {
  if (!kv) return;
  try {
    const list = await readList<T>(kv, key);
    list.unshift(entry);
    await writeList(kv, key, list.slice(0, limit));
  } catch {
    /* history is a nice-to-have, never block the publish */
  }
}

export async function readHistory<T>(kv: KVNamespace | undefined, key: string): Promise<T[]> {
  return readList<T>(kv, key);
}

/** O formato mínimo que todo registro de publicação tem em comum. */
export interface HistoryEntry {
  id?: string;
  /** Um booleano por destino: { facebook: false, instagram: true }. */
  success?: Record<string, boolean>;
  errors?: Record<string, string>;
}

/**
 * Uma tentativa que não publicou em lugar nenhum.
 *
 * Publicação parcial NÃO conta como falha: se saiu no Instagram e falhou no
 * Facebook, o registro é a prova de que aquele post existe numa das redes, e
 * apagá-lo esconderia o que de fato foi publicado.
 */
export function isFailedEntry(entry: HistoryEntry): boolean {
  const outcomes = Object.values(entry.success || {});
  if (outcomes.length === 0) return Object.keys(entry.errors || {}).length > 0;
  return outcomes.every((ok) => !ok);
}

/** Remove por id e/ou todas as tentativas que falharam por completo. */
export async function pruneHistory<T extends HistoryEntry>(
  kv: KVNamespace | undefined,
  key: string,
  opts: { ids?: string[]; onlyFailed?: boolean },
): Promise<{ items: T[]; removed: number }> {
  if (!kv) return { items: [], removed: 0 };
  const list = await readList<T>(kv, key);
  const drop = new Set(opts.ids || []);
  const kept = list.filter((e) => {
    if (e.id && drop.has(e.id)) return false;
    if (opts.onlyFailed && isFailedEntry(e)) return false;
    return true;
  });
  if (kept.length !== list.length) await writeList(kv, key, kept);
  return { items: kept, removed: list.length - kept.length };
}
