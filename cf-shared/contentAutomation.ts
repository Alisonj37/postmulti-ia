// Content Studio scheduled automation definitions and deterministic helpers.
// This module deliberately contains no provider or publishing code: it can be
// shared by the Pages API, the Cron Worker and future MCP management tools.

export type ContentAutomationKind = "news" | "article" | "review";
export type ContentAutomationPublishMode = "draft" | "publish";
export type ContentAutomationScheduleMode = "interval" | "fixed";

export interface ContentAutomationSchedule {
  mode: ContentAutomationScheduleMode;
  /** Minutes; must be a whole hour to match Cloudflare Cron safely. */
  intervalMinutes?: number;
  /** HH:mm values in the site's chosen timezone. */
  times?: string[];
  timezone: string;
}

export interface ContentAutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  siteId: string;
  siteLabel?: string;
  categories: string[];
  kind: ContentAutomationKind;
  niche: string;
  keywords: string[];
  audience?: string;
  publishMode: ContentAutomationPublishMode;
  schedule: ContentAutomationSchedule;
  createdAt: string;
  updatedAt: string;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  nextRunAt: string | null;
  lastError: string | null;
  /** Set by the dashboard to make the Cron Worker run this rule on its next tick. */
  runRequestedAt?: string | null;
}

export interface ContentAutomationRun {
  id: string;
  ruleId: string;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "skipped_duplicate" | "success" | "failed";
  trigger?: "scheduled" | "manual";
  candidateTitle?: string;
  candidateUrl?: string;
  fingerprint?: string;
  postUrl?: string;
  message?: string;
}

/**
 * Manual on/off choices live under a key that the Cron Worker never writes.
 * Runtime updates can therefore never resurrect a rule that the user paused.
 */
export interface ContentAutomationControl {
  enabled: boolean;
  updatedAt: string;
}

export type ContentAutomationControls = Record<string, ContentAutomationControl>;

export const CONTENT_AUTOMATION_RULES_KEY = "content_studio:automation_rules:v1";
export const CONTENT_AUTOMATION_RUNS_KEY = "content_studio:automation_runs:v1";
export const CONTENT_AUTOMATION_CONTROLS_KEY = "content_studio:automation_controls:v1";
const HOUR_MS = 60 * 60 * 1000;
const FAILED_RETRY_MS = 5 * 60 * 1000;

export function applyContentAutomationControl(
  rule: ContentAutomationRule,
  controls: ContentAutomationControls | null | undefined,
): ContentAutomationRule {
  const control = controls?.[rule.id];
  if (!control) return rule;
  if (control.enabled) return rule.enabled ? rule : { ...rule, enabled: true };
  return {
    ...rule,
    enabled: false,
    runRequestedAt: null,
    nextRunAt: null,
  };
}

/**
 * A worker result may have started from an old snapshot. Only execution fields
 * are allowed to come back from it; configuration and the manual pause state
 * always come from the latest stored rule/control.
 */
export function mergeContentAutomationRuntime(
  latest: ContentAutomationRule,
  executed: ContentAutomationRule,
  controls?: ContentAutomationControls | null,
): ContentAutomationRule {
  return applyContentAutomationControl({
    ...latest,
    lastRunAt: executed.lastRunAt,
    lastSuccessAt: executed.lastSuccessAt,
    nextRunAt: executed.nextRunAt,
    lastError: executed.lastError,
    runRequestedAt: executed.runRequestedAt,
    updatedAt: executed.updatedAt,
  }, controls);
}

export function validateContentAutomationRule(input: Partial<ContentAutomationRule>): string | null {
  if (!input.name?.trim()) return "Dê um nome para a automação.";
  if (!input.siteId) return "Escolha o site de destino.";
  if (!input.niche?.trim()) return "Informe o nicho ou escopo permitido.";
  if (!input.categories?.length) return "Escolha pelo menos uma categoria.";
  if (!input.kind || !["news", "article", "review"].includes(input.kind)) return "Tipo de conteúdo inválido.";
  if (!input.publishMode || !["draft", "publish"].includes(input.publishMode)) return "Modo de publicação inválido.";
  const schedule = input.schedule;
  if (!schedule || !schedule.timezone) return "Informe o fuso horário do agendamento.";
  if (schedule.mode === "interval") {
    const minutes = schedule.intervalMinutes;
    if (!minutes || minutes < 60 || minutes % 60 !== 0) return "O intervalo deve ser de pelo menos uma hora inteira.";
  } else if (schedule.mode === "fixed") {
    if (!schedule.times?.length) return "Informe pelo menos um horário.";
    if (schedule.times.some((time) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) return "Use horários no formato HH:mm.";
  } else return "Modo de agendamento inválido.";
  return null;
}

export function normaliseTopic(value: string): string {
  return value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Stable, human-auditable fingerprint used to avoid repeat article subjects. */
export function contentFingerprint(rule: Pick<ContentAutomationRule, "siteId" | "kind" | "categories">, title: string, url = ""): string {
  return [rule.siteId, rule.kind, [...rule.categories].sort().join(","), normaliseTopic(title), normaliseTopic(url)].join("|");
}

export function isDue(rule: ContentAutomationRule, now = new Date()): boolean {
  if (!rule.enabled) return false;
  if (rule.runRequestedAt) return true;
  if (!rule.lastRunAt) return true;
  if (rule.schedule.mode === "interval") {
    return now.getTime() - new Date(rule.lastRunAt).getTime() >= (rule.schedule.intervalMinutes || 60) * 60_000;
  }
  // The Cron Worker records lastRunAt after a matching fixed time. It is
  // intentionally tolerant of a delayed trigger but won't run the same slot twice.
  const elapsed = now.getTime() - new Date(rule.lastRunAt).getTime();
  return elapsed >= HOUR_MS;
}

function localTime(now: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
}

/** Full Cron decision, including fixed slots and prompt retries after failures. */
export function isContentAutomationDue(rule: ContentAutomationRule, now = new Date()): boolean {
  // This guard must precede manual requests and failure retries. A paused rule
  // is inert regardless of what stale runtime metadata says.
  if (!rule.enabled) return false;
  if (rule.runRequestedAt) return true;
  if (rule.lastError && (!rule.lastRunAt || now.getTime() - new Date(rule.lastRunAt).getTime() >= FAILED_RETRY_MS)) return true;
  if (rule.schedule.mode !== "fixed") return isDue(rule, now);
  if (!rule.schedule.times?.includes(localTime(now, rule.schedule.timezone))) return false;
  const last = rule.lastRunAt ? new Date(rule.lastRunAt) : null;
  return !last || now.getTime() - last.getTime() >= 50 * 60_000;
}

export function nextIntervalRun(schedule: ContentAutomationSchedule, from = new Date()): string | null {
  if (schedule.mode !== "interval" || !schedule.intervalMinutes) return null;
  return new Date(from.getTime() + schedule.intervalMinutes * 60_000).toISOString();
}
