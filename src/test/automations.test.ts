import { describe, it, expect, vi, beforeEach } from "vitest";
import type { KVNamespace } from "../../cf-shared/kvStore";

const listAccountsMock = vi.fn();
const createPostRawMock = vi.fn();

vi.mock("../../cf-shared/zernio", () => ({
  listAccounts: (...args: unknown[]) => listAccountsMock(...args),
  createPostRaw: (...args: unknown[]) => createPostRawMock(...args),
}));

const {
  triggerAutomations,
  loadAutomations,
  saveAutomations,
  createAutomation,
  setAutomationActive,
  deleteAutomation,
} = await import("../../cf-shared/automations");
type Automation = Awaited<ReturnType<typeof loadAutomations>>[number];

function fakeKV(initial: Record<string, string> = {}): KVNamespace {
  const store = new Map(Object.entries(initial));
  return {
    async get(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function webhookAutomation(overrides: Partial<Automation> = {}): Automation {
  return {
    id: "a1",
    name: "Meu fluxo",
    trigger: "post_published",
    action: "webhook",
    webhookUrl: "https://n8n.example.com/webhook/x",
    is_active: true,
    runs: 0,
    last_run: null,
    ...overrides,
  };
}

function repostAutomation(overrides: Partial<Automation> = {}): Automation {
  return {
    id: "a2",
    name: "Repost nativo",
    trigger: "post_published",
    action: "repost",
    repostAccountIds: ["acc-target"],
    is_active: true,
    runs: 0,
    last_run: null,
    ...overrides,
  };
}

const basePayload = {
  content: "Olá mundo",
  platforms: ["instagram"],
  sourceAccountIds: ["acc-source"],
  mediaUrls: [] as string[],
};

beforeEach(() => {
  listAccountsMock.mockReset();
  createPostRawMock.mockReset();
  vi.unstubAllGlobals();
});

describe("triggerAutomations — webhook action", () => {
  it("does nothing when no automation matches the event", async () => {
    const kv = fakeKV();
    await saveAutomations(kv, [webhookAutomation({ trigger: "post_scheduled" })]);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await triggerAutomations(kv, "zernio-key", "post_published", basePayload);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips inactive automations", async () => {
    const kv = fakeKV();
    await saveAutomations(kv, [webhookAutomation({ is_active: false })]);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await triggerAutomations(kv, "zernio-key", "post_published", basePayload);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("POSTs the event payload to the webhook and records a run on success", async () => {
    const kv = fakeKV();
    await saveAutomations(kv, [webhookAutomation()]);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await triggerAutomations(kv, "zernio-key", "post_published", basePayload);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://n8n.example.com/webhook/x",
      expect.objectContaining({ method: "POST" })
    );
    const sentBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sentBody).toMatchObject({ event: "post_published", content: "Olá mundo", platforms: ["instagram"] });

    const list = await loadAutomations(kv);
    expect(list[0].runs).toBe(1);
    expect(list[0].last_run).not.toBeNull();
  });

  it("does not record a run when the webhook responds with an error status", async () => {
    const kv = fakeKV();
    await saveAutomations(kv, [webhookAutomation()]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    await triggerAutomations(kv, "zernio-key", "post_published", basePayload);

    const list = await loadAutomations(kv);
    expect(list[0].runs).toBe(0);
  });

  it("does not record a run when the webhook fetch throws", async () => {
    const kv = fakeKV();
    await saveAutomations(kv, [webhookAutomation()]);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));

    await triggerAutomations(kv, "zernio-key", "post_published", basePayload);

    const list = await loadAutomations(kv);
    expect(list[0].runs).toBe(0);
  });
});

describe("triggerAutomations — repost action", () => {
  it("reposts to the target account, excluding the source, and records a run", async () => {
    const kv = fakeKV();
    await saveAutomations(kv, [repostAutomation({ repostAccountIds: ["acc-source", "acc-target"] })]);
    listAccountsMock.mockResolvedValue([
      { _id: "acc-source", platform: "instagram" },
      { _id: "acc-target", platform: "facebook" },
    ]);
    createPostRawMock.mockResolvedValue({ id: "post-2" });

    await triggerAutomations(kv, "zernio-key", "post_published", basePayload);

    expect(createPostRawMock).toHaveBeenCalledTimes(1);
    const [apiKey, body] = createPostRawMock.mock.calls[0];
    expect(apiKey).toBe("zernio-key");
    expect(body).toMatchObject({
      content: "Olá mundo",
      platforms: [{ platform: "facebook", accountId: "acc-target" }],
      publishNow: true,
    });

    const list = await loadAutomations(kv);
    expect(list[0].runs).toBe(1);
  });

  it("includes mediaItems, detecting video vs image from the URL", async () => {
    const kv = fakeKV();
    await saveAutomations(kv, [repostAutomation()]);
    listAccountsMock.mockResolvedValue([{ _id: "acc-target", platform: "facebook" }]);
    createPostRawMock.mockResolvedValue({ id: "post-3" });

    await triggerAutomations(kv, "zernio-key", "post_published", {
      ...basePayload,
      mediaUrls: ["https://cdn.example.com/photo.png", "https://cdn.example.com/clip.mp4"],
    });

    const [, body] = createPostRawMock.mock.calls[0];
    expect(body.mediaItems).toEqual([
      { url: "https://cdn.example.com/photo.png", type: "image" },
      { url: "https://cdn.example.com/clip.mp4", type: "video" },
    ]);
  });

  it("does nothing when every target account is also a source account (no real targets)", async () => {
    const kv = fakeKV();
    await saveAutomations(kv, [repostAutomation({ repostAccountIds: ["acc-source"] })]);

    await triggerAutomations(kv, "zernio-key", "post_published", basePayload);

    expect(listAccountsMock).not.toHaveBeenCalled();
    expect(createPostRawMock).not.toHaveBeenCalled();
    const list = await loadAutomations(kv);
    expect(list[0].runs).toBe(0);
  });

  it("does not record a run when the repost publish call throws", async () => {
    const kv = fakeKV();
    await saveAutomations(kv, [repostAutomation()]);
    listAccountsMock.mockResolvedValue([{ _id: "acc-target", platform: "facebook" }]);
    createPostRawMock.mockRejectedValue(new Error("Zernio rejeitou o post"));

    await triggerAutomations(kv, "zernio-key", "post_published", basePayload);

    const list = await loadAutomations(kv);
    expect(list[0].runs).toBe(0);
  });

  it("never calls the KV or Zernio when the automation isn't KV-backed (kv undefined)", async () => {
    await expect(triggerAutomations(undefined, "zernio-key", "post_published", basePayload)).resolves.toBeUndefined();
    expect(listAccountsMock).not.toHaveBeenCalled();
    expect(createPostRawMock).not.toHaveBeenCalled();
  });
});

describe("createAutomation / setAutomationActive / deleteAutomation", () => {
  it("creates a webhook automation with defaults (id, runs, last_run, is_active)", async () => {
    const kv = fakeKV();
    const item = await createAutomation(kv, {
      name: "Meu fluxo",
      trigger: "post_published",
      action: "webhook",
      webhookUrl: "https://n8n.example.com/webhook/x",
    });

    expect(item.id).toMatch(/^auto-/);
    expect(item.is_active).toBe(true);
    expect(item.runs).toBe(0);
    expect(item.last_run).toBeNull();
    expect(await loadAutomations(kv)).toEqual([item]);
  });

  it("rejects a webhook automation without a webhookUrl", async () => {
    const kv = fakeKV();
    await expect(
      createAutomation(kv, { name: "Sem URL", trigger: "post_published", action: "webhook" })
    ).rejects.toThrow(/webhookUrl/);
  });

  it("rejects a repost automation without repostAccountIds", async () => {
    const kv = fakeKV();
    await expect(
      createAutomation(kv, { name: "Sem contas", trigger: "post_published", action: "repost" })
    ).rejects.toThrow(/repostAccountIds/);
  });

  it("creates a repost automation and strips webhookUrl (action mismatch)", async () => {
    const kv = fakeKV();
    const item = await createAutomation(kv, {
      name: "Repost",
      trigger: "post_published",
      action: "repost",
      repostAccountIds: ["acc-1"],
      webhookUrl: "https://ignored.example.com",
    });
    expect(item.webhookUrl).toBeUndefined();
    expect(item.repostAccountIds).toEqual(["acc-1"]);
  });

  it("setAutomationActive toggles only the matching automation", async () => {
    const kv = fakeKV();
    const a = await createAutomation(kv, { name: "A", trigger: "post_published", action: "webhook", webhookUrl: "https://x.example.com" });
    const b = await createAutomation(kv, { name: "B", trigger: "post_published", action: "webhook", webhookUrl: "https://y.example.com" });

    const updated = await setAutomationActive(kv, a.id, false);

    expect(updated.find((x) => x.id === a.id)?.is_active).toBe(false);
    expect(updated.find((x) => x.id === b.id)?.is_active).toBe(true);
  });

  it("deleteAutomation removes only the matching automation", async () => {
    const kv = fakeKV();
    const a = await createAutomation(kv, { name: "A", trigger: "post_published", action: "webhook", webhookUrl: "https://x.example.com" });
    const b = await createAutomation(kv, { name: "B", trigger: "post_published", action: "webhook", webhookUrl: "https://y.example.com" });

    const remaining = await deleteAutomation(kv, a.id);

    expect(remaining.map((x) => x.id)).toEqual([b.id]);
    expect(await loadAutomations(kv)).toEqual([b]);
  });
});
