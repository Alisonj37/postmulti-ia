import { describe, it, expect, vi, beforeEach } from "vitest";
import type { KVNamespace } from "../../cf-shared/kvStore";

const listAccountsMock = vi.fn();
const createPostRawMock = vi.fn();

vi.mock("../../cf-shared/zernio", () => ({
  listAccounts: (...args: unknown[]) => listAccountsMock(...args),
  createPostRaw: (...args: unknown[]) => createPostRawMock(...args),
}));

const { triggerAutomations, loadAutomations, saveAutomations } = await import("../../cf-shared/automations");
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
