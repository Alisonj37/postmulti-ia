import { describe, it, expect } from "vitest";
import { CAROUSEL_TEMPLATES, getCarouselTemplate, type SlideRenderOptions } from "../../cf-shared/carouselTemplates";

describe("getCarouselTemplate", () => {
  it("finds each registered template by id", () => {
    for (const t of CAROUSEL_TEMPLATES) {
      expect(getCarouselTemplate(t.id)?.id).toBe(t.id);
    }
  });
  it("returns undefined for an unknown id", () => {
    expect(getCarouselTemplate("does-not-exist")).toBeUndefined();
  });
});

describe("buildSlideHtml", () => {
  const base: SlideRenderOptions = {
    type: "content",
    title: "Título do slide",
    accentColor: "#00c8ff",
  };

  it("every template renders the title into the HTML", () => {
    for (const t of CAROUSEL_TEMPLATES) {
      const html = t.buildSlideHtml(base);
      expect(html).toContain("Título do slide");
    }
  });

  it("a cta slide prefers ctaText over title when both are given", () => {
    for (const t of CAROUSEL_TEMPLATES) {
      const html = t.buildSlideHtml({ ...base, type: "cta", ctaText: "Siga agora!" });
      expect(html).toContain("Siga agora!");
    }
  });

  it("includes the slide counter when slideNumber/totalSlides are given", () => {
    const html = getCarouselTemplate("modern")!.buildSlideHtml({ ...base, slideNumber: 2, totalSlides: 5 });
    expect(html).toContain("02/05");
  });

  it("omits the slide counter when not given", () => {
    const html = getCarouselTemplate("modern")!.buildSlideHtml(base);
    expect(html).not.toMatch(/\d{2}\/\d{2}/);
  });
});
