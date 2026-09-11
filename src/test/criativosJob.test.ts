// O estado de um job de criativos é DERIVADO das peças, nunca guardado.
// Estes testes trancam a derivação porque ela decide o que a pessoa vê: dizer
// "falhou" quando quatro de seis saíram esconde quatro imagens pagas, e dizer
// "pronto" quando não há peça nenhuma é uma mentira vazia.

import { describe, it, expect } from "vitest";
import {
  estadoDoJob,
  urlsProntas,
  recadoDoJob,
  type PecaDoCriativo,
} from "../../cf-shared/criativosJob";

const gerando = (taskId: string): PecaDoCriativo => ({
  taskId,
  prompt: "anúncio",
  estado: "gerando",
});
const pronta = (taskId: string, url: string): PecaDoCriativo => ({
  taskId,
  prompt: "anúncio",
  estado: "pronta",
  url,
});
const falhou = (taskId: string): PecaDoCriativo => ({
  taskId,
  prompt: "anúncio",
  estado: "falhou",
  erro: "O Kie.ai recusou a tarefa.",
});

describe("estadoDoJob", () => {
  it("sem peça nenhuma é falha, não é 'pronto' por vacuidade", () => {
    // `every` numa lista vazia devolve true. Se a derivação fosse escrita
    // assim, um job que nunca conseguiu criar uma tarefa se anunciaria pronto.
    expect(estadoDoJob([])).toBe("falhou");
  });

  it("uma peça ainda gerando mantém o job inteiro gerando", () => {
    expect(estadoDoJob([pronta("a", "u"), gerando("b")])).toBe("gerando");
  });

  it("gerando vence até quando outra já falhou", () => {
    // A falha de uma peça não encerra o job: as outras continuam no Kie.ai.
    expect(estadoDoJob([falhou("a"), gerando("b")])).toBe("gerando");
  });

  it("todas prontas é 'pronto'", () => {
    expect(estadoDoJob([pronta("a", "u1"), pronta("b", "u2")])).toBe("pronto");
  });

  it("parte pronta e parte falhada é 'parcial', não 'falhou'", () => {
    const estado = estadoDoJob([pronta("a", "u"), falhou("b"), falhou("c")]);
    expect(estado, "uma pronta entre falhas ainda é entrega").toBe("parcial");
  });

  it("todas falhadas é 'falhou'", () => {
    expect(estadoDoJob([falhou("a"), falhou("b")])).toBe("falhou");
  });
});

describe("urlsProntas", () => {
  it("devolve só as prontas, na ordem em que foram pedidas", () => {
    const pecas = [pronta("a", "u1"), falhou("b"), pronta("c", "u3")];
    expect(urlsProntas(pecas)).toEqual(["u1", "u3"]);
  });

  it("ignora uma peça marcada pronta que ficou sem url", () => {
    // Defesa contra um estado que não deveria existir: publicar `undefined`
    // como media_url quebraria a publicação lá na frente, longe daqui.
    const semUrl: PecaDoCriativo = { taskId: "a", prompt: "p", estado: "pronta" };
    expect(urlsProntas([semUrl, pronta("b", "u2")])).toEqual(["u2"]);
  });
});

describe("recadoDoJob", () => {
  it("enquanto gera, diz quantas faltam e manda esperar", () => {
    // Sem o intervalo explícito, um assistente consulta em laço fechado.
    const recado = recadoDoJob([pronta("a", "u"), gerando("b"), gerando("c")]);
    expect(recado).toContain("2 de 3");
    expect(recado).toMatch(/segundos/);
  });

  it("no parcial, conta as prontas E as falhadas", () => {
    // Só "2 prontas" deixaria a pessoa sem saber que pediu mais.
    const recado = recadoDoJob([pronta("a", "u1"), pronta("b", "u2"), falhou("c")]);
    expect(recado).toContain("2 de 3");
    expect(recado).toContain("1");
    expect(recado).toMatch(/falharam/);
  });

  it("na falha total, aponta onde olhar em vez de só dizer que falhou", () => {
    const recado = recadoDoJob([falhou("a")]);
    expect(recado).toMatch(/Kie\.ai/);
    expect(recado, "saldo é a causa comum e vale dizer").toMatch(/saldo/i);
  });

  it("no sucesso, avisa que os links do gerador expiram", () => {
    const recado = recadoDoJob([pronta("a", "u1"), pronta("b", "u2")]);
    expect(recado).toMatch(/expiram/);
  });
});
