import { describe, it, expect } from "vitest";
import {
  EVENTS_LIMIT,
  addEvent,
  articlesWithoutClicks,
  buildTrackingScript,
  sanitizeEvent,
  summarize,
  type ReviewEvent,
} from "../../cf-shared/reviewEvents";
import { assembleArticleHtml, type GeneratedContent } from "../../cf-shared/contentStudio";

const NOW = new Date("2026-08-09T12:00:00.000Z");

function evt(over: Partial<ReviewEvent> = {}): ReviewEvent {
  return { type: "click", siteId: "s1", slug: "fone-xyz", at: NOW.toISOString(), ...over };
}

describe("sanitizeEvent", () => {
  it("aceita o essencial e carimba a data no servidor", () => {
    // Relógio de visitante erra — e às vezes de propósito.
    const e = sanitizeEvent({ siteId: "s1", slug: "fone-xyz", productId: "B0ABC", marketplace: "amazon", at: "1999-01-01" }, NOW)!;
    expect(e.at).toBe(NOW.toISOString());
    expect(e.productId).toBe("B0ABC");
  });

  it("sem site ou sem slug o clique não se liga a nada e é descartado", () => {
    expect(sanitizeEvent({ slug: "x" })).toBeNull();
    expect(sanitizeEvent({ siteId: "s1" })).toBeNull();
    expect(sanitizeEvent(null)).toBeNull();
    expect(sanitizeEvent("texto")).toBeNull();
  });

  it("descarta campos que não pediu — a rota é pública", () => {
    const e = sanitizeEvent({ siteId: "s1", slug: "x", ip: "1.2.3.4", userAgent: "Mozilla", email: "a@b.c" }, NOW)!;
    expect(JSON.stringify(e)).not.toContain("1.2.3.4");
    expect(JSON.stringify(e)).not.toContain("Mozilla");
    expect(JSON.stringify(e)).not.toContain("a@b.c");
  });

  it("corta strings longas para ninguém inflar o acervo pelo endpoint aberto", () => {
    const e = sanitizeEvent({ siteId: "s1", slug: "a".repeat(5000) }, NOW)!;
    expect(e.slug.length).toBeLessThanOrEqual(120);
  });
});

describe("addEvent", () => {
  it("põe o mais novo primeiro e respeita o teto", () => {
    const many = Array.from({ length: EVENTS_LIMIT }, () => evt({ slug: "antigo" }));
    const next = addEvent(many, evt({ slug: "novo" }));
    expect(next).toHaveLength(EVENTS_LIMIT);
    expect(next[0].slug).toBe("novo");
  });
});

describe("summarize", () => {
  const events = [
    evt({ productId: "B0A", marketplace: "amazon" }),
    evt({ productId: "B0A", marketplace: "amazon" }),
    evt({ productId: "MLB1", marketplace: "mercadolivre", slug: "outro", siteId: "s2" }),
    evt({ at: new Date("2026-01-01T00:00:00.000Z").toISOString() }),
  ];

  it("conta o total e o recorte de 30 dias", () => {
    const s = summarize(events, NOW);
    expect(s.totalClicks).toBe(4);
    // O de janeiro fica fora da janela.
    expect(s.clicksLast30Days).toBe(3);
  });

  it("ranqueia produto, site e artigo do maior para o menor", () => {
    const s = summarize(events, NOW);
    expect(s.byProduct[0]).toMatchObject({ productId: "B0A", clicks: 2 });
    expect(s.bySite[0]).toMatchObject({ siteId: "s1", clicks: 3 });
    expect(s.byArticle[0].clicks).toBe(3);
  });

  it("não separa produtos de lojas diferentes com o mesmo id", () => {
    const s = summarize([evt({ productId: "1", marketplace: "amazon" }), evt({ productId: "1", marketplace: "mercadolivre" })], NOW);
    expect(s.byProduct).toHaveLength(2);
  });

  it("lista vazia não estoura", () => {
    expect(summarize([], NOW).totalClicks).toBe(0);
  });
});

describe("articlesWithoutClicks", () => {
  it("aponta o artigo publicado que nunca recebeu clique", () => {
    // É a métrica mais acionável: com tráfego e zero clique, o problema é a
    // CTA ou a escolha do produto.
    const publicados = [
      { slug: "fone-xyz", siteId: "s1", title: "Fone XYZ" },
      { slug: "mouse-abc", siteId: "s1", title: "Mouse ABC" },
    ];
    const sem = articlesWithoutClicks(publicados, [evt({ slug: "fone-xyz" })]);
    expect(sem).toHaveLength(1);
    expect(sem[0].slug).toBe("mouse-abc");
  });

  it("mesmo slug em sites diferentes conta separado", () => {
    const publicados = [{ slug: "fone", siteId: "s1" }, { slug: "fone", siteId: "s2" }];
    const sem = articlesWithoutClicks(publicados, [evt({ slug: "fone", siteId: "s1" })]);
    expect(sem.map((p) => p.siteId)).toEqual(["s2"]);
  });
});

describe("buildTrackingScript", () => {
  const script = buildTrackingScript({
    endpoint: "https://app.exemplo/api/review-events",
    siteId: "s1",
    slug: "fone-xyz",
    productId: "B0ABC",
    marketplace: "amazon",
  });

  it("usa sendBeacon — um fetch comum morreria com a navegação do próprio clique", () => {
    expect(script).toContain("sendBeacon");
  });

  it("escuta só links pagos e NÃO mexe no href", () => {
    // Cloaking é proibido pelo contrato de Associados e tratado como
    // manipulação pelo Google: o destino continua sendo o link da loja.
    expect(script).toContain('a[rel~="sponsored"]');
    expect(script).not.toContain("href=");
    expect(script).not.toContain("preventDefault");
    expect(script).not.toContain("location");
  });

  it("carrega o que identifica o artigo e nada sobre o visitante", () => {
    expect(script).toContain("fone-xyz");
    expect(script).toContain("B0ABC");
    expect(script.toLowerCase()).not.toContain("cookie");
    expect(script.toLowerCase()).not.toContain("localstorage");
  });

  it("falha de rede no registro não impede o clique", () => {
    // O try/catch em volta do beacon é o que garante isso.
    expect(script).toContain("catch");
  });
});

const CONTENT: GeneratedContent = {
  title: "Fone XYZ",
  metaTitle: "Fone XYZ",
  metaDescription: "d",
  slug: "fone-xyz",
  quickAnswer: "Resposta.",
  bodyHtml: "<p>Corpo</p>",
  faq: [],
  tags: [],
  focusKeyword: "",
  keyTakeaways: [],
  imagePrompt: "",
  imageAlt: "",
};

describe("script dentro do artigo", () => {
  const script = buildTrackingScript({ endpoint: "https://app/api/review-events", siteId: "s1", slug: "fone-xyz" });

  it("entra quando há CTA rastreável", () => {
    const html = assembleArticleHtml(CONTENT, { ctaUrl: "https://amzn/x?tag=a-20", trackingScript: script });
    expect(html).toContain("sendBeacon");
  });

  it("não entra quando não há CTA — não haveria o que medir", () => {
    expect(assembleArticleHtml(CONTENT, { trackingScript: script })).not.toContain("sendBeacon");
  });

  it("não entra quando o link não rastreia", () => {
    const html = assembleArticleHtml(CONTENT, { ctaUrl: "https://loja/x", ctaProblem: "sem tag", trackingScript: script });
    expect(html).not.toContain("sendBeacon");
  });
});
