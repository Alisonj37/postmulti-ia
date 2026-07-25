// Short-lived memory of what THIS app published to Instagram.
//
// Why it exists: the Instagram watcher polls the account's feed and reposts
// anything new. Without this, a post published *through* the app would be
// seen by the watcher minutes later and reposted a second time — the app
// would be reacting to its own output.
//
// Deliberately its own module rather than living inside automations.ts or
// instagramWatcher.ts: the watcher imports triggerAutomations, so putting the
// memory in either of those would create an import cycle. Both import this
// instead, which depends only on kvStore.

import { readList, writeList, type KVNamespace } from "./kvStore";

export const OWN_POSTS_KEY = "own_instagram_posts";

/** Long enough to cover Instagram's publish delay, short enough that a genuine repost of old content later still works. */
const REMEMBER_MS = 6 * 3600_000;
const MAX_ENTRIES = 50;

interface OwnPost {
  signature: string;
  at: string;
}

/**
 * Captions are normalised before comparison because the caption that comes
 * back from Instagram is rarely byte-identical to what was sent (trailing
 * whitespace, unicode variants of the same emoji, collapsed blank lines).
 */
export function captionSignature(caption: string): string {
  return caption
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function prune(list: OwnPost[]): OwnPost[] {
  const cutoff = Date.now() - REMEMBER_MS;
  return list.filter((p) => new Date(p.at).getTime() >= cutoff).slice(0, MAX_ENTRIES);
}

/** Best-effort: failing to remember must never break the publish that just succeeded. */
export async function rememberOwnPost(kv: KVNamespace | undefined, caption: string): Promise<void> {
  if (!kv) return;
  const signature = captionSignature(caption);
  if (!signature) return;
  try {
    const list = await readList<OwnPost>(kv, OWN_POSTS_KEY);
    await writeList(kv, OWN_POSTS_KEY, prune([{ signature, at: new Date().toISOString() }, ...list]));
  } catch {
    /* the guard is a nice-to-have, never block the publish */
  }
}

export async function wasPublishedByUs(kv: KVNamespace | undefined, caption: string): Promise<boolean> {
  if (!kv) return false;
  const signature = captionSignature(caption);
  if (!signature) return false;
  const list = prune(await readList<OwnPost>(kv, OWN_POSTS_KEY));
  return list.some((p) => p.signature === signature);
}
