import { describe, expect, it, beforeEach } from "vitest";
import {
  createActivityEntry,
  readServerActivityLog,
  recordServerActivity,
  summarizeActivityLog,
} from "../../cf-shared/activityLog";
import { buildActivityLogCsv, logUserActivity } from "../services/activityLogService";
import type { KVNamespace } from "../../cf-shared/kvStore";

function createMemoryKV(initial: Record<string, string> = {}): KVNamespace {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

describe("Activity Log (cf-shared & activityLogService)", () => {
  beforeEach(() => {
    if (typeof window !== "undefined") {
      window.localStorage.clear();
    }
  });

  it("normalizes and creates activity entries for post creation, automation triggers, and account connections", () => {
    const postEntry = createActivityEntry({
      category: "post_creation",
      action: "post_published",
      title: "Post publicado no Instagram",
      detail: "Legenda de lançamento",
      status: "success",
      actor: "user",
      platform: "Instagram",
    });

    expect(postEntry.id).toMatch(/^act_/);
    expect(postEntry.category).toBe("post_creation");
    expect(postEntry.status).toBe("success");
    expect(postEntry.actor).toBe("user");
    expect(postEntry.platform).toBe("Instagram");

    const autoEntry = createActivityEntry({
      category: "automation_trigger",
      action: "automation_triggered",
      title: "Automação disparada: Repost TikTok",
      status: "warning",
      actor: "automation",
    });
    expect(autoEntry.category).toBe("automation_trigger");
    expect(autoEntry.actor).toBe("automation");
    expect(autoEntry.status).toBe("warning");
  });

  it("records server activities in KV and hydrates existing publish/automation histories", async () => {
    const nowIso = new Date().toISOString();
    const kv = createMemoryKV({
      meta_publish_history: JSON.stringify([
        {
          id: "m1",
          accountLabel: "Página Oficial",
          message: "Oferta relâmpago",
          targets: ["facebook", "instagram"],
          success: { facebook: true, instagram: true },
          createdAt: nowIso,
        },
      ]),
      automations: JSON.stringify([
        {
          id: "auto1",
          name: "Webhook CRM",
          trigger: "post_published",
          action: "webhook",
          runs: 3,
          last_run: nowIso,
        },
      ]),
    });

    await recordServerActivity(kv, {
      category: "account_connection",
      action: "api_key_saved",
      title: "Credencial configurada: OpenAI",
      detail: "Chave sincronizada no cofre do servidor",
      status: "success",
      actor: "user",
      platform: "OpenAI",
    });

    const entries = await readServerActivityLog(kv);
    expect(entries.length).toBe(3);

    const summary = summarizeActivityLog(entries);
    expect(summary.total).toBe(3);
    expect(summary.last24h).toBe(3);
    expect(summary.byCategory.post_creation).toBe(1);
    expect(summary.byCategory.automation_trigger).toBe(1);
    expect(summary.byCategory.account_connection).toBe(1);
  });

  it("logs client-side activity and builds valid UTF-8 CSV output", () => {
    const entry = logUserActivity({
      category: "account_connection",
      action: "oauth_connect_started",
      title: "Conexão OAuth iniciada: LinkedIn",
      detail: 'Fluxo aberto com "escopo" padrão, ok',
      status: "success",
      actor: "user",
      platform: "LinkedIn",
    });

    const csv = buildActivityLogCsv([entry]);
    expect(csv).toContain("ID,Data_Hora_ISO,Categoria,Acao,Titulo,Detalhes,Status,Origem,Plataforma");
    expect(csv).toContain("account_connection");
    expect(csv).toContain("oauth_connect_started");
    expect(csv).toContain('"Fluxo aberto com ""escopo"" padrão, ok"');
  });

  it("identifies Agente Hermes actions and summarizes hermesCount for the dedicated Activity Log tab", async () => {
    const { isHermesActivityEntry } = await import("../../cf-shared/activityLog");
    const hermesEntry = createActivityEntry({
      category: "post_creation",
      action: "hermes_create_post",
      title: "Agente Hermes executou: create_post",
      detail: "Post agendado para Instagram e LinkedIn",
      status: "success",
      actor: "hermes",
      platform: "Agente Hermes",
    });
    const userEntry = createActivityEntry({
      category: "post_creation",
      action: "post_created",
      title: "Post criado manualmente",
      status: "success",
      actor: "user",
      platform: "Instagram",
    });

    expect(isHermesActivityEntry(hermesEntry)).toBe(true);
    expect(isHermesActivityEntry(userEntry)).toBe(false);

    const summary = summarizeActivityLog([hermesEntry, userEntry]);
    expect(summary.total).toBe(2);
    expect(summary.hermesCount).toBe(1);
    expect(summary.byActor.hermes).toBe(1);
    expect(summary.byActor.user).toBe(1);
  });
});

