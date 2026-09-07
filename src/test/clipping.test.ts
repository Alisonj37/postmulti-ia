import { describe, it, expect } from "vitest";
import {
  candidatosDeClipe,
  melhoresClipes,
  motivoDeNaoTerClipe,
} from "../../cf-shared/clipping";
import type { WordTimestamp } from "../../cf-shared/subtitles";

// AI Clipping. O que estes testes protegem é o que faz um clipe automático
// parecer quebrado: corte no meio da frase, silêncio no meio, e cinco Shorts
// tirados do mesmo minuto do vídeo.

/** Monta palavras com tempo, 3 por segundo — ritmo de conversa normal. */
function falar(texto: string, inicio = 0, porSegundo = 3): WordTimestamp[] {
  const passo = 1 / porSegundo;
  return texto
    .trim()
    .split(/\s+/)
    .map((word, i) => ({
      word,
      start: Number((inicio + i * passo).toFixed(3)),
      end: Number((inicio + (i + 1) * passo).toFixed(3)),
    }));
}

/** Uma frase de ~n segundos terminada em ponto. */
const frase = (prefixo: string, segundos: number, inicio: number) =>
  falar(
    `${prefixo} ${Array.from({ length: Math.max(1, segundos * 3 - 2) }, (_, i) => `palavra${i}`).join(" ")} fim.`,
    inicio,
  );

describe("o corte só acontece em fim de frase", () => {
  it("CLIPE NÃO COMEÇA NEM TERMINA NO MEIO DE UMA FRASE", () => {
    // É o critério mais importante: um clipe que começa no meio soa como erro
    // no primeiro segundo, e nenhuma legenda bonita conserta isso.
    const palavras = [...frase("Primeira", 20, 0), ...frase("Segunda", 20, 20)];
    for (const clipe of candidatosDeClipe(palavras)) {
      expect(clipe.texto.trim(), clipe.texto).toMatch(/[.!?…]$/);
    }
  });

  it("sem pontuação nenhuma, não inventa corte", () => {
    const palavras = falar("uma fala longa sem nenhum ponto final em lugar nenhum ".repeat(20));
    expect(candidatosDeClipe(palavras)).toEqual([]);
    expect(motivoDeNaoTerClipe(palavras)).toBe("sem-pontuacao");
  });
});

describe("a duração", () => {
  it("respeita o mínimo e o máximo", () => {
    const palavras = [...frase("Um", 20, 0), ...frase("Dois", 20, 20), ...frase("Tres", 20, 40)];
    for (const clipe of candidatosDeClipe(palavras, { minSegundos: 15, maxSegundos: 45 })) {
      expect(clipe.segundos).toBeGreaterThanOrEqual(15);
      expect(clipe.segundos).toBeLessThanOrEqual(45);
    }
  });

  it("vídeo curto demais não vira Short, e o motivo é dito", () => {
    expect(motivoDeNaoTerClipe(falar("Fala curta demais."))).toBe("video-curto");
  });

  it("transcrição vazia é diferente de vídeo curto — o conserto é outro", () => {
    // Sem transcrição, tentar outro serviço resolve. Vídeo curto não tem
    // conserto pelo botão.
    expect(motivoDeNaoTerClipe([])).toBe("sem-transcricao");
    expect(motivoDeNaoTerClipe(undefined as never)).toBe("sem-transcricao");
  });

  it("havendo clipe, não há motivo de erro", () => {
    const palavras = [...frase("Um", 20, 0), ...frase("Dois", 20, 20)];
    expect(motivoDeNaoTerClipe(palavras)).toBeNull();
  });
});

describe("a pontuação mede aproveitamento, e é explicável", () => {
  it("TODO CLIPE DIZ POR QUE RECEBEU A NOTA", () => {
    // Uma nota que ninguém consegue explicar é uma nota em que ninguém deveria
    // confiar. A tela precisa poder mostrar o porquê.
    const palavras = [...frase("Por que isso acontece", 25, 0), ...frase("Segunda", 25, 25)];
    const clipes = candidatosDeClipe(palavras);
    expect(clipes.length).toBeGreaterThan(0);
    expect(clipes[0].motivos.length).toBeGreaterThan(0);
    expect(clipes[0].pontuacao).toBeGreaterThan(0);
    expect(clipes[0].pontuacao).toBeLessThanOrEqual(100);
  });

  it("abertura com pergunta pontua acima da mesma fala sem pergunta", () => {
    const comGancho = candidatosDeClipe([...frase("Por que ninguém fala disso", 25, 0)]);
    const semGancho = candidatosDeClipe([...frase("Bom então continuando daqui", 25, 0)]);
    expect(comGancho[0].motivos).toContain("gancho");
    expect(semGancho[0]?.motivos ?? []).not.toContain("gancho");
    expect(comGancho[0].pontuacao).toBeGreaterThan(semGancho[0].pontuacao);
  });

  it("SILÊNCIO LONGO NO MEIO DERRUBA A NOTA — é o defeito que mais aparece", () => {
    const seguido = [...frase("Uma", 25, 0)];
    // A mesma fala, com oito segundos de nada no meio.
    const comBuraco = [...frase("Uma", 12, 0), ...frase("Continuando", 12, 28)];

    const notaSeguida = candidatosDeClipe(seguido)[0]?.pontuacao ?? 0;
    const comSilencio = candidatosDeClipe(comBuraco, { maxSegundos: 60 }).find((c) =>
      c.motivos.includes("silencio-longo"),
    );
    expect(comSilencio, "esperava um candidato com silêncio longo").toBeTruthy();
    expect(comSilencio!.pontuacao).toBeLessThan(notaSeguida);
  });

  it("a nota fica sempre entre 0 e 100", () => {
    const palavras = [...frase("Por que o segredo que ninguém conta", 30, 0), ...frase("Outra", 30, 30)];
    for (const clipe of candidatosDeClipe(palavras)) {
      expect(clipe.pontuacao).toBeGreaterThanOrEqual(0);
      expect(clipe.pontuacao).toBeLessThanOrEqual(100);
    }
  });
});

describe("os clipes escolhidos", () => {
  const longo = [
    ...frase("Por que isso importa", 25, 0),
    ...frase("Segunda parte da conversa", 25, 25),
    ...frase("Terceira parte da conversa", 25, 50),
    ...frase("Quarta parte da conversa", 25, 75),
  ];

  it("NÃO SE SOBREPÕEM — cinco Shorts do mesmo minuto são cinco vídeos iguais", () => {
    // Publicar isso é a maneira mais rápida de a plataforma tratar o canal
    // como repetitivo.
    const clipes = melhoresClipes(longo, { quantos: 4 });
    expect(clipes.length).toBeGreaterThan(1);
    for (let i = 1; i < clipes.length; i++) {
      expect(clipes[i].inicio, `clipe ${i} começa antes do anterior terminar`).toBeGreaterThanOrEqual(
        clipes[i - 1].fim,
      );
    }
  });

  it("vêm em ordem de tempo, que é como a pessoa revisa", () => {
    const clipes = melhoresClipes(longo, { quantos: 3 });
    const inicios = clipes.map((c) => c.inicio);
    expect([...inicios].sort((a, b) => a - b)).toEqual(inicios);
  });

  it("respeita quantos foram pedidos", () => {
    expect(melhoresClipes(longo, { quantos: 2 }).length).toBeLessThanOrEqual(2);
    expect(melhoresClipes(longo, { quantos: 0 }).length).toBe(0);
  });

  it("sem material, devolve lista vazia em vez de quebrar", () => {
    expect(melhoresClipes([])).toEqual([]);
    expect(melhoresClipes(falar("Curto."))).toEqual([]);
  });

  it("os tempos são números utilizáveis por um corte de vídeo", () => {
    // Vão direto para o ffmpeg: NaN ou negativo aqui vira comando inválido e
    // um erro incompreensível dez minutos depois.
    for (const clipe of melhoresClipes(longo)) {
      expect(Number.isFinite(clipe.inicio)).toBe(true);
      expect(Number.isFinite(clipe.fim)).toBe(true);
      expect(clipe.inicio).toBeGreaterThanOrEqual(0);
      expect(clipe.fim).toBeGreaterThan(clipe.inicio);
    }
  });
});
