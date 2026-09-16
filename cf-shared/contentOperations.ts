import type { ContentBatch } from "./contentBatch";
import type { ContentStrategyProject } from "./contentStrategy";

export type OperationalLevel = "healthy" | "attention" | "blocked";

export interface OperationalSummary {
  level: OperationalLevel;
  totals: {
    batches: number;
    queuedItems: number;
    runningItems: number;
    succeededItems: number;
    failedItems: number;
    projects: number;
    revisions: number;
    stories: number;
    mediaKits: number;
  };
  blockers: string[];
  warnings: string[];
}

export const CONTENT_BACKUPS_KEY = "content_studio:backups:v1";
export const MAX_CONTENT_BACKUPS = 10;

export interface ContentBackup {
  id: string;
  label: string;
  createdAt: string;
  counts: Record<string, number>;
  data: Record<string, unknown[]>;
  sites: { id: string; label: string; baseUrl: string; username: string }[];
}

export function summarizeOperations(input: {
  batches: ContentBatch[];
  projects: ContentStrategyProject[];
  revisions: unknown[];
  stories: unknown[];
  mediaKits: unknown[];
  now?: number;
  lastBackupAt?: string | null;
}): OperationalSummary {
  const now = input.now ?? Date.now();
  const items = input.batches.flatMap((batch) => batch.items || []);
  const failedItems = items.filter((item) => item.status === "failed").length;
  const queuedItems = items.filter((item) => item.status === "queued").length;
  const runningItems = items.filter((item) => item.status === "running").length;
  const succeededItems = items.filter((item) => item.status === "succeeded").length;
  const blockers: string[] = [];
  const warnings: string[] = [];

  const stale = input.batches.filter((batch) =>
    ["queued", "running"].includes(batch.status) && now - new Date(batch.updatedAt || batch.createdAt).getTime() > 30 * 60 * 1000
  );
  if (stale.length) blockers.push(stale.length + " lote(s) sem avanço há mais de 30 minutos.");
  if (failedItems) warnings.push(failedItems + " item(ns) falharam e podem ser reenfileirados.");
  const failedProjects = input.projects.filter((project) => ["failed", "partial"].includes(project.status)).length;
  if (failedProjects) warnings.push(failedProjects + " projeto(s) editorial(is) terminaram com falhas.");

  const lastBackup = input.lastBackupAt ? new Date(input.lastBackupAt).getTime() : 0;
  if (!lastBackup || now - lastBackup > 7 * 24 * 60 * 60 * 1000) warnings.push("Nenhum backup operacional foi criado nos últimos sete dias.");

  return {
    level: blockers.length ? "blocked" : warnings.length ? "attention" : "healthy",
    totals: {
      batches: input.batches.length,
      queuedItems,
      runningItems,
      succeededItems,
      failedItems,
      projects: input.projects.length,
      revisions: input.revisions.length,
      stories: input.stories.length,
      mediaKits: input.mediaKits.length,
    },
    blockers,
    warnings,
  };
}

export function backupCounts(data: Record<string, unknown[]>): Record<string, number> {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, Array.isArray(value) ? value.length : 0]));
}

export function safeSiteDescriptors(sites: { id: string; label: string; baseUrl: string; username: string; appPassword?: string }[]) {
  return sites.map(({ id, label, baseUrl, username }) => ({ id, label, baseUrl, username }));
}
