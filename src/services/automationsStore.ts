// Local automations store — configuration lives in the browser (no backend
// database for this), but the trigger itself is real: when a matching event
// happens (a post is actually published via lateService.createPost), we fire
// a real HTTP POST to the n8n Webhook URL the user configured. From there,
// the actual automation logic (repost, email, hashtags, Drive backup, DM
// replies, whatever) is the user's own n8n workflow — we just deliver the
// event with enough data to act on it.
//
// Caveat (real, not hidden): since there's no server-side job runner in this
// app, the webhook only fires while a browser tab is open and performs the
// publish — it is not a background/serverless trigger.

export type AutomationTrigger = "post_published" | "post_scheduled";

export interface Automation {
  id: string;
  name: string;
  trigger: AutomationTrigger;
  webhookUrl: string;
  is_active: boolean;
  runs: number;
  last_run: string | null;
}

export interface AutomationEventPayload {
  event: AutomationTrigger;
  content: string;
  platforms: string[];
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

export function addAutomation(input: { name: string; trigger: AutomationTrigger; webhookUrl: string; is_active: boolean }): Automation {
  const list = loadAutomations();
  const item: Automation = {
    id: `auto-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: input.name,
    trigger: input.trigger,
    webhookUrl: input.webhookUrl,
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

/**
 * Fire every active automation whose trigger matches the given event. Each
 * webhook is a fire-and-forget POST — one failing webhook never blocks the
 * others, and never blocks the caller's own publish flow.
 */
export async function triggerAutomations(event: AutomationTrigger, data: Omit<AutomationEventPayload, "event" | "triggeredAt">): Promise<void> {
  const matching = loadAutomations().filter((a) => a.is_active && a.trigger === event);
  if (matching.length === 0) return;

  const payload: AutomationEventPayload = { event, triggeredAt: new Date().toISOString(), ...data };

  await Promise.all(
    matching.map(async (automation) => {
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
    })
  );
}
