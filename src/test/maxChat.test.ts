import { describe, it, expect } from "vitest";
import {
  MAX_CONVERSATIONS,
  conversationKey,
  newConversation,
  summarize,
  titleFrom,
  toApiMessages,
  trimMessages,
  upsertSummary,
  type MaxConversationSummary,
  type MaxMessage,
} from "../../cf-shared/maxChat";

const msg = (role: MaxMessage["role"], content: string, extra: Partial<MaxMessage> = {}): MaxMessage => ({
  role,
  content,
  ...extra,
});

describe("conversationKey", () => {
  it("dá uma chave própria a cada conversa", () => {
    // É isso que deixa dois chats trabalharem ao mesmo tempo sem um apagar o
    // outro: eles nunca escrevem no mesmo lugar do KV.
    expect(conversationKey("a")).not.toBe(conversationKey("b"));
    expect(conversationKey("a")).toContain("a");
  });
});

describe("titleFrom", () => {
  it("usa o pedido do usuário como título", () => {
    expect(titleFrom("publica o artigo de fones no meu site")).toBe("publica o artigo de fones no meu site");
  });

  it("corta pedido longo sem estourar a barra lateral", () => {
    const t = titleFrom("a".repeat(200));
    expect(t.length).toBeLessThanOrEqual(48);
    expect(t.endsWith("…")).toBe(true);
  });

  it("texto vazio não vira título em branco", () => {
    expect(titleFrom("   ")).toBe("Nova conversa");
  });
});

describe("trimMessages", () => {
  it("mantém as mensagens recentes quando passa do teto", () => {
    const messages = Array.from({ length: 10 }, (_, i) => msg("user", `m${i}`));
    const r = trimMessages(messages, 4);
    expect(r).toHaveLength(4);
    expect(r[r.length - 1].content).toBe("m9");
  });

  it("não mexe em conversa dentro do teto", () => {
    const messages = [msg("user", "oi"), msg("assistant", "olá")];
    expect(trimMessages(messages, 10)).toBe(messages);
  });

  it("descarta resultado de ferramenta que ficou sem a chamada de origem", () => {
    // A API recusa o pedido INTEIRO quando uma mensagem "tool" aparece sem o
    // tool_calls que a pediu. Se o corte cair no meio de um par, a conversa
    // inteira pararia de funcionar — e o sintoma seria "o Max travou".
    const messages = [
      msg("assistant", "", { toolCalls: [{ id: "1", name: "list_sites", arguments: "{}" }] }),
      msg("tool", "{}", { toolCallId: "1", name: "list_sites" }),
      msg("tool", "{}", { toolCallId: "2", name: "list_accounts" }),
      msg("assistant", "pronto"),
    ];
    const r = trimMessages(messages, 3);
    expect(r.every((m) => m.role !== "tool")).toBe(true);
    expect(r[0].content).toBe("pronto");
  });
});

describe("upsertSummary", () => {
  const sum = (id: string, updatedAt: string): MaxConversationSummary => ({
    id,
    title: id,
    updatedAt,
    status: "idle",
  });

  it("atualiza no lugar em vez de duplicar a conversa na lista", () => {
    const index = [sum("a", "2026-01-01T00:00:00.000Z")];
    const r = upsertSummary(index, { ...sum("a", "2026-01-02T00:00:00.000Z"), status: "running" });
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe("running");
  });

  it("põe a conversa mexida mais recentemente no topo", () => {
    const index = [sum("a", "2026-01-03T00:00:00.000Z"), sum("b", "2026-01-01T00:00:00.000Z")];
    const r = upsertSummary(index, sum("b", "2026-01-04T00:00:00.000Z"));
    expect(r[0].id).toBe("b");
  });

  it("não deixa o índice crescer sem fim", () => {
    const index = Array.from({ length: MAX_CONVERSATIONS + 10 }, (_, i) =>
      sum(`c${i}`, new Date(2026, 0, 1, 0, i).toISOString()),
    );
    expect(upsertSummary(index, sum("novo", "2026-06-01T00:00:00.000Z"))).toHaveLength(MAX_CONVERSATIONS);
  });
});

describe("toApiMessages", () => {
  it("traduz o pedido de ferramenta para o formato da API", () => {
    const [m] = toApiMessages([
      msg("assistant", "", { toolCalls: [{ id: "call_1", name: "list_sites", arguments: '{"a":1}' }] }),
    ]);
    expect(m.tool_calls).toEqual([
      { id: "call_1", type: "function", function: { name: "list_sites", arguments: '{"a":1}' } },
    ]);
    // content vazio precisa virar null: a API rejeita string vazia junto de
    // tool_calls.
    expect(m.content).toBeNull();
  });

  it("traduz o resultado da ferramenta com o id da chamada", () => {
    const [m] = toApiMessages([msg("tool", "{\"ok\":true}", { toolCallId: "call_1", name: "list_sites" })]);
    expect(m).toEqual({ role: "tool", content: '{"ok":true}', tool_call_id: "call_1", name: "list_sites" });
  });

  it("mensagem comum passa sem enfeite", () => {
    expect(toApiMessages([msg("user", "oi")])).toEqual([{ role: "user", content: "oi" }]);
  });
});

describe("newConversation / summarize", () => {
  it("nasce parada e sem mensagens", () => {
    const c = newConversation("x");
    expect(c.status).toBe("idle");
    expect(c.messages).toHaveLength(0);
  });

  it("o resumo não carrega as mensagens — elas são o volume", () => {
    const c = newConversation("x");
    c.messages.push(msg("user", "a".repeat(5000)));
    expect(JSON.stringify(summarize(c)).length).toBeLessThan(200);
  });
});
