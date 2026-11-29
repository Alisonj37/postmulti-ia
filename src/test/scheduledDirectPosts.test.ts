import { describe, it, expect, vi, beforeEach } from "vitest";
import type { KVNamespace } from "../../cf-shared/kvStore";

const publishToMetaTargets = vi.fn();
const publishToLinkedIn = vi.fn();
const publishToYouTube = vi.fn();

vi.mock("../../cf-shared/metaGraph", () => ({
  publishToMetaTargets: (...a: unknown[]) => publishToMetaTargets(...a),
}));
vi.mock("../../cf-shared/linkedinApi", () => ({
  publishToLinkedIn: (...a: unknown[]) => publishToLinkedIn(...a),
}));
vi.mock("../../cf-shared/youtubeApi", () => ({
  publishToYouTube: (...a: unknown[]) => publishToYouTube(...a),
}));

const {
  enqueueScheduledDirectPost,
  listScheduledDirectPosts,
  cancelScheduledDirectPost,
  processDueScheduledPosts,
} = await import("../../cf-shared/scheduledDirectPosts");

function makeMemoryKv(initial: Record<string, unknown> = {}): KVNamespace {
  const store = new Map<string, string>(
    Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]),
  );
  return {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      store.delete(key);
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  publishToMetaTargets.mockResolvedValue({ results: { instagram: { id: "ig-post-1" } }, errors: {} });
  publishToLinkedIn.mockResolvedValue({ id: "li-post-1" });
  publishToYouTube.mockResolvedValue({ videoId: "yt-1", url: "https://youtu.be/yt-1" });
});

describe("scheduledDirectPosts", () => {
  it("recusa agendamento no passado e nunca enfileira", async () => {
    const kv = makeMemoryKv();
    const now = new Date("2026-11-28T15:00:00.000Z");

    await expect(
      enqueueScheduledDirectPost(
        kv,
        {
          platform: "linkedin",
          accountId: "li-1",
          message: "Post antigo",
          scheduledAt: "2026-11-28T14:59:00.000Z",
        },
        now,
      ),
    ).rejects.toThrow(/já passou/i);

    expect(await listScheduledDirectPosts(kv)).toHaveLength(0);
  });

  it("enfileira, lista ordenado por data e permite cancelar antes do disparo", async () => {
    const kv = makeMemoryKv();
    const now = new Date("2026-11-28T15:00:00.000Z");

    const later = await enqueueScheduledDirectPost(
      kv,
      {
        platform: "linkedin",
        accountId: "li-1",
        accountLabel: "Meu LinkedIn",
        message: "Depois",
        scheduledAt: "2026-11-28T19:00:00.000Z",
      },
      now,
    );
    const earlier = await enqueueScheduledDirectPost(
      kv,
      {
        platform: "meta",
        accountId: "m-1",
        accountLabel: "Minha Marca",
        targets: ["instagram"],
        postType: "story",
        message: "Antes",
        scheduledAt: "2026-11-28T17:00:00.000Z",
      },
      now,
    );

    const listed = await listScheduledDirectPosts(kv);
    expect(listed.map((i) => i.id)).toEqual([earlier.id, later.id]);

    const cancelled = await cancelScheduledDirectPost(kv, earlier.id);
    expect(cancelled.removed).toBe(true);
    expect(cancelled.items.map((i) => i.id)).toEqual([later.id]);
  });

  it("publica somente os itens vencidos (Meta e LinkedIn) e mantém os futuros pendentes", async () => {
    const kv = makeMemoryKv({
      meta_accounts: [
        {
          id: "m-1",
          label: "Loja Central",
          pageId: "p1",
          pageAccessToken: "tok-p1",
          igUserId: "ig1",
          igAccessToken: "tok-ig1",
        },
      ],
      linkedin_accounts: [
        {
          id: "li-1",
          label: "Perfil Executivo",
          accessToken: "tok-li1",
          authorUrn: "urn:li:person:1",
        },
      ],
    });

    const t0 = new Date("2026-11-28T15:00:00.000Z");
    await enqueueScheduledDirectPost(
      kv,
      {
        platform: "meta",
        accountId: "m-1",
        accountLabel: "Loja Central",
        targets: ["instagram"],
        postType: "feed",
        message: "Post IG vencido",
        mediaUrls: [{ url: "https://cdn.example/img.jpg", type: "image" }],
        scheduledAt: "2026-11-28T16:00:00.000Z",
      },
      t0,
    );
    await enqueueScheduledDirectPost(
      kv,
      {
        platform: "linkedin",
        accountId: "li-1",
        accountLabel: "Perfil Executivo",
        message: "Post LinkedIn vencido",
        scheduledAt: "2026-11-28T16:05:00.000Z",
      },
      t0,
    );
    await enqueueScheduledDirectPost(
      kv,
      {
        platform: "linkedin",
        accountId: "li-1",
        accountLabel: "Perfil Executivo",
        message: "Post LinkedIn futuro",
        scheduledAt: "2026-11-28T20:00:00.000Z",
      },
      t0,
    );

    // Antes do horário: nada dispara
    const earlyRun = await processDueScheduledPosts(kv, new Date("2026-11-28T15:30:00.000Z"));
    expect(earlyRun).toEqual({ processed: 0, failed: 0, remaining: 3 });
    expect(publishToMetaTargets).not.toHaveBeenCalled();
    expect(publishToLinkedIn).not.toHaveBeenCalled();

    // No horário: dispara IG e primeiro LinkedIn, mantém o das 20h pendente
    const dueRun = await processDueScheduledPosts(kv, new Date("2026-11-28T16:10:00.000Z"));
    expect(dueRun).toEqual({ processed: 2, failed: 0, remaining: 1 });
    expect(publishToMetaTargets).toHaveBeenCalledTimes(1);
    expect(publishToLinkedIn).toHaveBeenCalledTimes(1);

    const after = await listScheduledDirectPosts(kv);
    expect(after.filter((i) => i.status === "published")).toHaveLength(2);
    expect(after.filter((i) => i.status === "pending")).toHaveLength(1);
    expect(after.find((i) => i.status === "pending")?.message).toBe("Post LinkedIn futuro");
  });
});
