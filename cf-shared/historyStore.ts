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
