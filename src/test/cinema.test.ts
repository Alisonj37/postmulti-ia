import { describe, it, expect } from "vitest";
import {
  ABERTURAS,
  ANGULOS,
  CAMERAS,
  GRUPOS,
  LENTES,
  PLANOS,
  PROFUNDIDADES,
  frasePromptDeCinema,
  sufixoDeCinema,
} from "../../cf-shared/cinema";
import { pt } from "../locales/pt-BR";
import { en } from "../locales/en";

// Cinema Controls. O que estes testes protegem é a diferença entre um prompt
// que o modelo entende e um que ele lê como instrução truncada.

const TODAS = [...PLANOS, ...ANGULOS, ...LENTES, ...ABERTURAS, ...PROFUNDIDADES, ...CAMERAS];

describe("o catálogo", () => {
  it("todo item tem nome nos dois idiomas", () => {
    for (const opcao of TODAS) {
      expect(pt[opcao.nome as keyof typeof pt], `${opcao.id} sem português`).toBeTruthy();
      expect(en[opcao.nome as keyof typeof en], `${opcao.id} sem inglês`).toBeTruthy();
    }
    for (const grupo of GRUPOS) {
      expect(pt[grupo.titulo as keyof typeof pt], grupo.grupo).toBeTruthy();
      expect(en[grupo.titulo as keyof typeof en], grupo.grupo).toBeTruthy();
    }
  });

  it("O TERMO DO PROMPT ESTÁ EM INGLÊS, mesmo com a tela em português", () => {
    // Os modelos de imagem foram treinados com legendas em inglês: "plano
    // americano" entrega resultado pior que "medium full shot" até em modelos
    // que entendem português. A tela traduz; o prompt, não.
    const acentos = /[àáâãäçèéêëìíîïñòóôõöùúûü]/i;
    for (const opcao of TODAS) {
      expect(opcao.termo, `${opcao.id} tem acento — não parece inglês`).not.toMatch(acentos);
      expect(opcao.termo.trim(), opcao.id).toBe(opcao.termo);
      expect(opcao.termo.length, opcao.id).toBeGreaterThan(1);
    }
  });

  it("nenhum id repetido dentro do mesmo grupo", () => {
    for (const grupo of GRUPOS) {
      const ids = grupo.opcoes.map((o) => o.id);
      expect(new Set(ids).size, grupo.grupo).toBe(ids.length);
    }
  });
});

describe("a frase que vai para o prompt", () => {
  it("monta os termos escolhidos, na ordem fixa", () => {
    // A ordem não é estética: modelos pesam mais o começo do prompt, e o
    // enquadramento é o que mais muda a imagem.
    const frase = frasePromptDeCinema({
      camera: "orbit",
      lente: "85mm",
      plano: "closeup",
      abertura: "f1.4",
    });
    expect(frase).toBe("close-up, 85mm lens, f/1.4, orbit shot");
  });

  it("SEM ESCOLHA NENHUMA, não sobra vírgula solta no prompt", () => {
    // ", " no fim de um prompt é lido pelo modelo como instrução cortada.
    expect(frasePromptDeCinema({})).toBe("");
    expect(frasePromptDeCinema(undefined)).toBe("");
    expect(frasePromptDeCinema(null)).toBe("");
    expect(sufixoDeCinema({})).toBe("");
    expect(sufixoDeCinema(null)).toBe("");
  });

  it("com escolha, o sufixo já vem colável no fim de um prompt", () => {
    expect(sufixoDeCinema({ plano: "wide" })).toBe(", wide shot");
    expect("um gato" + sufixoDeCinema({ plano: "wide" })).toBe("um gato, wide shot");
  });

  it("ESCOLHA INVÁLIDA É IGNORADA, e não vai crua para o prompt", () => {
    // Um id que não existe indo cru viraria instrução sem sentido para o
    // modelo, e o resultado ruim não teria explicação na tela.
    expect(frasePromptDeCinema({ plano: "nao-existe" })).toBe("");
    expect(frasePromptDeCinema({ plano: "nao-existe", lente: "50mm" })).toBe("50mm lens");
  });

  it("todos os termos do catálogo funcionam de verdade", () => {
    for (const grupo of GRUPOS) {
      for (const opcao of grupo.opcoes) {
        expect(frasePromptDeCinema({ [grupo.grupo]: opcao.id }), opcao.id).toBe(opcao.termo);
      }
    }
  });
});
