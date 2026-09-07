import { describe, it, expect } from "vitest";
import {
  MOVIMENTOS_DE_CAMERA,
  ehMovimentoDeCamera,
  movimentoSugerido,
  sortearCinematografico,
  tweenDoMovimento,
  type MovimentoDeCamera,
} from "../../cf-shared/movimentoDeCamera";
import { buildComposition } from "../../cf-shared/hyperframesTemplates";
import { pt } from "../locales/pt-BR";
import { en } from "../locales/en";

// Os movimentos de câmera. O que estes testes protegem é o que só apareceria
// depois de dez minutos de render: borda preta no pan, imagem congelada, e o
// mesmo projeto saindo diferente a cada execução.

const MEDIDAS = { width: 1080, height: 1920 };

describe("o catálogo de movimentos", () => {
  it("todo movimento da lista tem tween — nenhum item de menu sem efeito", () => {
    for (const { id } of MOVIMENTOS_DE_CAMERA) {
      const tween = tweenDoMovimento(id, MEDIDAS);
      expect(tween.de, id).toBeTruthy();
      expect(tween.para, id).toBeTruthy();
      expect(tween.ease, id).toBeTruthy();
    }
  });

  it("todo movimento tem nome nos DOIS idiomas", () => {
    for (const { id, nome } of MOVIMENTOS_DE_CAMERA) {
      expect(pt[nome as keyof typeof pt], `${id} sem português`).toBeTruthy();
      expect(en[nome as keyof typeof en], `${id} sem inglês`).toBeTruthy();
    }
  });

  it("reconhece o que é movimento e o que é animação de texto", () => {
    expect(ehMovimentoDeCamera("kenBurns")).toBe(true);
    expect(ehMovimentoDeCamera("panLeft")).toBe(true);
    // Estes são a animação de ENTRADA DO TEXTO, herança do campo único.
    expect(ehMovimentoDeCamera("slideUp")).toBe(false);
    expect(ehMovimentoDeCamera("fadeIn")).toBe(false);
    expect(ehMovimentoDeCamera(undefined)).toBe(false);
    expect(ehMovimentoDeCamera("")).toBe(false);
  });
});

describe("nenhum pan mostra a borda da imagem", () => {
  it("QUEM DESLOCA TEM FOLGA DE ESCALA suficiente para o deslocamento", () => {
    // É o defeito clássico do pan feito às pressas: a foto anda e aparece o
    // fundo na beirada. A folga precisa cobrir o deslocamento dos DOIS lados.
    for (const { id } of MOVIMENTOS_DE_CAMERA) {
      const { de, para } = tweenDoMovimento(id, MEDIDAS);
      for (const [quadro, lado] of [
        [de, "de"],
        [para, "para"],
      ] as const) {
        const desvioX = Math.abs(quadro.x ?? 0) / MEDIDAS.width;
        const desvioY = Math.abs(quadro.y ?? 0) / MEDIDAS.height;
        const folgaNecessaria = 1 + 2 * Math.max(desvioX, desvioY);
        expect(quadro.scale ?? 1, `${id} (${lado}) desloca mais do que a escala cobre`).toBeGreaterThanOrEqual(
          folgaNecessaria - 0.0001,
        );
      }
    }
  });

  it("a inclinação é sempre fração de grau", () => {
    // Um grau inteiro numa tela de celular lê como imagem torta, não como
    // câmera na mão.
    for (const { id } of MOVIMENTOS_DE_CAMERA) {
      const { de, para } = tweenDoMovimento(id, MEDIDAS);
      for (const quadro of [de, para]) {
        expect(Math.abs(quadro.rotation ?? 0), id).toBeLessThanOrEqual(1.5);
      }
    }
  });
});

describe("cada movimento faz o que o nome diz", () => {
  const escala = (m: MovimentoDeCamera) => {
    const { de, para } = tweenDoMovimento(m, MEDIDAS);
    return [de.scale ?? 1, para.scale ?? 1] as const;
  };

  it("zoom in aproxima e zoom out afasta", () => {
    const [entradaIn, saidaIn] = escala("zoomIn");
    expect(saidaIn).toBeGreaterThan(entradaIn);
    const [entradaOut, saidaOut] = escala("zoomOut");
    expect(saidaOut).toBeLessThan(entradaOut);
  });

  it("push-in aproxima MAIS que o zoom comum — é a diferença entre os dois", () => {
    const [, zoom] = escala("zoomIn");
    const [, push] = escala("pushIn");
    expect(push).toBeGreaterThan(zoom);
  });

  it("pull-out é o push-in ao contrário", () => {
    const push = tweenDoMovimento("pushIn", MEDIDAS);
    const pull = tweenDoMovimento("pullOut", MEDIDAS);
    expect(pull.de.scale).toBe(push.para.scale);
    expect(pull.para.scale).toBe(push.de.scale);
  });

  it("pan para lados opostos anda em direções opostas", () => {
    const esq = tweenDoMovimento("panLeft", MEDIDAS);
    const dir = tweenDoMovimento("panRight", MEDIDAS);
    expect(Math.sign(esq.para.x! - esq.de.x!)).toBe(-Math.sign(dir.para.x! - dir.de.x!));

    const cima = tweenDoMovimento("panUp", MEDIDAS);
    const baixo = tweenDoMovimento("panDown", MEDIDAS);
    expect(Math.sign(cima.para.y! - cima.de.y!)).toBe(-Math.sign(baixo.para.y! - baixo.de.y!));
  });

  it("Ken Burns aproxima E desloca — as duas coisas juntas", () => {
    const { de, para } = tweenDoMovimento("kenBurns", MEDIDAS);
    expect(para.scale!).toBeGreaterThan(de.scale!);
    expect(para.x).not.toBe(de.x);
    expect(para.y).not.toBe(de.y);
  });

  it("SEM MOVIMENTO fica realmente parado", () => {
    const { de, para } = tweenDoMovimento("still", MEDIDAS);
    expect(de).toEqual(para);
  });

  it("o movimento de produto NÃO desloca — tirar o produto do meio do quadro é perder a venda", () => {
    const foco = tweenDoMovimento("productFocus", MEDIDAS);
    expect(foco.de.x ?? 0).toBe(0);
    expect(foco.para.x ?? 0).toBe(0);
    expect(foco.para.scale!).toBeGreaterThan(foco.de.scale!);
  });

  it("o deslocamento acompanha o tamanho do vídeo, e não é um número de pixels fixo", () => {
    // 40px é movimento visível em 1080 de largura e quase nada em 4K.
    const pequeno = tweenDoMovimento("panLeft", { width: 1080, height: 1920 });
    const grande = tweenDoMovimento("panLeft", { width: 2160, height: 3840 });
    expect(Math.abs(grande.de.x!)).toBeCloseTo(Math.abs(pequeno.de.x!) * 2, 5);
  });
});

describe("o cinematográfico sorteia, mas não muda entre renders", () => {
  it("MESMA CENA, MESMO MOVIMENTO — sempre", () => {
    // Um render que muda a cada execução quebra o reaproveitamento de render e
    // entrega um vídeo diferente do que a pessoa aprovou na prévia.
    for (let cena = 0; cena < 12; cena++) {
      const primeiro = sortearCinematografico(cena);
      for (let vez = 0; vez < 5; vez++) {
        expect(sortearCinematografico(cena)).toBe(primeiro);
      }
      expect(tweenDoMovimento("cinematicoAleatorio", MEDIDAS, cena)).toEqual(
        tweenDoMovimento("cinematicoAleatorio", MEDIDAS, cena),
      );
    }
  });

  it("cenas diferentes ganham movimentos diferentes — senão não era sorteio", () => {
    const sorteados = new Set([0, 1, 2, 3, 4].map(sortearCinematografico));
    expect(sorteados.size).toBeGreaterThan(1);
  });

  it("nunca sorteia 'sem movimento' — quem pediu movimento quer movimento", () => {
    for (let cena = 0; cena < 30; cena++) {
      expect(sortearCinematografico(cena)).not.toBe("still");
    }
  });

  it("índice negativo ou quebrado não derruba o sorteio", () => {
    expect(MOVIMENTOS_DE_CAMERA.some((m) => m.id === sortearCinematografico(-3))).toBe(true);
    expect(MOVIMENTOS_DE_CAMERA.some((m) => m.id === sortearCinematografico(2.7))).toBe(true);
  });
});

describe("sugestão por tipo de conteúdo", () => {
  it("produto ganha foco, notícia ganha aproximação, o resto ganha Ken Burns", () => {
    expect(movimentoSugerido("produto")).toBe("productFocus");
    expect(movimentoSugerido("review")).toBe("productFocus");
    expect(movimentoSugerido("news")).toBe("pushIn");
    expect(movimentoSugerido("qualquer outra coisa")).toBe("kenBurns");
    expect(movimentoSugerido(undefined)).toBe("kenBurns");
  });
});

describe("a composição gerada usa o movimento escolhido", () => {
  const projeto = (motion: string) =>
    buildComposition("media-fullscreen", {
      title: "Teste",
      durationSeconds: 9,
      width: 1080,
      height: 1920,
      fps: 30,
      scenes: [
        { headline: "Cena 1", mediaUrl: "https://exemplo/1.jpg", motion } as never,
        { headline: "Cena 2", mediaUrl: "https://exemplo/2.jpg", motion } as never,
      ],
    } as never);

  it("o HTML sai com rotação quando o movimento tem rotação, e sem quando não tem", () => {
    expect(projeto("handheld")).toContain("rotation:");
    expect(projeto("panLeft")).not.toContain("rotation:");
  });

  it("PROJETO ANTIGO RENDERIZA IDÊNTICO — nem um pixel diferente", () => {
    // Antes desta mudança, tudo que não fosse panLeft/panRight virava um zoom
    // de 1.01 para 1.1. É o que `zoomIn` faz, e é por isso que a reserva é ele
    // e não o Ken Burns: o Ken Burns é mais bonito e mudaria o vídeo de todo
    // projeto já aprovado e publicado. Render que muda sozinho é defeito,
    // mesmo quando melhora.
    const linhasDeMidia = (html: string) =>
      html.split("\n").filter((l) => l.includes("#hf-media-")).join("\n");

    const zoomIn = linhasDeMidia(projeto("zoomIn"));
    for (const antigo of ["zoomSlow", "slideUp", "fadeIn", "scaleIn", "slideLeft"]) {
      expect(linhasDeMidia(projeto(antigo)), antigo).toBe(zoomIn);
    }
    expect(zoomIn).toContain("scale:1.010");
    expect(zoomIn).toContain("scale:1.100");
  });

  it("o script gerado continua sendo JavaScript válido", () => {
    // O erro que mais dói aqui é vírgula ou chave a mais: o container renderiza
    // dez minutos e entrega um vídeo com a tela parada, sem erro nenhum.
    for (const { id } of MOVIMENTOS_DE_CAMERA) {
      const html = projeto(id);
      const linhas = html.split("\n").filter((l) => l.trim().startsWith("tl.fromTo(\"#hf-media-"));
      expect(linhas.length, id).toBeGreaterThan(0);
      for (const linha of linhas) {
        const corpo = linha.trim().replace(/^tl\./, "").replace(/;$/, "");
        expect(() => new Function(`const tl={fromTo(){return tl},to(){return tl},set(){return tl}};tl.${corpo}`), `${id}: ${linha}`).not.toThrow();
      }
    }
  });
});
