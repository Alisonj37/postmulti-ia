import { describe, it, expect } from "vitest";
import { checkMetaAccount, missingPermissions, summarize, type GraphFetch } from "../../cf-shared/metaTokenCheck";

const account = {
  id: "a1",
  label: "AliJean",
  pageId: "123",
  pageAccessToken: "TOK_FB",
  igUserId: "999",
};

/** Responde por trecho de URL; o que não casar volta como erro da Meta. */
function fakeGraph(rules: { match: string; body: Record<string, unknown>; ok?: boolean }[]): GraphFetch {
  return async (url: string) => {
    const rule = rules.find((r) => url.includes(r.match));
    if (!rule) {
      return { ok: false, status: 400, json: { error: { message: "(#100) permissão ausente", code: 100 } } };
    }
    return { ok: rule.ok !== false, status: rule.ok === false ? 400 : 200, json: rule.body };
  };
}

describe("checkMetaAccount", () => {
  it("marca o que funciona e o que não, com a mensagem da Meta", async () => {
    const r = await checkMetaAccount(account, fakeGraph([
      { match: "/123?fields=name", body: { name: "AliJean", fan_count: 93 } },
      { match: "/123/posts", body: { data: [] } },
      // insights falha: é o caso real do usuário
      { match: "/123/insights", ok: false, body: { error: { message: "(#100) The value must be a valid insights metric" } } },
      { match: "fields=tasks", body: { tasks: ["ANALYZE", "CREATE_CONTENT"] } },
      { match: "/999?fields=username", body: { username: "ali", followers_count: 205 } },
      { match: "/999/media", body: { data: [] } },
      { match: "/999/insights", ok: false, body: { error: { message: "requer instagram_manage_insights" } } },
      { match: "debug_token", body: { data: { scopes: ["pages_show_list", "pages_read_engagement"] } } },
    ]));

    const fbInsights = r.facebook.find((p) => p.id === "fb_insights")!;
    expect(fbInsights.ok).toBe(false);
    expect(fbInsights.detail).toContain("valid insights metric");
    expect(r.facebook.find((p) => p.id === "fb_posts")?.ok).toBe(true);
    expect(r.instagram.find((p) => p.id === "ig_media")?.ok).toBe(true);
    expect(r.scopes).toEqual(["pages_show_list", "pages_read_engagement"]);
  });

  it("deduz publicar a partir das tarefas do token, não de um palpite", async () => {
    const semPublicar = await checkMetaAccount(account, fakeGraph([
      { match: "fields=tasks", body: { tasks: ["ANALYZE"] } },
    ]));
    expect(semPublicar.facebook.find((p) => p.id === "fb_publish")?.ok).toBe(false);

    const comPublicar = await checkMetaAccount(account, fakeGraph([
      { match: "fields=tasks", body: { tasks: ["CREATE_CONTENT"] } },
    ]));
    expect(comPublicar.facebook.find((p) => p.id === "fb_publish")?.ok).toBe(true);
  });

  it("falha ao ler escopos não derruba o diagnóstico", async () => {
    // /debug_token exige token de app ou de admin; nem sempre é o guardado.
    const r = await checkMetaAccount(account, fakeGraph([
      { match: "/123?fields=name", body: { name: "X" } },
    ]));
    expect(r.scopeError).toBeTruthy();
    expect(r.facebook.length).toBeGreaterThan(0);
  });

  it("conta sem Instagram não gera sondagem de Instagram", async () => {
    const r = await checkMetaAccount({ ...account, igUserId: undefined }, fakeGraph([]));
    expect(r.instagram).toEqual([]);
  });
});

describe("missingPermissions", () => {
  it("nomeia as permissões a partir do que falhou de verdade", async () => {
    const r = await checkMetaAccount(account, fakeGraph([
      { match: "/123?fields=name", body: { name: "X" } },
      { match: "/123/posts", body: { data: [] } },
      { match: "fields=tasks", body: { tasks: ["CREATE_CONTENT"] } },
      { match: "/999?fields=username", body: { username: "y" } },
      { match: "/999/media", body: { data: [] } },
    ]));
    // Só os dois insights falharam.
    expect(missingPermissions(r).sort()).toEqual(["instagram_manage_insights", "read_insights"]);
  });
});

describe("summarize", () => {
  it("conta quantas capacidades passaram", async () => {
    const r = await checkMetaAccount(account, fakeGraph([{ match: "/123?fields=name", body: { name: "X" } }]));
    const s = summarize(r);
    expect(s.total).toBe(r.facebook.length + r.instagram.length);
    expect(s.ok).toBe(1);
    expect(s.failing.length).toBe(s.total - 1);
  });
});
