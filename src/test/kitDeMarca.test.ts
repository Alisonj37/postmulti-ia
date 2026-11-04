import { describe, it, expect } from "vitest";
import {
  CONTRASTE_MINIMO,
  contraste,
  ehCorValida,
  ehFundoEscuro,
  kitTemCores,
  limparKit,
  luminancia,
  normalizarCor,
  temaDaMarca,
  tintaSobre,
  tomDoKit,
} from "../../cf-shared/kitDeMarca";

// O kit de marca. O que estes testes protegem não é a cor guardada — é a PEÇA
// QUE SAI: um campo de cor que aceita qualquer valor e joga direto no tema
// produz carrossel ilegível, e o erro não aparece para quem escolheu, aparece
// para o cliente final.

describe("cor válida", () => {
  it("aceita as duas formas de hex", () => {
    expect(ehCorValida("#fff")).toBe(true);
    expect(ehCorValida("#FF4D2E")).toBe(true);
  });

  it("recusa o que não é cor", () => {
    for (const ruim of ["vermelho", "rgb(1,2,3)", "#12", "#12345", "", null, 42]) {
      expect(ehCorValida(ruim), String(ruim)).toBe(false);
    }
  });

  it("a forma curta vira longa, para o resto lidar com um formato só", () => {
    expect(normalizarCor("#FFF")).toBe("#ffffff");
    expect(normalizarCor("#0A0")).toBe("#00aa00");
  });
});

describe("luminância e contraste", () => {
  it("preto e branco é o contraste máximo", () => {
    expect(contraste("#000000", "#ffffff")).toBeCloseTo(21, 0);
  });

  it("cor consigo mesma não contrasta nada", () => {
    expect(contraste("#3366cc", "#3366cc")).toBeCloseTo(1, 5);
  });

  it("NÃO É A MÉDIA DOS CANAIS — o olho enxerga verde muito mais que azul", () => {
    // Usar a média faria azul-escuro passar por "claro" e receber tinta preta
    // ilegível. Verde puro e azul puro têm o mesmo valor de canal e luminância
    // muito diferente.
    expect(luminancia("#00ff00")).toBeGreaterThan(luminancia("#0000ff") * 5);
  });

  it("sabe o que é fundo escuro", () => {
    expect(ehFundoEscuro("#0B0B0C")).toBe(true);
    expect(ehFundoEscuro("#EFE9DE")).toBe(false);
  });
});

describe("a tinta é derivada, nunca escolhida", () => {
  it("FUNDO AMARELO RECEBE TINTA ESCURA — é o caso que estraga a peça", () => {
    // Amarelo é claro apesar de "vibrante". Tinta branca aqui some.
    const tinta = tintaSobre("#FFEB3B");
    expect(contraste(tinta, "#FFEB3B")).toBeGreaterThanOrEqual(CONTRASTE_MINIMO);
    expect(tinta).toBe("#111113");
  });

  it("fundo preto recebe tinta clara", () => {
    expect(tintaSobre("#000000")).toBe("#f7f7f5");
  });

  it("CINZA-MÉDIO ESCOLHE O QUE CONTRASTA MAIS, e não o que a regra simples diria", () => {
    // Num cinza no meio da escala, "se é escuro use branco" erra. A escolha é
    // por contraste medido.
    const fundo = "#808080";
    const tinta = tintaSobre(fundo);
    const outra = tinta === "#f7f7f5" ? "#111113" : "#f7f7f5";
    expect(contraste(tinta, fundo)).toBeGreaterThanOrEqual(contraste(outra, fundo));
  });

  it("qualquer fundo produz tinta legível — varredura", () => {
    // A garantia que importa: não existe cor de marca que gere peça ilegível.
    for (const fundo of ["#ffffff", "#000000", "#FFEB3B", "#0B0B0C", "#EFE9DE", "#071A3C", "#C1440E", "#7B61FF", "#00E5A0"]) {
      expect(contraste(tintaSobre(fundo), fundo), fundo).toBeGreaterThanOrEqual(CONTRASTE_MINIMO);
    }
  });
});

describe("o tema da marca", () => {
  const kit = { nomeDaMarca: "Padaria do Zé", corDeFundo: "#0B0B0C", corDeDestaque: "#FF4D2E" };

  it("nasce com o nome da marca e as cores dela", () => {
    const tema = temaDaMarca(kit)!;
    expect(tema.name).toBe("Padaria do Zé");
    expect(tema.bg).toBe("#0b0b0c");
    expect(tema.dark).toBe(true);
  });

  it("SEM COR, NÃO OFERECE TEMA — melhor nenhum do que quebrado", () => {
    expect(temaDaMarca(null)).toBeNull();
    expect(temaDaMarca({})).toBeNull();
    expect(temaDaMarca({ corDeFundo: "#000" })).toBeNull();
    expect(temaDaMarca({ corDeFundo: "não é cor", corDeDestaque: "#fff" })).toBeNull();
  });

  it("sem nome, tem um rótulo que serve", () => {
    expect(temaDaMarca({ corDeFundo: "#fff", corDeDestaque: "#000" })!.name).toBe("Minha marca");
  });

  it("O ACENTO QUE SOME NO FUNDO É CORRIGIDO, não recusado", () => {
    // Azul-marinho sobre preto: a marca continua tendo direito ao tema. Puxar
    // o acento até dar para ver é trabalho do aplicativo; mandar a pessoa
    // trocar a cor da marca dela, não.
    const tema = temaDaMarca({ corDeFundo: "#000010", corDeDestaque: "#000030" })!;
    expect(contraste(tema.accent, tema.bg)).toBeGreaterThanOrEqual(3);
  });

  it("acento que já se vê bem passa intacto", () => {
    expect(temaDaMarca(kit)!.accent).toBe("#ff4d2e");
  });

  it("superfície, tinta suave e filete saem do fundo — e ficam entre ele e a tinta", () => {
    const tema = temaDaMarca(kit)!;
    // A superfície é um degrau acima do fundo, não um salto.
    expect(contraste(tema.surface, tema.bg)).toBeLessThan(2);
    // A tinta suave lê, mesmo sendo secundária.
    expect(contraste(tema.inkSoft, tema.bg)).toBeGreaterThan(2.5);
  });

  it("TEMA LEGÍVEL PARA QUALQUER PAR DE CORES — varredura", () => {
    const fundos = ["#ffffff", "#000000", "#FFEB3B", "#071A3C", "#EFE9DE", "#7B61FF"];
    const acentos = ["#FF4D2E", "#00E5A0", "#111111", "#ffffff", "#808080"];
    for (const bg of fundos) {
      for (const accent of acentos) {
        const tema = temaDaMarca({ corDeFundo: bg, corDeDestaque: accent })!;
        expect(contraste(tema.ink, tema.bg), `${bg}/${accent}`).toBeGreaterThanOrEqual(CONTRASTE_MINIMO);
      }
    }
  });
});

describe("o tom de voz", () => {
  it("vai para o prompt como veio", () => {
    expect(tomDoKit({ tomDeVoz: "  direto, sem jargão  " })).toBe("direto, sem jargão");
  });

  it("É CORTADO: instrução de estilo, não briefing", () => {
    // Texto longo demais rouba espaço do que importa no prompt e faz o modelo
    // obedecer menos, não mais.
    expect(tomDoKit({ tomDeVoz: "x".repeat(500) })).toHaveLength(300);
  });

  it("sem kit, string vazia — o prompt simplesmente não ganha a linha", () => {
    expect(tomDoKit(null)).toBe("");
    expect(tomDoKit({})).toBe("");
  });
});

describe("o que é guardado", () => {
  it("campo torto não vira peça torta depois", () => {
    const limpo = limparKit({ nomeDaMarca: "  Marca  ", corDeFundo: "#ABC", corDeDestaque: "roxo" });
    expect(limpo.nomeDaMarca).toBe("Marca");
    expect(limpo.corDeFundo).toBe("#aabbcc");
    expect(limpo.corDeDestaque).toBeUndefined();
  });

  it("LOGO SÓ POR http(s)", () => {
    // Um `javascript:` no logo viraria execução na página que o mostrar — e o
    // logo é justamente o campo que vai para dentro das peças.
    expect(limparKit({ logoUrl: "javascript:alert(1)" }).logoUrl).toBeUndefined();
    expect(limparKit({ logoUrl: "data:image/svg+xml,<svg onload=alert(1)>" }).logoUrl).toBeUndefined();
    expect(limparKit({ logoUrl: "https://cdn.exemplo/logo.png" }).logoUrl).toBe("https://cdn.exemplo/logo.png");
  });

  it("kit vazio não guarda campo nenhum", () => {
    expect(limparKit({})).toEqual({
      nomeDaMarca: undefined,
      logoUrl: undefined,
      corDeFundo: undefined,
      corDeDestaque: undefined,
      tomDeVoz: undefined,
    });
  });

  it("kitTemCores só diz sim com as duas cores válidas", () => {
    expect(kitTemCores({ corDeFundo: "#000", corDeDestaque: "#fff" })).toBe(true);
    expect(kitTemCores({ corDeFundo: "#000" })).toBe(false);
    expect(kitTemCores(null)).toBe(false);
  });
});

describe("o kit chega na peça, e não só no formulário", () => {
  // A lição das três vezes em que um motor ficou ligado a nada nesta sessão.
  it("o TEMA DA MARCA vence a lista fixa quando é ele o escolhido", async () => {
    const { getDesignTheme } = await import("../../cf-shared/carouselDesign");
    const tema = temaDaMarca({ nomeDaMarca: "Zé", corDeFundo: "#123456", corDeDestaque: "#ff0000" })!;
    // Sem o segundo argumento, "marca" não existe na lista fixa e o carrossel
    // cairia silenciosamente no primeiro tema — com a cor do aplicativo.
    expect(getDesignTheme("marca").bg).not.toBe("#123456");
    expect(getDesignTheme("marca", tema).bg).toBe("#123456");
  });

  it("e um id conhecido continua vindo da lista fixa", async () => {
    const { getDesignTheme, DESIGN_THEMES } = await import("../../cf-shared/carouselDesign");
    const tema = temaDaMarca({ corDeFundo: "#123456", corDeDestaque: "#ff0000" })!;
    expect(getDesignTheme(DESIGN_THEMES[1].id, tema).id).toBe(DESIGN_THEMES[1].id);
  });

  it("O SLIDE SAI COM A COR DA MARCA — a prova final", async () => {
    const { buildDesignSlide } = await import("../../cf-shared/carouselDesign");
    const tema = temaDaMarca({ corDeFundo: "#123456", corDeDestaque: "#ff0000" })!;
    const html = buildDesignSlide({
      type: "cover",
      title: "Título",
      slideNumber: 1,
      totalSlides: 3,
      themeId: "marca",
      temaExtra: tema,
    });
    expect(html).toContain("#123456");
  });

  it("sem kit, nada muda: o carrossel segue como sempre foi", async () => {
    const { buildDesignSlide, DESIGN_THEMES } = await import("../../cf-shared/carouselDesign");
    const html = buildDesignSlide({ type: "cover", title: "T", slideNumber: 1, totalSlides: 2, temaExtra: null });
    expect(html).toContain(DESIGN_THEMES[0].bg);
  });

  it("a tela do carrossel usa o kit de verdade", async () => {
    const { readFileSync } = await import("node:fs");
    const fonte = readFileSync("src/components/CarouselBuilder.tsx", "utf-8");
    expect(fonte).toContain("temaDaMarca");
    expect(fonte).toContain("temaExtra: temaDoKit");
    // E o tema da marca aparece no seletor, senão não haveria como escolhê-lo.
    expect(fonte).toContain("themes={temasVisiveis}");
    expect(readFileSync("src/components/CarouselTemplateGallery.tsx", "utf-8")).toContain("themes.map");
  });
});
