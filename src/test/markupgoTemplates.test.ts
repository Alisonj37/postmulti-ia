import { describe, it, expect } from "vitest";
import {
  DEFAULT_MARKUPGO_TEMPLATE_IDS,
  MARKUPGO_TEMPLATE_KEY_NAMES,
  SLIDE_KINDS,
  buildTemplateContext,
  inferSlideKind,
  resolveTemplateIds,
} from "../../cf-shared/markupgoTemplates";

describe("resolveTemplateIds", () => {
  it("usa os padrões quando não há nada salvo", () => {
    expect(resolveTemplateIds()).toEqual(DEFAULT_MARKUPGO_TEMPLATE_IDS);
    expect(resolveTemplateIds({})).toEqual(DEFAULT_MARKUPGO_TEMPLATE_IDS);
  });

  it("aplica só os IDs realmente informados", () => {
    const ids = resolveTemplateIds({ content: "abc123" });
    expect(ids.content).toBe("abc123");
    expect(ids.cover).toBe(DEFAULT_MARKUPGO_TEMPLATE_IDS.cover);
    expect(ids.cta).toBe(DEFAULT_MARKUPGO_TEMPLATE_IDS.cta);
  });

  it("trata vazio, espaços e null como não configurado", () => {
    // Limpar o campo em Configurações não pode virar um ID vazio na chamada.
    expect(resolveTemplateIds({ cover: "", content: "   ", cta: null })).toEqual(
      DEFAULT_MARKUPGO_TEMPLATE_IDS,
    );
  });

  it("remove espaços em volta do ID colado", () => {
    expect(resolveTemplateIds({ cta: "  xyz  " }).cta).toBe("xyz");
  });

  it("tem um nome de chave distinto para cada papel", () => {
    const names = SLIDE_KINDS.map((k) => MARKUPGO_TEMPLATE_KEY_NAMES[k]);
    expect(new Set(names).size).toBe(SLIDE_KINDS.length);
  });
});

describe("inferSlideKind", () => {
  it("primeiro é capa, último é CTA, meio é conteúdo", () => {
    expect(inferSlideKind(0, 5)).toBe("cover");
    expect(inferSlideKind(1, 5)).toBe("content");
    expect(inferSlideKind(3, 5)).toBe("content");
    expect(inferSlideKind(4, 5)).toBe("cta");
  });

  it("um slide sozinho é capa, não CTA", () => {
    expect(inferSlideKind(0, 1)).toBe("cover");
  });
});

describe("buildTemplateContext", () => {
  it("espalha o título pelos apelidos de título", () => {
    const ctx = buildTemplateContext({ type: "cover", title: "Título" });
    for (const key of ["title", "titulo", "headline", "heading"]) {
      expect(ctx[key]).toBe("Título");
    }
  });

  it("espalha o corpo pelos apelidos de texto secundário", () => {
    const ctx = buildTemplateContext({ type: "content", title: "T", body: "Corpo" });
    for (const key of ["subtitle", "body", "texto", "description", "conteudo"]) {
      expect(ctx[key]).toBe("Corpo");
    }
  });

  it("no slide de CTA o texto principal é a chamada", () => {
    const ctx = buildTemplateContext({ type: "cta", title: "Fim", ctaText: "Siga @marca" });
    expect(ctx.title).toBe("Siga @marca");
    expect(ctx.cta).toBe("Siga @marca");
  });

  it("no CTA sem ctaText cai no title", () => {
    const ctx = buildTemplateContext({ type: "cta", title: "Me segue" });
    expect(ctx.title).toBe("Me segue");
    expect(ctx.cta).toBe("Me segue");
  });

  it("o ctaText não vaza para o título dos outros slides", () => {
    const ctx = buildTemplateContext({ type: "content", title: "Dica 1", ctaText: "Siga @marca" });
    expect(ctx.title).toBe("Dica 1");
  });

  it("monta o contador com dois dígitos", () => {
    const ctx = buildTemplateContext({ type: "content", title: "T", slideNumber: 3, totalSlides: 10 });
    expect(ctx.counter).toBe("03/10");
    expect(ctx.number).toBe(3);
    expect(ctx.total).toBe(10);
  });

  it("omite contador, cor e logo quando não foram informados", () => {
    const ctx = buildTemplateContext({ type: "cover", title: "T" });
    expect(ctx).not.toHaveProperty("counter");
    expect(ctx).not.toHaveProperty("accent");
    expect(ctx).not.toHaveProperty("logo");
  });

  it("extra vence as variáveis calculadas", () => {
    // É o escape para quando o template usa um nome que não está na lista.
    const ctx = buildTemplateContext({
      type: "cover",
      title: "Calculado",
      extra: { title: "Manual", handle: "@marca" },
    });
    expect(ctx.title).toBe("Manual");
    expect(ctx.handle).toBe("@marca");
  });

  it("espalha a foto do post pelos apelidos de imagem", () => {
    // Sem isso o template renderiza a imagem de exemplo do desenho, e o
    // carrossel sai com uma foto que não tem nada a ver com o post.
    const ctx = buildTemplateContext({ type: "content", title: "T", imageUrl: "https://x/y.png" });
    for (const key of ["image", "imagem", "foto", "photo", "image_url", "background", "src"]) {
      expect(ctx[key]).toBe("https://x/y.png");
    }
  });

  it("não inventa chaves de imagem quando não há foto", () => {
    // Um {{image}} vazio renderiza um <img src=""> quebrado; melhor deixar o
    // template decidir o que fazer com a variável ausente.
    const ctx = buildTemplateContext({ type: "content", title: "T" });
    for (const key of ["image", "imagem", "foto", "background"]) {
      expect(ctx).not.toHaveProperty(key);
    }
  });

  it("extra também vence a imagem calculada", () => {
    const ctx = buildTemplateContext({
      type: "cover",
      title: "T",
      imageUrl: "https://x/auto.png",
      extra: { image: "https://x/manual.png" },
    });
    expect(ctx.image).toBe("https://x/manual.png");
  });

  it("nunca devolve undefined nos campos de texto", () => {
    // Um {{body}} indefinido renderizaria "undefined" no template.
    const ctx = buildTemplateContext({ type: "cover", title: "Só título" });
    for (const key of ["body", "subtitle", "texto", "cta"]) {
      expect(ctx[key]).toBe("");
    }
  });
});
