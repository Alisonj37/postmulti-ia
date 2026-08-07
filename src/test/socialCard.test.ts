import { describe, it, expect } from "vitest";
import { CARD_FORMATS, CARD_THEMES, DEFAULT_CARD_FORMAT_IDS, buildSocialCard, getCardFormat, getCardTheme } from "../../cf-shared/socialCard";
import {
  HIGHLIGHT_THEMES,
  buildHighlightSlide,
  splitHighlight,
  splitTakeaway,
  getHighlightTheme,
} from "../../cf-shared/carouselHighlight";

describe("splitHighlight", () => {
  it("respeita o trecho marcado com asteriscos", () => {
    expect(splitHighlight("Como usar *ChatGPT* de verdade")).toEqual({
      head: "Como usar",
      accent: "ChatGPT",
    });
  });

  it("sem marca, colore o final — que é onde o modelo põe o destaque", () => {
    const r = splitHighlight("Defina o objetivo");
    expect(r.accent).toBe("objetivo");
    expect(r.head).toBe("Defina o");
  });

  it("nunca corta no meio de uma palavra", () => {
    const text = "Peça no formato certo";
    const { head, accent } = splitHighlight(text);
    expect(`${head} ${accent}`.trim()).toBe(text);
  });

  it("palavra única vai inteira para o destaque", () => {
    expect(splitHighlight("Objetivo")).toEqual({ head: "", accent: "Objetivo" });
  });
});

describe("splitTakeaway", () => {
  it("separa a última frase para a caixa de conclusão", () => {
    const r = splitTakeaway("Explique quem você é. Quanto mais contexto, melhor.");
    expect(r.body).toBe("Explique quem você é.");
    expect(r.takeaway).toBe("Quanto mais contexto, melhor.");
  });

  it("com uma frase só não inventa caixa — ela repetiria o texto de cima", () => {
    const r = splitTakeaway("Explique quem você é.");
    expect(r.takeaway).toBeUndefined();
    expect(r.body).toBe("Explique quem você é.");
  });

  it("sem corpo devolve vazio", () => {
    expect(splitTakeaway()).toEqual({});
  });
});

describe("buildHighlightSlide", () => {
  it("gera capa, passo e fecho em todos os temas sem estourar", () => {
    for (const t of HIGHLIGHT_THEMES) {
      for (const type of ["cover", "content", "cta"] as const) {
        const html = buildHighlightSlide({
          type,
          title: "Um título comprido o bastante para exercitar a escala mínima",
          body: "Corpo de apoio com tamanho realista para o layout.",
          ctaText: "Conclusão do slide",
          slideNumber: 2,
          totalSlides: 5,
          themeId: t.id,
        });
        expect(html).toContain(type === "content" ? t.light : t.deep);
      }
    }
  });

  it("escapa o conteúdo do post", () => {
    const html = buildHighlightSlide({ type: "content", title: "<script>x</script>", slideNumber: 2, totalSlides: 5 });
    expect(html).not.toContain("<script>");
  });

  it("cai no primeiro tema quando o id é desconhecido", () => {
    expect(getHighlightTheme("nada").id).toBe(HIGHLIGHT_THEMES[0].id);
  });
});

describe("socialCard", () => {
  it("cobre os formatos pedidos, com proporções distintas", () => {
    const ids = CARD_FORMATS.map((f) => f.id);
    expect(ids).toEqual(["feed", "story", "linkedin", "geral", "youtube"]);
    const ratios = CARD_FORMATS.map((f) => (f.width / f.height).toFixed(2));
    expect(new Set(ratios).size).toBe(CARD_FORMATS.length);
  });

  it("só marca por padrão os formatos de rede social — a capa do YouTube é sob demanda", () => {
    // Gerar a capa 16:9 junto de todo post de feed seria uma renderização
    // paga a mais que ninguém pediu.
    expect(DEFAULT_CARD_FORMAT_IDS).toEqual(["feed", "story", "linkedin", "geral"]);
    expect(DEFAULT_CARD_FORMAT_IDS).not.toContain("youtube");
  });

  it("a capa do YouTube usa o layout deitado, com a manchete maior que a do LinkedIn", () => {
    // A miniatura é vista pequena na grade do YouTube: o texto precisa ser
    // maior, e a regra que escolhe o layout é a proporção, não o id.
    const yt = buildSocialCard({ title: "Teste", formatId: "youtube" });
    const li = buildSocialCard({ title: "Teste", formatId: "linkedin" });
    expect(yt).toContain("display:flex;height:100%");
    expect(yt).toContain("font-size:76px");
    expect(li).toContain("font-size:54px");
  });

  it("o deitado do LinkedIn usa uma estrutura diferente da vertical", () => {
    // Não é o mesmo layout esticado: ele vira duas colunas com o equalizador.
    const wide = buildSocialCard({ title: "Teste", formatId: "linkedin" });
    const square = buildSocialCard({ title: "Teste", formatId: "feed" });
    expect(wide).toContain("display:flex;height:100%");
    expect(square).not.toContain("display:flex;height:100%");
  });

  it("stories ganha a segunda onda para ocupar a altura extra", () => {
    const story = buildSocialCard({ title: "Teste", formatId: "story" });
    const feed = buildSocialCard({ title: "Teste", formatId: "feed" });
    expect((story.match(/<polyline/g) || []).length).toBeGreaterThan(
      (feed.match(/<polyline/g) || []).length,
    );
  });

  it("a onda é determinística — regerar devolve o mesmo traço", () => {
    // Com Math.random o usuário veria a onda mudar a cada clique de regenerar
    // e pensaria que algo no conteúdo mudou.
    expect(buildSocialCard({ title: "T", formatId: "feed" })).toBe(
      buildSocialCard({ title: "T", formatId: "feed" }),
    );
  });

  it("escapa o texto e aplica o tema escolhido", () => {
    const html = buildSocialCard({ title: "<b>x</b>", themeId: "carbon", formatId: "feed" });
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain(CARD_THEMES.find((t) => t.id === "carbon")!.bg);
  });

  it("formato e tema desconhecidos caem no padrão em vez de quebrar", () => {
    expect(getCardFormat("nada").id).toBe("feed");
    expect(getCardTheme("nada").id).toBe(CARD_THEMES[0].id);
  });

  it("omite o rodapé quando não há marca nem descritivo", () => {
    const html = buildSocialCard({ title: "Só a manchete", formatId: "feed" });
    expect(html).not.toContain("border-radius:50%;background:rgba");
  });
});
