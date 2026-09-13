import { describe, expect, it } from "vitest";
import {
  buildLlmsTxt,
  inspectTechnicalSeoHtml,
  robotsIssues,
  sameSiteUrls,
} from "../../cf-shared/technicalSeo";
import { parseArticleRevision } from "../../cf-shared/articleRevision";

describe("SEO técnico", () => {
  it("encontra canonical, viewport, Open Graph, schema e hreflang", () => {
    const html = [
      '<meta name="viewport" content="width=device-width">',
      '<link rel="canonical" href="https://site.test/">',
      '<meta property="og:title" content="Título">',
      '<meta property="og:description" content="Descrição">',
      '<meta property="og:image" content="https://site.test/capa.jpg">',
      '<link rel="alternate" hreflang="pt-BR" href="https://site.test/">',
      '<script type="application/ld+json">{}</script>',
    ].join("");
    expect(inspectTechnicalSeoHtml(html).every((item) => item.status === "pass")).toBe(true);
  });

  it("bloqueia canonical e viewport ausentes", () => {
    const checks = inspectTechnicalSeoHtml("<html></html>");
    expect(checks.filter((item) => item.status === "block").map((item) => item.id)).toEqual(["canonical", "viewport"]);
  });

  it("detecta bloqueio global e sitemap ausente no robots", () => {
    const checks = robotsIssues("User-agent: *\nDisallow: /");
    expect(checks[0].status).toBe("block");
    expect(checks[1].status).toBe("warn");
  });

  it("monta llms.txt apenas com links HTTPS válidos", () => {
    const file = buildLlmsTxt({
      siteName: "Meu Site",
      siteUrl: "https://site.test",
      articles: [{ title: "Artigo [bom]", url: "https://site.test/bom" }, { title: "Ruim", url: "javascript:x" }],
    });
    expect(file).toContain("# Meu Site");
    expect(file).toContain("[Artigo bom](https://site.test/bom)");
    expect(file).not.toContain("javascript:");
  });

  it("IndexNow aceita somente HTTPS do próprio host", () => {
    expect(sameSiteUrls([
      "https://www.site.test/a",
      "http://site.test/b",
      "https://outro.test/c",
      "https://site.test/a",
    ], "https://site.test")).toEqual(["https://www.site.test/a"]);
  });

  it("editor preserva canonical gerada ou existente", () => {
    const parsed = parseArticleRevision('{"title":"T","excerpt":"E","bodyHtml":"<p>Corpo</p>","canonicalUrl":"https://site.test/t"}', {
      title: "Antigo",
      excerpt: "",
      bodyHtml: "<p>Antigo</p>",
    });
    expect(parsed.canonicalUrl).toBe("https://site.test/t");
  });
});
