// Watches connected Instagram accounts for posts published OUTSIDE the app
// (straight from the Instagram app) and fires the "instagram_post_detected"
// automation trigger for them — the "publique 1 vez, reposte em tudo" flow.
//
// Polling rather than webhooks: Meta has no webhook that fires when the
// account owner publishes their own media (the comments webhook this app
// already uses covers comments only), so the feed has to be checked on a
// schedule. Runs from the same GitHub Actions cron as the DM queue.
//
// Three things keep it from misfiring, in order of importance:
//
//  1. First run seeds a baseline. Without it, connecting an account would
//     immediately repost the entire existing feed.
//  2. Posts this app published are skipped (ownPostsMemory) — otherwise the
//     app would react to its own output and post everything twice.
//  3. Seen ids are remembered, so a post is only ever acted on once.

import { readList, writeList, type KVNamespace } from "./kvStore";
import { triggerAutomations } from "./automations";
import { wasPublishedByUs } from "./ownPostsMemory";
import { logStatusEvent } from "./statusStore";

const GRAPH = "https://graph.facebook.com/v21.0";
export const SEEN_MEDIA_KEY = "instagram_seen_media";
// Must match KV_KEY in functions/api/meta-accounts.ts.
const META_ACCOUNTS_KV_KEY = "meta_accounts";

/** Enough to catch a burst of posts between ticks without paging. */
const FETCH_LIMIT = 10;
/** Ids are only needed for dedupe, so the window just has to outlive the polling cadence. */
const MAX_SEEN_PER_ACCOUNT = 60;

interface MetaAccountLite {
  id: string;
  label?: string;
  igUserId?: string;
  pageAccessToken: string;
}

interface SeenRecord {
  igUserId: string;
  ids: string[];
  /** Absent until the account's baseline has been taken. */
  seededAt?: string;
}

export interface InstagramMedia {
  id: string;
  caption?: string;
  media_type?: string;
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string;
  timestamp?: string;
}

export async function fetchRecentMedia(igUserId: string, accessToken: string): Promise<InstagramMedia[]> {
  const fields = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp";
  const url = `${GRAPH}/${igUserId}/media?fields=${fields}&limit=${FETCH_LIMIT}&access_token=${encodeURIComponent(accessToken)}`;
  const res = await fetch(url);
  const data = (await res.json()) as { data?: InstagramMedia[]; error?: { message?: string } };
  if (!res.ok || data.error) {
    throw new Error(data.error?.message || `Graph API respondeu ${res.status}`);
  }
  return data.data || [];
}

/** A carousel's own media_url is absent; its thumbnail stands in for the post. */
export function mediaUrlOf(media: InstagramMedia): string | undefined {
  return media.media_url || media.thumbnail_url;
}

export interface WatchResult {
  accountsChecked: number;
  seeded: number;
  detected: number;
  skippedOwn: number;
}

/**
 * One polling pass over every connected Instagram account. Never throws — a
 * single misbehaving account must not stop the others or fail the cron tick.
 */
export async function watchInstagramAccounts(
  kv: KVNamespace | undefined,
  zernioApiKey: string
): Promise<WatchResult> {
  const result: WatchResult = { accountsChecked: 0, seeded: 0, detected: 0, skippedOwn: 0 };
  if (!kv) return result;

  const accounts = (await readList<MetaAccountLite>(kv, META_ACCOUNTS_KV_KEY)).filter(
    (a) => a.igUserId && a.pageAccessToken
  );
  if (accounts.length === 0) return result;

  const seenRecords = await readList<SeenRecord>(kv, SEEN_MEDIA_KEY);

  for (const account of accounts) {
    const igUserId = account.igUserId!;
    result.accountsChecked += 1;

    let media: InstagramMedia[];
    try {
      media = await fetchRecentMedia(igUserId, account.pageAccessToken);
    } catch (err) {
      await logStatusEvent(
        kv,
        "warning",
        "Repost automático",
        `Não foi possível ler o feed de ${account.label || igUserId}: ${err instanceof Error ? err.message : String(err)}`
      );
      continue;
    }

    let record = seenRecords.find((r) => r.igUserId === igUserId);
    if (!record) {
      record = { igUserId, ids: [] };
      seenRecords.push(record);
    }

    // First sight of this account: remember what's already there and stop.
    // Acting now would republish the whole back catalogue.
    if (!record.seededAt) {
      record.ids = media.map((m) => m.id).slice(0, MAX_SEEN_PER_ACCOUNT);
      record.seededAt = new Date().toISOString();
      result.seeded += 1;
      continue;
    }

    const known = new Set(record.ids);
    // Oldest first, so a burst is reposted in the order it was published.
    const fresh = media.filter((m) => !known.has(m.id)).reverse();

    for (const item of fresh) {
      record.ids.unshift(item.id);

      const caption = item.caption || "";
      if (await wasPublishedByUs(kv, caption)) {
        result.skippedOwn += 1;
        continue;
      }

      const mediaUrl = mediaUrlOf(item);
      try {
        await triggerAutomations(kv, zernioApiKey, "instagram_post_detected", {
          content: caption,
          platforms: ["instagram"],
          // The source is the Instagram account itself, so a repost
          // automation targeting it is filtered out automatically.
          sourceAccountIds: [igUserId],
          mediaUrls: mediaUrl ? [mediaUrl] : [],
        });
        result.detected += 1;
      } catch (err) {
        await logStatusEvent(
          kv,
          "error",
          "Repost automático",
          `Falha ao repostar publicação detectada no Instagram: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    record.ids = record.ids.slice(0, MAX_SEEN_PER_ACCOUNT);
  }

  await writeList(kv, SEEN_MEDIA_KEY, seenRecords);
  return result;
}
