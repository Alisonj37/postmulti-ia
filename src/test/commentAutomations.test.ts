import { describe, it, expect, vi, beforeEach } from "vitest";
import type { KVNamespace } from "../../cf-shared/kvStore";

const sendInstagramDirectMessageMock = vi.fn();
const sendInstagramPrivateReplyMock = vi.fn();

vi.mock("../../cf-shared/metaGraph", () => ({
  sendInstagramDirectMessage: (...args: unknown[]) => sendInstagramDirectMessageMock(...args),
  sendInstagramPrivateReply: (...args: unknown[]) => sendInstagramPrivateReplyMock(...args),
}));

const {
  loadCommentRules,
  saveCommentRules,
  createCommentRule,
  setCommentRuleActive,
  deleteCommentRule,
  handleIncomingComment,
  processDueDms,
  ATRASO_MAXIMO_MIN,
} = await import("../../cf-shared/commentAutomations");
type CommentRule = Awaited<ReturnType<typeof loadCommentRules>>[number];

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

function rule(overrides: Partial<CommentRule> = {}): CommentRule {
  return {
    id: "r1",
    name: "Regra teste",
    metaAccountId: "meta-1",
    igUserId: "ig-123",
    keywords: ["quero"],
    matchType: "contains",
    delayMinutes: 0,
    dmMessage: "Aqui está o link!",
    is_active: true,
    runs: 0,
    last_run: null,
    ...overrides,
  };
}

async function seedMetaAccount(kv: KVNamespace, overrides: Record<string, unknown> = {}) {
  await kv.put(
    "meta_accounts",
    JSON.stringify([{ id: "meta-1", igUserId: "ig-123", pageAccessToken: "token-abc", ...overrides }])
  );
}

beforeEach(() => {
  sendInstagramDirectMessageMock.mockReset();
  sendInstagramPrivateReplyMock.mockReset();
  vi.useRealTimers();
});

describe("createCommentRule / setCommentRuleActive / deleteCommentRule", () => {
  it("creates a rule with defaults and normalizes keywords", async () => {
    const kv = fakeKV();
    const item = await createCommentRule(kv, {
      name: "  Minha regra  ",
      metaAccountId: "meta-1",
      igUserId: "ig-123",
      keywords: [" Quero ", "PREÇO"],
      dmMessage: "Oi!",
    });

    expect(item.id).toMatch(/^crule-/);
    expect(item.name).toBe("Minha regra");
    expect(item.keywords).toEqual(["quero", "preço"]);
    expect(item.matchType).toBe("contains");
    expect(item.delayMinutes).toBe(0);
    expect(item.is_active).toBe(true);
    expect(item.runs).toBe(0);
    expect(item.last_run).toBeNull();
    expect(await loadCommentRules(kv)).toEqual([item]);
  });

  it("rejects a rule without igUserId", async () => {
    const kv = fakeKV();
    await expect(
      createCommentRule(kv, { name: "Sem conta", metaAccountId: "", igUserId: "", keywords: ["a"], dmMessage: "oi" })
    ).rejects.toThrow(/igUserId/);
  });

  it("rejects a rule without keywords", async () => {
    const kv = fakeKV();
    await expect(
      createCommentRule(kv, { name: "Sem palavra", metaAccountId: "meta-1", igUserId: "ig-123", keywords: [], dmMessage: "oi" })
    ).rejects.toThrow(/keywords/);
  });

  it("rejects a rule without dmMessage", async () => {
    const kv = fakeKV();
    await expect(
      createCommentRule(kv, { name: "Sem msg", metaAccountId: "meta-1", igUserId: "ig-123", keywords: ["a"], dmMessage: "" })
    ).rejects.toThrow(/dmMessage/);
  });

  it("setCommentRuleActive toggles only the matching rule", async () => {
    const kv = fakeKV();
    const a = await createCommentRule(kv, { name: "A", metaAccountId: "m1", igUserId: "ig-1", keywords: ["a"], dmMessage: "x" });
    const b = await createCommentRule(kv, { name: "B", metaAccountId: "m2", igUserId: "ig-2", keywords: ["b"], dmMessage: "y" });

    const updated = await setCommentRuleActive(kv, a.id, false);

    expect(updated.find((r) => r.id === a.id)?.is_active).toBe(false);
    expect(updated.find((r) => r.id === b.id)?.is_active).toBe(true);
  });

  it("deleteCommentRule removes only the matching rule", async () => {
    const kv = fakeKV();
    const a = await createCommentRule(kv, { name: "A", metaAccountId: "m1", igUserId: "ig-1", keywords: ["a"], dmMessage: "x" });
    const b = await createCommentRule(kv, { name: "B", metaAccountId: "m2", igUserId: "ig-2", keywords: ["b"], dmMessage: "y" });

    const remaining = await deleteCommentRule(kv, a.id);

    expect(remaining.map((r) => r.id)).toEqual([b.id]);
    expect(await loadCommentRules(kv)).toEqual([b]);
  });
});

describe("handleIncomingComment", () => {
  it("responde em privado AO COMENTÁRIO quando o atraso é 0 e a palavra casa", async () => {
    // Este teste já exigiu a DM endereçada à PESSOA ("user-9"). Era o
    // defeito: a Meta só aceita isso dentro de 24h depois de a pessoa ter
    // escrito para a conta, e quem só comentou quase nunca escreveu. A
    // Resposta Privada vai pelo id do comentário.
    const kv = fakeKV();
    await saveCommentRules(kv, [rule()]);
    await seedMetaAccount(kv);
    sendInstagramPrivateReplyMock.mockResolvedValue({});

    await handleIncomingComment(kv, { igUserId: "ig-123", commentId: "c1", commentText: "eu quero saber mais", commenterId: "user-9" });

    expect(sendInstagramPrivateReplyMock).toHaveBeenCalledWith("ig-123", "c1", "Aqui está o link!", "token-abc");
    expect(sendInstagramDirectMessageMock).not.toHaveBeenCalled();
    const rules = await loadCommentRules(kv);
    expect(rules[0].runs).toBe(1);
    expect(rules[0].last_run).not.toBeNull();
  });

  it("does not send when the comment doesn't match any keyword", async () => {
    const kv = fakeKV();
    await saveCommentRules(kv, [rule()]);
    await seedMetaAccount(kv);

    await handleIncomingComment(kv, { igUserId: "ig-123", commentId: "c1", commentText: "bom dia", commenterId: "user-9" });

    expect(sendInstagramDirectMessageMock).not.toHaveBeenCalled();
    expect((await loadCommentRules(kv))[0].runs).toBe(0);
  });

  it("ignores comments for a different Instagram account", async () => {
    const kv = fakeKV();
    await saveCommentRules(kv, [rule({ igUserId: "ig-123" })]);
    await seedMetaAccount(kv);

    await handleIncomingComment(kv, { igUserId: "ig-999", commentId: "c1", commentText: "eu quero", commenterId: "user-9" });

    expect(sendInstagramDirectMessageMock).not.toHaveBeenCalled();
  });

  it("skips inactive rules", async () => {
    const kv = fakeKV();
    await saveCommentRules(kv, [rule({ is_active: false })]);
    await seedMetaAccount(kv);

    await handleIncomingComment(kv, { igUserId: "ig-123", commentId: "c1", commentText: "eu quero", commenterId: "user-9" });

    expect(sendInstagramDirectMessageMock).not.toHaveBeenCalled();
  });

  it("requires an exact match when matchType is 'exact'", async () => {
    const kv = fakeKV();
    await saveCommentRules(kv, [rule({ matchType: "exact", keywords: ["quero"] })]);
    await seedMetaAccount(kv);
    sendInstagramPrivateReplyMock.mockResolvedValue({});

    await handleIncomingComment(kv, { igUserId: "ig-123", commentId: "c1", commentText: "eu quero saber mais", commenterId: "user-9" });
    expect(sendInstagramPrivateReplyMock).not.toHaveBeenCalled();

    await handleIncomingComment(kv, { igUserId: "ig-123", commentId: "c2", commentText: "Quero", commenterId: "user-9" });
    expect(sendInstagramPrivateReplyMock).toHaveBeenCalledTimes(1);
  });

  it("queues a delayed DM instead of sending it right away", async () => {
    const kv = fakeKV();
    await saveCommentRules(kv, [rule({ delayMinutes: 30 })]);
    await seedMetaAccount(kv);

    await handleIncomingComment(kv, { igUserId: "ig-123", commentId: "c1", commentText: "eu quero", commenterId: "user-9" });

    expect(sendInstagramDirectMessageMock).not.toHaveBeenCalled();
    const pending = JSON.parse((await kv.get("pending_dms"))!);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ ruleId: "r1", igUserId: "ig-123", recipientId: "user-9", message: "Aqui está o link!" });
    expect(new Date(pending[0].runAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("does nothing when kv is undefined", async () => {
    await expect(
      handleIncomingComment(undefined, { igUserId: "ig-123", commentId: "c1", commentText: "eu quero", commenterId: "user-9" })
    ).resolves.toBeUndefined();
    expect(sendInstagramDirectMessageMock).not.toHaveBeenCalled();
  });
});

describe("processDueDms", () => {
  it("sends only items whose runAt has passed, leaving the rest queued", async () => {
    const kv = fakeKV();
    await saveCommentRules(kv, [rule({ id: "r1" }), rule({ id: "r2" })]);
    await seedMetaAccount(kv);
    await kv.put(
      "pending_dms",
      JSON.stringify([
        { id: "dm-1", ruleId: "r1", igUserId: "ig-123", recipientId: "user-1", message: "msg1", runAt: new Date(Date.now() - 60_000).toISOString(), createdAt: new Date().toISOString() },
        { id: "dm-2", ruleId: "r2", igUserId: "ig-123", recipientId: "user-2", message: "msg2", runAt: new Date(Date.now() + 60_000).toISOString(), createdAt: new Date().toISOString() },
      ])
    );
    sendInstagramDirectMessageMock.mockResolvedValue({});

    const result = await processDueDms(kv);

    expect(result).toEqual({ processed: 1, remaining: 1 });
    expect(sendInstagramDirectMessageMock).toHaveBeenCalledWith("ig-123", "user-1", "msg1", "token-abc");
    const remaining = JSON.parse((await kv.get("pending_dms"))!);
    expect(remaining.map((p: { id: string }) => p.id)).toEqual(["dm-2"]);
    const rules = await loadCommentRules(kv);
    expect(rules.find((r) => r.id === "r1")?.runs).toBe(1);
    expect(rules.find((r) => r.id === "r2")?.runs).toBe(0);
  });

  it("does nothing when nothing is due", async () => {
    const kv = fakeKV();
    await kv.put(
      "pending_dms",
      JSON.stringify([{ id: "dm-1", ruleId: "r1", igUserId: "ig-123", recipientId: "user-1", message: "msg1", runAt: new Date(Date.now() + 60_000).toISOString(), createdAt: new Date().toISOString() }])
    );

    const result = await processDueDms(kv);

    expect(result).toEqual({ processed: 0, remaining: 1 });
    expect(sendInstagramDirectMessageMock).not.toHaveBeenCalled();
  });

  it("drops a due item that fails to send instead of retrying forever", async () => {
    const kv = fakeKV();
    await saveCommentRules(kv, [rule({ id: "r1" })]);
    await seedMetaAccount(kv);
    await kv.put(
      "pending_dms",
      JSON.stringify([{ id: "dm-1", ruleId: "r1", igUserId: "ig-123", recipientId: "user-1", message: "msg1", runAt: new Date(Date.now() - 1000).toISOString(), createdAt: new Date().toISOString() }])
    );
    sendInstagramDirectMessageMock.mockRejectedValue(new Error("Graph API erro"));

    const result = await processDueDms(kv);

    expect(result).toEqual({ processed: 1, remaining: 0 });
    expect((await loadCommentRules(kv))[0].runs).toBe(0);
  });

  it("returns zero when kv is undefined", async () => {
    await expect(processDueDms(undefined)).resolves.toEqual({ processed: 0, remaining: 0 });
  });
});

describe("o que a Resposta Privada exige", () => {
  it("a DM com atraso guarda o comentário e sai como Resposta Privada", async () => {
    const kv = fakeKV();
    await saveCommentRules(kv, [rule({ delayMinutes: 30 })]);
    await seedMetaAccount(kv);
    sendInstagramPrivateReplyMock.mockResolvedValue({});

    await handleIncomingComment(kv, { igUserId: "ig-123", commentId: "c7", commentText: "quero", commenterId: "user-9" });
    const fila = JSON.parse((await kv.get("pending_dms"))!);
    expect(fila[0].commentId).toBe("c7");

    fila[0].runAt = new Date(Date.now() - 1000).toISOString();
    await kv.put("pending_dms", JSON.stringify(fila));
    await processDueDms(kv);

    expect(sendInstagramPrivateReplyMock).toHaveBeenCalledWith("ig-123", "c7", "Aqui está o link!", "token-abc");
    expect(sendInstagramDirectMessageMock).not.toHaveBeenCalled();
  });

  it("o mesmo comentário reentregue pela Meta não gera segunda DM", async () => {
    // A Meta reentrega o evento quando não recebe o "ok" a tempo, e só aceita
    // UMA Resposta Privada por comentário.
    const kv = fakeKV();
    await saveCommentRules(kv, [rule()]);
    await seedMetaAccount(kv);
    sendInstagramPrivateReplyMock.mockResolvedValue({});

    const evento = { igUserId: "ig-123", commentId: "c1", commentText: "quero", commenterId: "user-9" };
    await handleIncomingComment(kv, evento);
    await handleIncomingComment(kv, evento);

    expect(sendInstagramPrivateReplyMock).toHaveBeenCalledTimes(1);
  });

  it("comentários diferentes da mesma pessoa recebem cada um a sua", async () => {
    const kv = fakeKV();
    await saveCommentRules(kv, [rule()]);
    await seedMetaAccount(kv);
    sendInstagramPrivateReplyMock.mockResolvedValue({});

    await handleIncomingComment(kv, { igUserId: "ig-123", commentId: "c1", commentText: "quero", commenterId: "user-9" });
    await handleIncomingComment(kv, { igUserId: "ig-123", commentId: "c2", commentText: "quero", commenterId: "user-9" });

    expect(sendInstagramPrivateReplyMock).toHaveBeenCalledTimes(2);
  });

  it("a própria conta comentando não dispara DM contra ela mesma", async () => {
    // O dono responde "o link está na DM" embaixo do post: a palavra casa.
    const kv = fakeKV();
    await saveCommentRules(kv, [rule({ keywords: ["link"] })]);
    await seedMetaAccount(kv);

    await handleIncomingComment(kv, { igUserId: "ig-123", commentId: "c1", commentText: "o link está na DM", commenterId: "ig-123" });

    expect(sendInstagramPrivateReplyMock).not.toHaveBeenCalled();
    expect(sendInstagramDirectMessageMock).not.toHaveBeenCalled();
  });

  it("o atraso não passa de 6 dias — a Meta recusa Resposta Privada depois de 7", async () => {
    const kv = fakeKV();
    const criada = await createCommentRule(kv, {
      name: "longa",
      metaAccountId: "meta-1",
      igUserId: "ig-123",
      keywords: ["quero"],
      dmMessage: "oi",
      delayMinutes: 30 * 24 * 60,
    });
    expect(criada.delayMinutes).toBe(ATRASO_MAXIMO_MIN);
    expect(ATRASO_MAXIMO_MIN).toBeLessThan(7 * 24 * 60);
  });

  it("item antigo da fila, sem comentário, ainda sai pelo caminho de antes", async () => {
    // Enfileirado antes desta versão: não há comment_id para usar.
    const kv = fakeKV();
    await saveCommentRules(kv, [rule()]);
    await seedMetaAccount(kv);
    await kv.put("pending_dms", JSON.stringify([
      { id: "dm-1", ruleId: "r1", igUserId: "ig-123", recipientId: "user-1", message: "m", runAt: new Date(Date.now() - 1000).toISOString(), createdAt: new Date().toISOString() },
    ]));
    sendInstagramDirectMessageMock.mockResolvedValue({});

    await processDueDms(kv);

    expect(sendInstagramDirectMessageMock).toHaveBeenCalledWith("ig-123", "user-1", "m", "token-abc");
    expect(sendInstagramPrivateReplyMock).not.toHaveBeenCalled();
  });
});
