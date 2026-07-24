// Local automations store — configuration lives in the browser (no backend
// database for this), but the triggers are real: when a matching event
// happens (a post is actually published via lateService.createPost), we run
// the configured action for real.
//
// Two action kinds:
// - "webhook": fires a real HTTP POST to an n8n (or Zapier/Make/anything
//   webhook-capable) URL — the actual downstream logic lives in that
//   external workflow.
// - "repost": fully native, no external tool needed — automatically
//   publishes the same content to a second set of connected accounts right
//   here in the app, via the same lateService.createPost used everywhere
//   else.
//
// Caveat (real, not hidden): since there's no server-side job runner in this
// app, both action kinds only run while a browser tab is open and performs
// the publish — this is not a background/serverless trigger.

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

const STORE_KEY = "pmia_automations_v2";

export function loadAutomations(): Automation[] {
  const raw = localStorage.getItem(STORE_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Automation[];
  } catch {
    return [];
  }
}

function persist(list: Automation[]) {
  localStorage.setItem(STORE_KEY, JSON.stringify(list));
}

export function setAutomationActive(id: string, active: boolean): Automation[] {
  const list = loadAutomations().map((a) => (a.id === id ? { ...a, is_active: active } : a));
  persist(list);
  return list;
}

export function addAutomation(input: {
  name: string;
  trigger: AutomationTrigger;
  action: AutomationAction;
  webhookUrl?: string;
  repostAccountIds?: string[];
  is_active: boolean;
}): Automation {
  const list = loadAutomations();
  const item: Automation = {
    id: `auto-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: input.name,
    trigger: input.trigger,
    action: input.action,
    webhookUrl: input.webhookUrl,
    repostAccountIds: input.repostAccountIds,
    is_active: input.is_active,
    runs: 0,
    last_run: null,
  };
  persist([...list, item]);
  return item;
}

export function deleteAutomation(id: string): Automation[] {
  const list = loadAutomations().filter((a) => a.id !== id);
  persist(list);
  return list;
}

function recordRun(id: string) {
  const list = loadAutomations().map((a) =>
    a.id === id ? { ...a, runs: a.runs + 1, last_run: new Date().toISOString() } : a
  );
  persist(list);
}

async function runWebhook(automation: Automation, payload: AutomationEventPayload): Promise<void> {
  if (!automation.webhookUrl) return;
  try {
    const res = await fetch(automation.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) recordRun(automation.id);
    else console.warn(`[Automations] Webhook "${automation.name}" respondeu ${res.status}`);
  } catch (err) {
    console.warn(`[Automations] Webhook "${automation.name}" falhou:`, err);
  }
}

async function runRepost(automation: Automation, payload: AutomationEventPayload): Promise<void> {
  const targets = (automation.repostAccountIds || []).filter((id) => !payload.sourceAccountIds.includes(id));
  if (targets.length === 0) return;

  try {
    // Dynamic import: lateService imports triggerAutomations from this file,
    // so a static import here would create a circular dependency.
    const { fetchAccounts, createPost } = await import("./lateService");
    const accounts = await fetchAccounts();
    await createPost({
      content: payload.content,
      platforms: [],
      accounts,
      selectedAccountIds: targets,
      mediaUrls: payload.mediaUrls.length > 1 ? payload.mediaUrls : undefined,
      mediaUrl: payload.mediaUrls.length === 1 ? payload.mediaUrls[0] : undefined,
      publishNow: true,
      // Never let a repost trigger further automations — avoids repost loops.
      skipAutomations: true,
    });
    recordRun(automation.id);
  } catch (err) {
    console.warn(`[Automations] Repost "${automation.name}" falhou:`, err);
  }
}

/**
 * Run every active automation whose trigger matches the given event. Each
 * automation runs independently — one failing automation never blocks the
 * others, and never blocks the caller's own publish flow.
 */
export async function triggerAutomations(
  event: AutomationTrigger,
  data: Omit<AutomationEventPayload, "event" | "triggeredAt">
): Promise<void> {
  const matching = loadAutomations().filter((a) => a.is_active && a.trigger === event);
  if (matching.length === 0) return;

  const payload: AutomationEventPayload = { event, triggeredAt: new Date().toISOString(), ...data };

  await Promise.all(
    matching.map((automation) =>
      automation.action === "repost" ? runRepost(automation, payload) : runWebhook(automation, payload)
    )
  );
}
