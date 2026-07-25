import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { KVNamespace } from "../../cf-shared/kvStore";

const triggerAutomationsMock = vi.fn();
vi.mock("../../cf-shared/automations", () => ({
  triggerAutomations: (...args: unknown[]) => triggerAutomationsMock(...args),
}));

const { watchInstagramAccounts, mediaUrlOf, SEEN_MEDIA_KEY } = await import("../../cf-shared/instagramWatcher");
const { rememberOwnPost } = await import("../../cf-shared/ownPostsMemory");

const fetchMock = vi.fn();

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

function kvWithAccount(extra: Record<string, string> = {}) {
  return fakeKV({
    meta_accounts: JSON.stringify([{ id: "m1", label: "Minha conta", igUserId: "ig-1", pageAccessToken: "tok" }]),
    ...extra,
  });
}

function mediaRes(items: { id: string; caption?: string; media_url?: string; thumbnail_url?: string }[]) {
  return { ok: true, status: 200, json: async () => ({ data: items }) };
}

async function readSeen(kv: KVNamespace) {
  return JSON.parse((await kv.get(SEEN_MEDIA_KEY)) || "[]");
}

beforeEach(() => {
  triggerAutomationsMock.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mediaUrlOf", () => {
  it("prefers media_url and falls back to the thumbnail (carousels have no media_url)", () => {
    expect(mediaUrlOf({ id: "1", media_url: "a.mp4", thumbnail_url: "t.jpg" })).toBe("a.mp4");
    expect(mediaUrlOf({ id: "2", thumbnail_url: "t.jpg" })).toBe("t.jpg");
    expect(mediaUrlOf({ id: "3" })).toBeUndefined();
  });
});

describe("watchInstagramAccounts", () => {
  it("seeds a baseline on the first run WITHOUT reposting the existing feed", async () => {
    const kv = kvWithAccount();
    fetchMock.mockResolvedValueOnce(mediaRes([{ id: "p1" }, { id: "p2" }, { id: "p3" }]));

    const result = await watchInstagramAccounts(kv, "zkey");

    expect(result).toMatchObject({ accountsChecked: 1, seeded: 1, detected: 0 });
    expect(triggerAutomationsMock).not.toHaveBeenCalled();
    const seen = await readSeen(kv);
    expect(seen[0].ids).toEqual(["p1", "p2", "p3"]);
    expect(seen[0].seededAt).toBeTruthy();
  });

  it("fires the trigger for a post that appears after the baseline", async () => {
    const kv = kvWithAccount({
      [SEEN_MEDIA_KEY]: JSON.stringify([{ igUserId: "ig-1", ids: ["p1"], seededAt: "2026-07-01T00:00:00Z" }]),
    });
    fetchMock.mockResolvedValueOnce(
      mediaRes([{ id: "p2", caption: "novo post", media_url: "https://cdn/v.mp4" }, { id: "p1" }])
    );

    const result = await watchInstagramAccounts(kv, "zkey");

    expect(result.detected).toBe(1);
    expect(triggerAutomationsMock).toHaveBeenCalledTimes(1);
    const [, apiKey, event, data] = triggerAutomationsMock.mock.calls[0];
    expect(apiKey).toBe("zkey");
    expect(event).toBe("instagram_post_detected");
    expect(data).toMatchObject({
      content: "novo post",
      sourceAccountIds: ["ig-1"],
      mediaUrls: ["https://cdn/v.mp4"],
    });
  });

  it("does not fire twice for the same post across runs", async () => {
    const kv = kvWithAccount({
      [SEEN_MEDIA_KEY]: JSON.stringify([{ igUserId: "ig-1", ids: ["p1"], seededAt: "2026-07-01T00:00:00Z" }]),
    });
    fetchMock.mockResolvedValue(mediaRes([{ id: "p2", caption: "novo" }, { id: "p1" }]));

    await watchInstagramAccounts(kv, "zkey");
    await watchInstagramAccounts(kv, "zkey");

    expect(triggerAutomationsMock).toHaveBeenCalledTimes(1);
  });

  it("skips a post the app itself published, so it isn't reposted twice", async () => {
    const kv = kvWithAccount({
      [SEEN_MEDIA_KEY]: JSON.stringify([{ igUserId: "ig-1", ids: [], seededAt: "2026-07-01T00:00:00Z" }]),
    });
    await rememberOwnPost(kv, "Publicado pelo app");
    fetchMock.mockResolvedValueOnce(mediaRes([{ id: "p9", caption: "  PUBLICADO   pelo app  " }]));

    const result = await watchInstagramAccounts(kv, "zkey");

    expect(result.skippedOwn).toBe(1);
    expect(result.detected).toBe(0);
    expect(triggerAutomationsMock).not.toHaveBeenCalled();
    // Still remembered, so it won't be re-evaluated next tick.
    expect((await readSeen(kv))[0].ids).toContain("p9");
  });

  it("reposts a burst oldest-first, matching the order they were published", async () => {
    const kv = kvWithAccount({
      [SEEN_MEDIA_KEY]: JSON.stringify([{ igUserId: "ig-1", ids: ["old"], seededAt: "2026-07-01T00:00:00Z" }]),
    });
    // Instagram returns newest first.
    fetchMock.mockResolvedValueOnce(
      mediaRes([{ id: "c", caption: "terceiro" }, { id: "b", caption: "segundo" }, { id: "a", caption: "primeiro" }, { id: "old" }])
    );

    await watchInstagramAccounts(kv, "zkey");

    expect(triggerAutomationsMock.mock.calls.map((c) => c[3].content)).toEqual([
      "primeiro",
      "segundo",
      "terceiro",
    ]);
  });

  it("keeps going when one account's feed can't be read", async () => {
    const kv = fakeKV({
      meta_accounts: JSON.stringify([
        { id: "m1", label: "Quebrada", igUserId: "ig-bad", pageAccessToken: "tok" },
        { id: "m2", label: "Boa", igUserId: "ig-2", pageAccessToken: "tok" },
      ]),
      [SEEN_MEDIA_KEY]: JSON.stringify([
        { igUserId: "ig-bad", ids: [], seededAt: "2026-07-01T00:00:00Z" },
        { igUserId: "ig-2", ids: [], seededAt: "2026-07-01T00:00:00Z" },
      ]),
    });
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { message: "token expirado" } }) })
      .mockResolvedValueOnce(mediaRes([{ id: "x", caption: "da conta boa" }]));

    const result = await watchInstagramAccounts(kv, "zkey");

    expect(result.accountsChecked).toBe(2);
    expect(result.detected).toBe(1);
  });

  it("ignores accounts without an Instagram id or token", async () => {
    const kv = fakeKV({
      meta_accounts: JSON.stringify([{ id: "m1", label: "Só Facebook", pageAccessToken: "tok" }]),
    });

    const result = await watchInstagramAccounts(kv, "zkey");

    expect(result.accountsChecked).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does nothing without a KV", async () => {
    const result = await watchInstagramAccounts(undefined, "zkey");
    expect(result).toMatchObject({ accountsChecked: 0, detected: 0 });
  });
});
