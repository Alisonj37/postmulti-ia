import { describe, expect, it } from "vitest";
import {
  applyContentAutomationControl,
  isContentAutomationDue,
  mergeContentAutomationRuntime,
  prepareContentAutomationRuleForStorage,
  type ContentAutomationControls,
  type ContentAutomationRule,
} from "../../cf-shared/contentAutomation";

const NOW = "2026-09-19T12:00:00.000Z";

function rule(overrides: Partial<ContentAutomationRule> = {}): ContentAutomationRule {
  return {
    id: "rule-1",
    name: "GEANews — Tecnologia",
    enabled: true,
    siteId: "geanews",
    categories: ["Tecnologia"],
    kind: "news",
    niche: "tecnologia",
    keywords: [],
    publishMode: "publish",
    schedule: { mode: "fixed", times: ["12:00"], timezone: "UTC" },
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-19T11:00:00.000Z",
    lastRunAt: "2026-09-19T10:00:00.000Z",
    lastSuccessAt: "2026-09-18T10:00:00.000Z",
    nextRunAt: NOW,
    lastError: "Falha anterior",
    runRequestedAt: NOW,
    ...overrides,
  };
}

const paused: ContentAutomationControls = {
  "rule-1": {
    enabled: false,
    updatedAt: "2026-09-19T11:30:00.000Z",
    schedule: { mode: "fixed", times: ["12:00"], timezone: "UTC" },
    lastError: "Falha anterior",
  },
};

describe("pausa persistente das automações de conteúdo", () => {
  it("faz a pausa manual vencer uma cópia antiga que ainda está ativa", () => {
    const controlled = applyContentAutomationControl(rule(), paused);

    expect(controlled.enabled).toBe(false);
    expect(controlled.runRequestedAt).toBeNull();
    expect(controlled.nextRunAt).toBeNull();
  });

  it("nunca agenda uma regra pausada, nem por solicitação manual nem por retry de falha", () => {
    const controlled = applyContentAutomationControl(rule(), paused);

    expect(isContentAutomationDue(controlled, new Date(NOW))).toBe(false);
  });

  it("também neutraliza o snapshot para um Worker antigo e restaura os dados na leitura", () => {
    const stored = prepareContentAutomationRuleForStorage(rule(), paused);

    expect(stored.enabled).toBe(false);
    expect(stored.schedule.mode).toBe("interval");
    expect(stored.lastError).toBeNull();
    expect(isContentAutomationDue(stored, new Date(NOW))).toBe(false);

    const visible = applyContentAutomationControl(stored, paused);
    expect(visible.schedule).toEqual({ mode: "fixed", times: ["12:00"], timezone: "UTC" });
    expect(visible.lastError).toBe("Falha anterior");
  });

  it("mescla o resultado do worker sem desfazer pausa nem edição feita durante a execução", () => {
    const latest = rule({
      name: "Nome editado enquanto rodava",
      enabled: false,
      runRequestedAt: null,
      nextRunAt: null,
      updatedAt: "2026-09-19T11:30:00.000Z",
    });
    const staleWorkerResult = rule({
      enabled: true,
      lastRunAt: NOW,
      lastSuccessAt: null,
      lastError: "Créditos insuficientes",
      nextRunAt: "2026-09-19T12:05:00.000Z",
      runRequestedAt: null,
      updatedAt: "2026-09-19T12:01:00.000Z",
    });

    const merged = mergeContentAutomationRuntime(latest, staleWorkerResult, paused);

    expect(merged.name).toBe("Nome editado enquanto rodava");
    expect(merged.enabled).toBe(false);
    expect(merged.nextRunAt).toBeNull();
    expect(merged.runRequestedAt).toBeNull();
    expect(merged.lastRunAt).toBe(NOW);
    expect(merged.lastError).toBe("Falha anterior");
  });
});
