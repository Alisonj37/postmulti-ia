import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchFacebookAnalytics,
  fetchInstagramAnalytics,
  fetchLinkedInAnalytics,
  aggregateDirect,
  type DirectAccountAnalytics,
} from "../../cf-shared/directAnalytics";

/** Routes each mocked call by URL, so a test only states what it cares about. */
function mockFetchByUrl(routes: { match: string; ok?: boolean; status?: number; body: unknown }[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = String(input);
      const route = routes.find((r) => url.includes(r.match));
      if (!route) throw new Error(`rota não simulada: ${url}`);
      return {
        ok: route.ok ?? true,
        status: route.status ?? 200,
        json: async () => route.body,
      };
    })
  );
}

const fbAccount = { id: "m1", label: "Minha Página", pageId: "123", pageAccessToken: "tok" };

afterEach(() => vi.unstubAllGlobals());

describe("fetchFacebookAnalytics", () => {
  beforeEach(() => {
    mockFetchByUrl([
      { match: "/123/posts", body: { data: [
        { id: "p1", message: "Olá", created_time: "2026-07-20T10:00:00Z", permalink_url: "https://fb.com/p1",
          likes: { summary: { total_count: 10 } }, comments: { summary: { total_count: 3 } }, shares: { count: 2 } },
      ] } },
      { match: "/123/insights", body: { data: [
        { name: "page_impressions", values: [{ value: 500 }] },
        { name: "page_impressions_unique", values: [{ value: 300 }] },
      ] } },
      { match: "/123?", body: { followers_count: 1500, fan_count: 1400 } },
      { match: "graph.facebook.com/v21.0/123", body: { followers_count: 1500 } },
    ]);
  });

  it("reads engagement from the post edge, which needs no insights permission", async () => {
    const r = await fetchFacebookAnalytics(fbAccount, "2026-07-01T00:00:00Z");
    expect(r.posts).toHaveLength(1);
    expect(r.posts[0].likes).toBe(10);
    expect(r.posts[0].comments).toBe(3);
    expect(r.posts[0].shares).toBe(2);
    expect(r.posts[0].engagement).toBe(15);
    expect(r.error).toBeUndefined();
  });

  it("adds reach and impressions when insights are allowed", async () => {
    const r = await fetchFacebookAnalytics(fbAccount, "2026-07-01T00:00:00Z");
    expect(r.totals.views).toBe(500);
    expect(r.totals.reach).toBe(300);
  });
});

describe("fetchFacebookAnalytics — degradação", () => {
  it("keeps the engagement numbers when insights are denied", async () => {
    // The whole point of reading the post edge first: a missing read_insights
    // permission costs reach, not the entire card.
    mockFetchByUrl([
      { match: "/123/posts", body: { data: [
        { id: "p1", message: "x", created_time: "2026-07-20T10:00:00Z", likes: { summary: { total_count: 7 } }, comments: { summary: { total_count: 1 } } },
      ] } },
      { match: "/123/insights", ok: false, status: 403, body: { error: { message: "(#10) requires read_insights" } } },
      { match: "graph.facebook.com/v21.0/123", body: { followers_count: 9 } },
    ]);

    const r = await fetchFacebookAnalytics(fbAccount, "2026-07-01T00:00:00Z");

    expect(r.error).toBeUndefined();
    expect(r.totals.likes).toBe(7);
    expect(r.warning).toMatch(/read_insights/);
  });

  it("reports the Graph message when the posts call itself fails", async () => {
    mockFetchByUrl([
      { match: "/123/posts", ok: false, status: 400, body: { error: { message: "Token expirado" } } },
      { match: "graph.facebook.com/v21.0/123", body: { followers_count: 0 } },
    ]);
    const r = await fetchFacebookAnalytics(fbAccount, "2026-07-01T00:00:00Z");
    expect(r.error).toBe("Token expirado");
  });
});

describe("fetchInstagramAnalytics", () => {
  it("takes like_count and comments_count straight off the media edge", async () => {
    mockFetchByUrl([
      { match: "/ig1/media", body: { data: [
        { id: "m1", caption: "post", timestamp: "2026-07-21T00:00:00Z", permalink: "https://ig/p", like_count: 42, comments_count: 5 },
      ] } },
      { match: "graph.facebook.com/v21.0/ig1", body: { followers_count: 2000 } },
    ]);

    const r = await fetchInstagramAnalytics(
      { id: "m1", label: "IG", igUserId: "ig1", pageAccessToken: "tok" },
      "2026-07-01T00:00:00Z"
    );

    expect(r.platform).toBe("instagram");
    expect(r.followers).toBe(2000);
    expect(r.posts[0].likes).toBe(42);
    expect(r.totals.engagement).toBe(47);
  });
});

describe("fetchLinkedInAnalytics", () => {
  it("says plainly that personal profiles have no analytics API", async () => {
    // A LinkedIn limitation, not ours — showing zeros forever would be worse
    // than explaining why there is nothing to show.
    const r = await fetchLinkedInAnalytics({
      id: "l1", label: "Alison", accessToken: "t", authorUrn: "urn:li:person:ABC",
    });
    expect(r.error).toMatch(/Página de Empresa/i);
  });

  it("reads share statistics for a company page", async () => {
    mockFetchByUrl([
      { match: "organizationalEntityShareStatistics", body: { elements: [
        { totalShareStatistics: { likeCount: 12, commentCount: 4, shareCount: 2, impressionCount: 900, uniqueImpressionsCount: 700 } },
      ] } },
    ]);

    const r = await fetchLinkedInAnalytics({
      id: "l2", label: "Empresa", accessToken: "t", authorUrn: "urn:li:organization:99",
    });

    expect(r.error).toBeUndefined();
    expect(r.totals.likes).toBe(12);
    expect(r.totals.views).toBe(900);
    expect(r.totals.reach).toBe(700);
    expect(r.totals.engagement).toBe(18);
  });

  it("names the missing scope on a 403", async () => {
    mockFetchByUrl([
      { match: "organizationalEntityShareStatistics", ok: false, status: 403, body: { message: "Not enough permissions" } },
    ]);
    const r = await fetchLinkedInAnalytics({
      id: "l2", label: "Empresa", accessToken: "t", authorUrn: "urn:li:organization:99",
    });
    expect(r.error).toMatch(/r_organization_social/);
  });
});

describe("aggregateDirect", () => {
  const ok = (over: Partial<DirectAccountAnalytics>): DirectAccountAnalytics => ({
    source: "meta", platform: "facebook", accountId: "a", label: "A", followers: 100,
    totals: { posts: 2, likes: 10, comments: 2, shares: 1, views: 50, reach: 40, engagement: 13 },
    posts: [], ...over,
  });

  it("sums the accounts that worked", () => {
    const t = aggregateDirect([ok({}), ok({ accountId: "b" })]);
    expect(t.likes).toBe(20);
    expect(t.followers).toBe(200);
    expect(t.posts).toBe(4);
  });

  it("skips the failed ones instead of counting their zeros as real", () => {
    const t = aggregateDirect([ok({}), ok({ accountId: "b", error: "sem permissão" })]);
    expect(t.likes).toBe(10);
    expect(t.followers).toBe(100);
  });

  it("returns zeros for an empty list", () => {
    expect(aggregateDirect([]).engagement).toBe(0);
  });
});
