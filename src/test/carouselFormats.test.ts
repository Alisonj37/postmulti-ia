import { describe, it, expect } from "vitest";
import { SLIDE_FORMATS, getSlideFormat, buildFormatWrapper } from "../../cf-shared/carouselFormats";

describe("getSlideFormat", () => {
  it("acha cada formato registrado", () => {
    for (const f of SLIDE_FORMATS) expect(getSlideFormat(f.id).id).toBe(f.id);
  });
  it("cai no primeiro formato quando o id é desconhecido ou ausente", () => {
    expect(getSlideFormat("nao-existe").id).toBe(SLIDE_FORMATS[0].id);
    expect(getSlideFormat().id).toBe(SLIDE_FORMATS[0].id);
  });
  it("largura é sempre 1080 — só a altura muda entre formatos", () => {
    // É o que garante que a arte nativa nunca precisa esticar horizontalmente
    // ao ser enquadrada num formato diferente.
    for (const f of SLIDE_FORMATS) expect(f.width).toBe(1080);
  });
});

describe("buildFormatWrapper", () => {
  it("centraliza a arte no tamanho nativo, sem esticar", () => {
    const html = buildFormatWrapper("https://files.markupgo.com/slide.png", 1080, 1350, "#0B0B0C");
    expect(html).toContain("width:1080px;height:1350px");
    expect(html).toContain("background-image:url('https://files.markupgo.com/slide.png')");
    expect(html).toContain("background:#0B0B0C");
    expect(html).toContain("background-size:cover");
  });

  it("escapa a URL da arte antes de entrar no HTML", () => {
    const html = buildFormatWrapper('https://x/a.png?a="b"', 1080, 1080, "#000");
    expect(html).not.toContain('a="b"');
    expect(html).toContain("a=&quot;b&quot;");
  });
});
