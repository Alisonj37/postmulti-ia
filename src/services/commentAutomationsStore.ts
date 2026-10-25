// Client for the "Comentário vira DM" automation — config stored server-side
// (Cloudflare KV, via /api/comment-rules). Matching/sending runs entirely
// server-side too: functions/api/instagram-webhook.ts reacts to real-time
// Instagram comments, and functions/api/process-comment-queue.ts (ticked by
// a GitHub Actions cron) flushes delayed sends. No browser tab needs to stay
// open.

import { apiFetch } from "@/lib/apiClient";
import { logUserActivity } from "@/services/activityLogService";

export type CommentMatchType = "contains" | "exact";

export interface CommentRule {
  id: string;
  name: string;
  metaAccountId: string;
  igUserId: string;
  keywords: string[];
  matchType: CommentMatchType;
  delayMinutes: number;
  dmMessage: string;
  is_active: boolean;
  runs: number;
  last_run: string | null;
}

export async function loadCommentRules(): Promise<CommentRule[]> {
  const res = await apiFetch("/api/comment-rules");
  if (!res.ok) return [];
  const data = await res.json().catch(() => ({}));
  return data.rules || [];
}

export async function addCommentRule(input: {
  name: string;
  metaAccountId: string;
  igUserId: string;
  keywords: string[];
  matchType: CommentMatchType;
  delayMinutes: number;
  dmMessage: string;
  is_active: boolean;
}): Promise<CommentRule> {
  const res = await apiFetch("/api/comment-rules", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  logUserActivity({
    category: "automation_trigger",
    action: "comment_rule_created",
    title: `Regra Comentário → DM criada: ${input.name}`,
    detail: `Palavras-chave: ${input.keywords.join(", ")} · Atraso: ${input.delayMinutes} min`,
    status: "success",
    actor: "user",
    platform: "Instagram DM",
  });
  return data.rule;
}

export async function setCommentRuleActive(id: string, active: boolean): Promise<CommentRule[]> {
  const res = await apiFetch("/api/comment-rules", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, is_active: active }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  const target = (data.rules as CommentRule[] | undefined)?.find((r) => r.id === id);
  logUserActivity({
    category: "automation_trigger",
    action: active ? "comment_rule_resumed" : "comment_rule_paused",
    title: active
      ? `Regra Comentário → DM ativada: ${target?.name || id}`
      : `Regra Comentário → DM pausada: ${target?.name || id}`,
    detail: `Status atualizado para ${active ? "Ativa" : "Pausada"}`,
    status: active ? "success" : "warning",
    actor: "user",
    platform: "Instagram DM",
  });
  return data.rules;
}

export async function deleteCommentRule(id: string): Promise<void> {
  const res = await apiFetch("/api/comment-rules", {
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
    action: "comment_rule_deleted",
    title: "Regra Comentário → DM removida",
    detail: `Regra (${id}) excluída`,
    status: "warning",
    actor: "user",
    platform: "Instagram DM",
  });
}
