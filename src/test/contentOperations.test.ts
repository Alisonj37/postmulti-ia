import { describe, expect, it } from "vitest";
import {
  backupCounts,
  safeSiteDescriptors,
  summarizeOperations,
} from "../../cf-shared/contentOperations";
import type { ContentBatch } from "../../cf-shared/contentBatch";

function batch(status: ContentBatch["status"], updatedAt: string, itemStatus: ContentBatch["items"][number]["status"]): ContentBatch {
  return {
    id: status,
    siteId: "site-1",
    kind: "article",
    publishMode: "draft",
    categories: [],
    status,
    maxAttempts: 3,
    createdAt: updatedAt,
    updatedAt,
    items: [{ id: "i", topic: "Tema", status: itemStatus, attempts: 1, createdAt: updatedAt }],
  };
}

describe("operações do Content Studio", () => {
  it("bloqueia lote parado há mais de 30 minutos", () => {
    const now = Date.parse("2026-09-13T12:00:00Z");
    const summary = summarizeOperations({
      batches: [batch("running", "2026-09-13T11:00:00Z", "running")],
      projects: [],
      revisions: [],
      stories: [],
      mediaKits: [],
      now,
      lastBackupAt: "2026-09-13T10:00:00Z",
    });
    expect(summary.level).toBe("blocked");
    expect(summary.blockers[0]).toContain("30 minutos");
  });

  it("marca falhas e backup antigo como atenção", () => {
    const now = Date.parse("2026-09-13T12:00:00Z");
    const summary = summarizeOperations({
      batches: [batch("failed", "2026-09-13T11:50:00Z", "failed")],
      projects: [],
      revisions: [],
      stories: [],
      mediaKits: [],
      now,
      lastBackupAt: "2026-09-01T10:00:00Z",
    });
    expect(summary.level).toBe("attention");
    expect(summary.totals.failedItems).toBe(1);
    expect(summary.warnings).toHaveLength(2);
  });

  it("remove a senha dos descritores incluídos no backup", () => {
    const sites = safeSiteDescriptors([{ id: "1", label: "Site", baseUrl: "https://site.test", username: "admin", appPassword: "segredo" }]);
    expect(sites[0]).toEqual({ id: "1", label: "Site", baseUrl: "https://site.test", username: "admin" });
    expect(JSON.stringify(sites)).not.toContain("segredo");
  });

  it("conta apenas coleções do backup", () => {
    expect(backupCounts({ batches: [1, 2], stories: [] })).toEqual({ batches: 2, stories: 0 });
  });
});
