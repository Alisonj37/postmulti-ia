import { describe, it, expect } from "vitest";
import { directToAnalyticsShape, hasNumbers, pickAnalytics } from "../services/mergedAnalytics";
import type { DirectAnalyticsResponse } from "../services/directAnalyticsService";

const direct: DirectAnalyticsResponse = {
  accounts: [
    {
      source: "meta", platform: "facebook", accountId: "a1", label: "AliJean", followers: 93,
      totals: { posts: 2, likes: 4, comments: 1, shares: 0, views: 0, reach: 0, engagement: 5 },
      posts: [
        { id: "p1", content: "um", publishedAt: "2026-07-28T10:00:00Z", likes: 3, comments: 1, shares: 0, views: 0, reach: 0, engagement: 4 },
        { id: "p2", content: "dois", publishedAt: "2026-07-29T10:00:00Z", likes: 1, comments: 0, shares: 0, views: 0, reach: 0, engagement: 1 },
      ],
    },
    {
      source: "meta", platform: "instagram", accountId: "a2", label: "AliJean IG", followers: 205,
      totals: { posts: 1, likes: 5, comments: 0, shares: 0, views: 12, reach: 8, engagement: 5 },
      posts: [
        { id: "p3", content: "três", publishedAt: "2026-07-28T12:00:00Z", likes: 5, comments: 0, shares: 0, views: 12, reach: 8, engagement: 5 },
      ],
    },
  ],
  totals: null,
};

describe("hasNumbers", () => {
  it("zero em tudo não conta como dado", () => {
    // É exatamente o que a Zernio devolve quando responde 402.
    expect(hasNumbers({ impressions: 0, reach: 0, engagement: 0, followers: 0, totalPosts: 0 })).toBe(false);
  });
  it("um número qualquer já conta", () => {
    expect(hasNumbers({ followers: 549 })).toBe(true);
  });
  it("ausente não conta", () => {
    expect(hasNumbers(undefined)).toBe(false);
  });
  it("totalPosts sozinho não conta — ter posts não é ter métrica", () => {
    // Era o bug real por trás do Dashboard/Analytics zerados: quando a
    // Zernio cai no fallback do endpoint /posts, ela devolve uma contagem
    // real de posts mas nenhuma métrica. Antes isso bastava para
    // pickAnalytics escolher a Zernio (zerada) e nunca cair para as contas
    // diretas, que tinham os números de verdade.
    expect(hasNumbers({ impressions: 0, reach: 0, engagement: 0, followers: 0, totalPosts: 46 })).toBe(false);
  });
});

describe("directToAnalyticsShape", () => {
  const shape = directToAnalyticsShape(direct);

  it("soma seguidores e engajamento de todas as contas", () => {
    expect(shape.totals.followers).toBe(298);
    expect(shape.totals.engagement).toBe(10);
    expect(shape.totals.totalPosts).toBe(3);
    expect(shape.totals.likes).toBe(9);
  });

  it("separa por rede", () => {
    expect(shape.platforms.facebook.followers).toBe(93);
    expect(shape.platforms.instagram.followers).toBe(205);
  });

  it("cada rede carrega o próprio nome, posts e série diária — não só os totais", () => {
    // Faltar isso quebrava a aba de uma rede específica em Analytics.tsx:
    // activeData.daily.length lançava em cima de undefined.
    const fb = shape.platforms.facebook;
    expect(fb.platform).toBe("facebook");
    expect(fb.accountName).toBe("AliJean");
    expect(fb.posts).toHaveLength(2);
    expect(fb.daily.map((d) => d.date)).toEqual(["2026-07-28", "2026-07-29"]);
  });

  it("cada post carrega likes/comments/shares/impressions/engagementRate", () => {
    // A tabela de melhores posts chama formatNumber(post.likes) sem checar se
    // existe — undefined aí lança TypeError e derruba a página inteira, já
    // que não há error boundary na aplicação.
    const p3 = shape.topPosts.find((p) => p.id === "p3")!;
    expect(p3.likes).toBe(5);
    expect(p3.comments).toBe(0);
    expect(p3.impressions).toBe(12);
    expect(p3.engagementRate).toBeCloseTo((5 / 8) * 100);
  });

  it("monta a série diária a partir dos posts, em ordem", () => {
    expect(shape.daily.map((d) => d.date)).toEqual(["2026-07-28", "2026-07-29"]);
    // 28/07 tem um post do Facebook (4) e um do Instagram (5).
    expect(shape.daily[0].engagement).toBe(9);
  });

  it("ordena os melhores posts por engajamento", () => {
    expect(shape.topPosts[0].id).toBe("p3");
    expect(shape.topPosts[0].platform).toBe("instagram");
  });

  it("não quebra com resposta vazia", () => {
    const empty = directToAnalyticsShape({ accounts: [], totals: null });
    expect(empty.totals.followers).toBe(0);
    expect(empty.daily).toEqual([]);
  });
});

describe("pickAnalytics", () => {
  it("usa as contas diretas quando a Zernio vem zerada", () => {
    const r = pickAnalytics({ impressions: 0, reach: 0, engagement: 0, followers: 0 }, direct);
    expect(r.source).toBe("direct");
    expect(r.fallback?.totals.followers).toBe(298);
  });

  it("respeita a Zernio quando ela tem números — somar dobraria a mesma rede", () => {
    const r = pickAnalytics({ impressions: 100, reach: 50, engagement: 10, followers: 0 }, direct);
    expect(r.source).toBe("zernio");
    expect(r.fallback).toBeNull();
  });

  it("sem nenhuma fonte com dados, diz que não há", () => {
    expect(pickAnalytics(undefined, null).source).toBe("none");
    expect(pickAnalytics(undefined, { accounts: [], totals: null }).source).toBe("none");
  });

  it("cai para as contas diretas mesmo quando a Zernio devolveu posts sem métrica", () => {
    // O caso real do Dashboard/Analytics em produção: a Zernio devolve
    // totalPosts > 0 (veio do fallback /posts) mas impressions/reach/
    // engagement/followers zerados — e as contas diretas tinham os números
    // de verdade (549 seguidores, 268 visualizações). Antes isso ficava
    // preso na Zernio zerada.
    const r = pickAnalytics(
      { impressions: 0, reach: 0, engagement: 0, followers: 0, totalPosts: 46 },
      direct,
    );
    expect(r.source).toBe("direct");
    expect(r.fallback?.totals.followers).toBe(298);
  });
});
