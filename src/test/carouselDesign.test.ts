import { describe, it, expect } from "vitest";
import {
  DESIGN_THEMES,
  DESIGN_LAYOUTS,
  buildDesignSlide,
  getDesignTheme,
  pickLayout,
  esc,
} from "../../cf-shared/carouselDesign";

describe("esc", () => {
  it("neutraliza marcação vinda do texto do post", () => {
    // O sistema antigo interpolava cru: um "<" destruía o slide em silêncio.
    expect(esc('<img src=x onerror="alert(1)">')).not.toContain("<img");
    expect(esc("Preço < R$ 10 & \"barato\"")).toBe("Preço &lt; R$ 10 &amp; &quot;barato&quot;");
  });
});

describe("getDesignTheme", () => {
  it("acha cada tema registrado", () => {
    for (const t of DESIGN_THEMES) expect(getDesignTheme(t.id).id).toBe(t.id);
  });
  it("cai no primeiro tema quando o id é desconhecido ou ausente", () => {
    expect(getDesignTheme("nao-existe").id).toBe(DESIGN_THEMES[0].id);
    expect(getDesignTheme().id).toBe(DESIGN_THEMES[0].id);
  });
});

describe("pickLayout", () => {
  it("dois slides de conteúdo seguidos nunca repetem a arquitetura", () => {
    // É exatamente a repetição que faz um carrossel parecer gabarito.
    const ids = [1, 2, 3, 4, 5, 6].map((i) => pickLayout("content", i, true).id);
    for (let i = 1; i < ids.length; i++) expect(ids[i]).not.toBe(ids[i - 1]);
  });

  it("usa layouts diferentes para capa com e sem foto", () => {
    expect(pickLayout("cover", 0, true).id).toBe("monolith");
    expect(pickLayout("cover", 0, false).id).toBe("aperture");
  });

  it("usa layouts diferentes para CTA com e sem foto", () => {
    expect(pickLayout("cta", 4, true).id).toBe("seal");
    expect(pickLayout("cta", 4, false).id).toBe("terminal");
  });

  it("é determinístico — regerar devolve o mesmo desenho", () => {
    expect(pickLayout("content", 3, true).id).toBe(pickLayout("content", 3, true).id);
  });

  it("todo layout declara pelo menos um papel válido", () => {
    for (const l of DESIGN_LAYOUTS) expect(l.kinds.length).toBeGreaterThan(0);
  });
});

describe("buildDesignSlide", () => {
  const base = { type: "content" as const, title: "Título", slideNumber: 2, totalSlides: 5 };

  it("gera HTML com a cor do tema escolhido", () => {
    const html = buildDesignSlide({ ...base, themeId: "cobalt" });
    expect(html).toContain(DESIGN_THEMES.find((t) => t.id === "cobalt")!.bg);
  });

  it("escapa o conteúdo do post dentro do slide", () => {
    const html = buildDesignSlide({ ...base, title: "<script>x</script>" });
    expect(html).not.toContain("<script>");
  });

  it("respeita um layout forçado quando ele serve ao papel do slide", () => {
    const html = buildDesignSlide({ ...base, layoutId: "band" });
    expect(html).toContain("ponto");
  });

  it("ignora um layout forçado que não serve ao papel — não quebra o slide", () => {
    // "seal" é de CTA; pedir num slide de conteúdo cai no rodízio normal.
    const html = buildDesignSlide({ ...base, layoutId: "seal" });
    expect(html.length).toBeGreaterThan(200);
  });

  it("inclui a foto do post quando ela existe", () => {
    const html = buildDesignSlide({ ...base, imageUrl: "https://x/y.png" });
    expect(html).toContain("https://x/y.png");
  });

  it("não deixa o entrelinhamento cortar acentos nos títulos", () => {
    // Medido no navegador: abaixo de ~0.95 o acento de CÉREBRO é decepado pelo
    // overflow do clamp. Vale só para texto em caixa alta dentro de caixa
    // clampada — o algarismo gigante do "Registro" usa 0.74 e não tem acento.
    for (const theme of DESIGN_THEMES) {
      for (const type of ["cover", "content", "cta"] as const) {
        const html = buildDesignSlide({ ...base, type, title: "CÉREBRO", themeId: theme.id });
        const styles = html.split('style="').slice(1).map((s) => s.split('"')[0]);
        const titles = styles.filter(
          (s) => s.includes("text-transform:uppercase") && s.includes("-webkit-line-clamp"),
        );
        expect(titles.length).toBeGreaterThan(0);
        for (const s of titles) {
          const lh = Number(/line-height:([\d.]+)/.exec(s)?.[1]);
          expect(lh).toBeGreaterThanOrEqual(0.95);
        }
      }
    }
  });

  it("gera peça para todos os papéis em todos os temas sem estourar", () => {
    for (const theme of DESIGN_THEMES) {
      for (const type of ["cover", "content", "cta"] as const) {
        const html = buildDesignSlide({
          type,
          title: "Um título bem comprido para forçar a escala mínima do sistema",
          body: "Corpo de texto longo o bastante para exercitar o limite de linhas do layout sem estourar.",
          slideNumber: 3,
          totalSlides: 7,
          themeId: theme.id,
          brand: "@marca",
        });
        expect(html).toContain("position:relative");
      }
    }
  });
});
