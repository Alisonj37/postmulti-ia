// Registro centralizado de atividades do usuário (Activity Log).
// Rastreia criação/publicação de posts, gatilhos e alterações de automação,
// e conexões de contas/sites/chaves de API em toda a aplicação.

import { readList, writeList, type KVNamespace } from "./kvStore";
import {
  dispatchHermesWebhookEvent,
  mapActivityToHermesWebhookEvent,
} from "./hermesWebhooks";

export type ActivityCategory =
  | "post_creation"
  | "automation_trigger"
  | "account_connection";

export type ActivityStatus = "success" | "warning" | "error";

export type ActivityActor = "user" | "automation" | "mcp" | "hermes";

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  category: ActivityCategory;
  action: string;
  title: string;
  detail: string;
  status: ActivityStatus;
  actor: ActivityActor;
  platform?: string;
}

export interface ActivityLogSummary {
  total: number;
  last24h: number;
  hermesCount: number;
  byCategory: Record<ActivityCategory, number>;
  byStatus: Record<ActivityStatus, number>;
  byActor: Record<ActivityActor, number>;
}

export const ACTIVITY_LOG_KV_KEY = "user_activity_log:v1";
export const MAX_ACTIVITY_EVENTS = 150;

export function isHermesActivityEntry(entry: ActivityLogEntry): boolean {
  if (!entry) return false;
  if (entry.actor === "hermes") return true;
  if (entry.action && entry.action.toLowerCase().startsWith("hermes_")) return true;
  if (entry.platform && entry.platform.toLowerCase().includes("hermes")) return true;
  if (entry.title && entry.title.toLowerCase().includes("hermes")) return true;
  return false;
}

export function createActivityEntry(input: {
  id?: string;
  timestamp?: string;
  category: ActivityCategory;
  action: string;
  title: string;
  detail?: string;
  status?: ActivityStatus;
  actor?: ActivityActor;
  platform?: string;
}): ActivityLogEntry {
  const validCategory: ActivityCategory =
    input.category === "automation_trigger" || input.category === "account_connection"
      ? input.category
      : "post_creation";
  const validStatus: ActivityStatus =
    input.status === "warning" || input.status === "error" ? input.status : "success";
  const validActor: ActivityActor =
    input.actor === "automation" || input.actor === "mcp" || input.actor === "hermes"
      ? input.actor
      : "user";

  return {
    id:
      input.id && input.id.trim()
        ? input.id.trim()
        : `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp:
      input.timestamp && !Number.isNaN(Date.parse(input.timestamp))
        ? input.timestamp
        : new Date().toISOString(),
    category: validCategory,
    action: String(input.action || "event").trim().slice(0, 64),
    title: String(input.title || "Ação registrada").trim().slice(0, 140),
    detail: String(input.detail || "").trim().slice(0, 280),
    status: validStatus,
    actor: validActor,
    ...(input.platform ? { platform: String(input.platform).trim().slice(0, 48) } : {}),
  };
}

/**
 * Grava um evento de atividade no KV da conta (best-effort, nunca interrompe o fluxo principal).
 */
export async function recordServerActivity(
  kv: KVNamespace | undefined,
  input: Parameters<typeof createActivityEntry>[0],
): Promise<ActivityLogEntry> {
  const entry = createActivityEntry(input);
  if (!kv) return entry;
  try {
    const list = await readList<ActivityLogEntry>(kv, ACTIVITY_LOG_KV_KEY);
    const deduped = list.filter((item) => item.id !== entry.id);
    const updated = [entry, ...deduped].slice(0, MAX_ACTIVITY_EVENTS);
    await writeList(kv, ACTIVITY_LOG_KV_KEY, updated);
    const whEvent = mapActivityToHermesWebhookEvent(entry);
    void dispatchHermesWebhookEvent(kv, whEvent, {
      activityId: entry.id,
      timestamp: entry.timestamp,
      category: entry.category,
      action: entry.action,
      title: entry.title,
      detail: entry.detail,
      status: entry.status,
      actor: entry.actor,
      platform: entry.platform || null,
    });
  } catch {
    // Nunca interrompe a operação do usuário se o KV falhar
  }
  return entry;
}

/**
 * Lê o histórico de atividades do KV e incorpora registros reais já existentes
 * no KV (publicações Meta, YouTube, LinkedIn, WordPress e execuções de automação)
 * para que ações anteriores apareçam mesmo antes do primeiro evento novo.
 */
export async function readServerActivityLog(
  kv: KVNamespace | undefined,
): Promise<ActivityLogEntry[]> {
  if (!kv) return [];
  const stored = await readList<ActivityLogEntry>(kv, ACTIVITY_LOG_KV_KEY);
  const byId = new Map<string, ActivityLogEntry>();
  for (const item of stored) {
    if (item && item.id) byId.set(item.id, item);
  }

  // Hidrata a partir de históricos reais já salvos no KV caso ainda não estejam na lista
  try {
    const [metaHist, ytHist, liHist, wpHist, automations] = await Promise.all([
      readList<{
        id?: string;
        accountLabel?: string;
        message?: string;
        targets?: string[];
        scheduledAt?: string;
        success?: Record<string, boolean>;
        createdAt?: string;
      }>(kv, "meta_publish_history"),
      readList<{
        id?: string;
        accountLabel?: string;
        title?: string;
        scheduledAt?: string;
        ok?: boolean;
        createdAt?: string;
      }>(kv, "youtube_publish_history"),
      readList<{
        id?: string;
        accountLabel?: string;
        message?: string;
        ok?: boolean;
        createdAt?: string;
      }>(kv, "linkedin_publish_history"),
      readList<{
        id?: string;
        siteLabel?: string;
        title?: string;
        status?: string;
        url?: string;
        createdAt?: string;
      }>(kv, "wp_publish_history"),
      readList<{
        id?: string;
        name?: string;
        trigger?: string;
        action?: string;
        runs?: number;
        last_run?: string | null;
      }>(kv, "automations"),
    ]);

    for (const m of metaHist.slice(0, 25)) {
      const synId = `hist_meta_${m.id || m.createdAt || ""}`;
      if (!m.createdAt || byId.has(synId)) continue;
      const targets = (m.targets || []).join(", ") || "Meta";
      const okValues = Object.values(m.success || {});
      const allOk = okValues.length > 0 && okValues.every(Boolean);
      const anyOk = okValues.some(Boolean);
      byId.set(
        synId,
        createActivityEntry({
          id: synId,
          timestamp: m.createdAt,
          category: "post_creation",
          action: m.scheduledAt ? "post_scheduled" : "post_published",
          title: m.scheduledAt
            ? `Post agendado em ${m.accountLabel || targets}`
            : `Post publicado em ${m.accountLabel || targets}`,
          detail: (m.message || "").slice(0, 120) || `Destinos: ${targets}`,
          status: allOk ? "success" : anyOk ? "warning" : "error",
          actor: "user",
          platform: targets,
        }),
      );
    }

    for (const y of ytHist.slice(0, 20)) {
      const synId = `hist_yt_${y.id || y.createdAt || ""}`;
      if (!y.createdAt || byId.has(synId)) continue;
      byId.set(
        synId,
        createActivityEntry({
          id: synId,
          timestamp: y.createdAt,
          category: "post_creation",
          action: y.scheduledAt ? "video_scheduled" : "video_published",
          title: `Vídeo enviado ao YouTube (${y.accountLabel || "Canal"})`,
          detail: y.title || "Publicação direta no YouTube",
          status: y.ok === false ? "error" : "success",
          actor: "user",
          platform: "YouTube",
        }),
      );
    }

    for (const l of liHist.slice(0, 20)) {
      const synId = `hist_li_${l.id || l.createdAt || ""}`;
      if (!l.createdAt || byId.has(synId)) continue;
      byId.set(
        synId,
        createActivityEntry({
          id: synId,
          timestamp: l.createdAt,
          category: "post_creation",
          action: "post_published",
          title: `Publicação no LinkedIn (${l.accountLabel || "Perfil"})`,
          detail: (l.message || "").slice(0, 120) || "Post enviado ao LinkedIn",
          status: l.ok === false ? "error" : "success",
          actor: "user",
          platform: "LinkedIn",
        }),
      );
    }

    for (const w of wpHist.slice(0, 20)) {
      const synId = `hist_wp_${w.id || w.createdAt || ""}`;
      if (!w.createdAt || byId.has(synId)) continue;
      byId.set(
        synId,
        createActivityEntry({
          id: synId,
          timestamp: w.createdAt,
          category: "post_creation",
          action: "wp_article_published",
          title: `Artigo enviado ao WordPress (${w.siteLabel || "Site"})`,
          detail: `${w.title || "Artigo"} · Status: ${w.status || "publish"}`,
          status: "success",
          actor: "user",
          platform: "WordPress",
        }),
      );
    }

    for (const a of automations) {
      if (!a.last_run) continue;
      const synId = `hist_auto_${a.id}_${a.last_run}`;
      if (byId.has(synId)) continue;
      byId.set(
        synId,
        createActivityEntry({
          id: synId,
          timestamp: a.last_run,
          category: "automation_trigger",
          action: "automation_triggered",
          title: `Automação executada: ${a.name || "Regra"}`,
          detail: `Gatilho: ${a.trigger || "post"} · Ação: ${a.action || "webhook"} · Total de execuções: ${a.runs || 1}`,
          status: "success",
          actor: "automation",
          platform: a.action === "repost" ? "Repost" : "Webhook",
        }),
      );
    }
  } catch {
    // Ignora falhas de hidratação secundária
  }

  return Array.from(byId.values())
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, MAX_ACTIVITY_EVENTS);
}

export function summarizeActivityLog(entries: ActivityLogEntry[]): ActivityLogSummary {
  const valid = Array.isArray(entries) ? entries : [];
  const cutoff24h = Date.now() - 24 * 3600 * 1000;
  let last24h = 0;
  let hermesCount = 0;

  const byCategory: Record<ActivityCategory, number> = {
    post_creation: 0,
    automation_trigger: 0,
    account_connection: 0,
  };

  const byStatus: Record<ActivityStatus, number> = {
    success: 0,
    warning: 0,
    error: 0,
  };

  const byActor: Record<ActivityActor, number> = {
    user: 0,
    automation: 0,
    mcp: 0,
    hermes: 0,
  };

  for (const item of valid) {
    if (item.category in byCategory) byCategory[item.category]++;
    if (item.status in byStatus) byStatus[item.status]++;
    if (item.actor in byActor) byActor[item.actor]++;
    if (isHermesActivityEntry(item)) {
      hermesCount++;
    }
    const ts = Date.parse(item.timestamp);
    if (!Number.isNaN(ts) && ts >= cutoff24h) {
      last24h++;
    }
  }

  return {
    total: valid.length,
    last24h,
    hermesCount,
    byCategory,
    byStatus,
    byActor,
  };
}
