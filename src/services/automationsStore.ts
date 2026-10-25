// Automations client — config is stored server-side (Cloudflare KV, via
// /api/automations), not in localStorage. This matters: it means the same
// automations are visible and usable no matter what publishes the post — the
// app's own Compose/VideoActions pages, or the MCP server's create_post tool
// (used from Claude Code/Claude.ai/ChatGPT). The actual trigger logic also
// runs entirely server-side (cf-shared/automations.ts, called from
// functions/api/late-proxy.ts and functions/_middleware.ts), so it fires
// reliably even without a browser tab open.

import { apiFetch } from "@/lib/apiClient";
import { logUserActivity } from "@/services/activityLogService";

export type AutomationTrigger = "post_published" | "post_scheduled" | "instagram_post_detected";
export type AutomationAction = "webhook" | "repost";

export interface Automation {
  id: string;
  name: string;
  trigger: AutomationTrigger;
  action: AutomationAction;
  webhookUrl?: string;
  repostAccountIds?: string[];
  is_active: boolean;
  runs: number;
  last_run: string | null;
}

export async function loadAutomations(): Promise<Automation[]> {
  const res = await apiFetch("/api/automations");
  if (!res.ok) return [];
  const data = await res.json().catch(() => ({}));
  return data.automations || [];
}

export async function addAutomation(input: {
  name: string;
  trigger: AutomationTrigger;
  action: AutomationAction;
  webhookUrl?: string;
  repostAccountIds?: string[];
  is_active: boolean;
}): Promise<Automation> {
  const res = await apiFetch("/api/automations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  logUserActivity({
    category: "automation_trigger",
    action: "automation_created",
    title: `Automação criada: ${input.name}`,
    detail: `Gatilho: ${input.trigger} · Ação: ${input.action === "repost" ? "Repost automático" : "Webhook"}`,
    status: "success",
    actor: "user",
    platform: input.action === "repost" ? "Repost" : "Webhook",
  });
  return data.automation;
}

export async function setAutomationActive(id: string, active: boolean): Promise<Automation[]> {
  const res = await apiFetch("/api/automations", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, is_active: active }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  const target = (data.automations as Automation[] | undefined)?.find((a) => a.id === id);
  logUserActivity({
    category: "automation_trigger",
    action: active ? "automation_resumed" : "automation_paused",
    title: active
      ? `Automação ativada: ${target?.name || id}`
      : `Automação pausada: ${target?.name || id}`,
    detail: `Status atualizado para ${active ? "Ativa" : "Pausada"}`,
    status: active ? "success" : "warning",
    actor: "user",
    platform: target?.action === "repost" ? "Repost" : "Webhook",
  });
  return data.automations;
}

export async function deleteAutomation(id: string): Promise<void> {
  const res = await apiFetch("/api/automations", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Erro ${res.status}`);
  }
  logUserActivity({
    category: "automation_trigger",
    action: "automation_deleted",
    title: "Automação removida",
    detail: `Regra de automação (${id}) excluída`,
    status: "warning",
    actor: "user",
    platform: "Automações",
  });
}
