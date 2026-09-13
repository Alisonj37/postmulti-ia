import { describe, expect, it } from "vitest";
import {
  buildWebStoryHtml,
  fallbackWebStorySlides,
  normalizeWebStorySlides,
  parseWebStorySlides,
  validateWebStoryHtml,
} from "../../cf-shared/webStory";

describe("Web Stories AMP", () => {
  it("interpreta slides JSON e limita texto perigoso", () => {
    const slides = parseWebStorySlides('[{"title":"<b>Slide</b>","text":"Texto","imageUrl":"javascript:alert(1)"},{"title":"Dois","text":"Outro"}]', "Story");
    expect(slides[0].title).toBe("Slide");
    expect(slides[0].imageUrl).toBeUndefined();
  });

  it("gera fallback com o mínimo de páginas", () => {
    const slides = fallbackWebStorySlides("Título", "<p>Uma frase longa o suficiente para virar um slide. Outra frase longa para continuar a história.</p>", 4);
    expect(slides.length).toBeGreaterThanOrEqual(8);
  });

  it("gera documento AMP com canonical e CTA final", () => {
    const slides = normalizeWebStorySlides(Array.from({ length: 8 }, (_, index) => ({ title: "Slide " + index, text: "Conteúdo do slide " + index })));
    const html = buildWebStoryHtml({
      title: "Minha Story",
      publisher: "Meu Site",
      storyUrl: "https://app.test/story/abc",
      sourceUrl: "https://site.test/artigo",
      posterUrl: "https://site.test/poster.jpg",
      logoUrl: "https://site.test/logo.png",
      slides,
    });
    expect(validateWebStoryHtml(html, 8)).toEqual([]);
    expect(html).toContain('<link rel="canonical" href="https://app.test/story/abc">');
    expect(html).toContain("amp-story-page-outlink");
    expect(html.match(/<amp-story-page(?:\s|>)/g)).toHaveLength(8);
  });

  it("validação bloqueia story curta e sem capa", () => {
    const issues = validateWebStoryHtml("<html><body></body></html>", 2);
    expect(issues.length).toBeGreaterThan(2);
  });
});
