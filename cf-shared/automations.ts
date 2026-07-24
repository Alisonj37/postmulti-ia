// Server-side automations: config lives in Cloudflare KV (shared — not tied
// to one browser), and the trigger itself runs here too, so it fires no
// matter which path published the post: the app's own Compose/VideoActions
// UI (via functions/api/late-proxy.ts) or the MCP server's create_post tool
// (via functions/_middleware.ts). Unlike a client-only implementation, this
// does NOT require a browser tab to be open.
//
// Two action kinds:
// - "webhook": POSTs the event to an n8n (or Zapier/Make/anything
//   webhook-capable) URL — the downstream logic lives in that external flow.
// - "repost": fully native — publishes the same content to a second set of
//   connected accounts directly via the Zernio API, no external tool needed.

import { readList, writeList, type KVNamespace } from "./kvStore";
import { listAccounts, createPostRaw } from "./zernio";

export type AutomationTrigger = "post_published" | "post_scheduled";
export type AutomationAction = "webhook" | "repost";

export interface Automation {
  id: string;
  name: string;
  trigger: AutomationTrigger;
  action: AutomationAction;
  /** Only for action === "webhook" */
  webhookUrl?: string;
  /** Only for action === "repost" — target account ids to also publish to */
  repostAccountIds?: string[];
  is_active: boolean;
  runs: number;
  last_run: string | null;
}

export interface AutomationEventPayload {
  event: AutomationTrigger;
  content: string;
  platforms: string[];
  sourceAccountIds: string[];
  mediaUrls: string[];
  scheduledFor?: string;
  triggeredAt: string;
}

export const AUTOMATIONS_KV_KEY = "automations";
const KV_KEY = AUTOMATIONS_KV_KEY;

export async function loadAutomations(kv: KVNamespace | undefined): Promise<Automation[]> {
  return readList<Automation>(kv, KV_KEY);
}

export async function saveAutomations(kv: KVNamespace, list: Automation[]): Promise<void> {
  await writeList(kv, KV_KEY, list);
}

async function recordRun(kv: KVNamespace, id: string): Promise<void> {
  const list = await loadAutomations(kv);
  const updated = list.map((a) =>
    a.id === id ? { ...a, runs: a.runs + 1, last_run: new Date().toISOString() } : a
  );
  await saveAutomations(kv, updated);
}

async function runWebhook(kv: KVNamespace, automation: Automation, payload: AutomationEventPayload): Promise<void> {
  if (!automation.webhookUrl) return;
  try {
    const res = await fetch(automation.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) await recordRun(kv, automation.id);
    else console.warn(`[Automations] Webhook "${automation.name}" respondeu ${res.status}`);
  } catch (err) {
    console.warn(`[Automations] Webhook "${automation.name}" falhou:`, err);
  }
}

async function runRepost(
  kv: KVNamespace,
  zernioApiKey: string,
  automation: Automation,
  payload: AutomationEventPayload
): Promise<void> {
  const targets = (automation.repostAccountIds || []).filter((id) => !payload.sourceAccountIds.includes(id));
  if (targets.length === 0) return;

  try {
    const accounts = await listAccounts(zernioApiKey);
    const entries = targets
      .map((id) => {
        const acc = accounts.find((a) => (a._id || a.id) === id);
        return acc ? { platform: acc.platform || "", accountId: id } : null;
      })
      .filter((e): e is { platform: string; accountId: string } => !!e);
    if (entries.length === 0) return;

    const body: Record<string, unknown> = {
      content: payload.content,
      platforms: entries,
      publishNow: true,
    };
    if (payload.mediaUrls.length > 0) {
      body.mediaItems = payload.mediaUrls.map((url) => ({
        url,
        type: /\.(mp4|mov|webm|avi|m4v)(\?|$)/i.test(url) ? "video" : "image",
      }));
    }

    // Calls Zernio directly — never re-enters our own publish endpoints, so
    // this can't chain into another automation trigger (no loop risk).
    await createPostRaw(zernioApiKey, body);
    await recordRun(kv, automation.id);
  } catch (err) {
    console.warn(`[Automations] Repost "${automation.name}" falhou:`, err);
  }
}

/**
 * Run every active automation whose trigger matches the given event. Each
 * automation runs independently — one failing automation never blocks the
 * others, and never blocks the caller's own publish flow (call this without
 * awaiting, or with a .catch, from the publish endpoint).
 */
export async function triggerAutomations(
  kv: KVNamespace | undefined,
  zernioApiKey: string,
  event: AutomationTrigger,
  data: Omit<AutomationEventPayload, "event" | "triggeredAt">
): Promise<void> {
  if (!kv) return;
  const matching = (await loadAutomations(kv)).filter((a) => a.is_active && a.trigger === event);
  if (matching.length === 0) return;

  const payload: AutomationEventPayload = { event, triggeredAt: new Date().toISOString(), ...data };

  await Promise.all(
    matching.map((automation) =>
      automation.action === "repost"
        ? runRepost(kv, zernioApiKey, automation, payload)
        : runWebhook(kv, automation, payload)
    )
  );
}
