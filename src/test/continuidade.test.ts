import { describe, it, expect } from "vitest";
import {
  ELENCO_VAZIO,
  elencoAtivo,
  elementosSemDescricao,
  importarElenco,
  promptDeContinuidade,
  sufixoDeContinuidade,
  type Elenco,
} from "../../cf-shared/continuidade";

// Continuity Lock. O que estes testes protegem é o mecanismo em si: a
// continuidade vem da REPETIÇÃO LITERAL da mesma descrição em todas as cenas.
// Qualquer variação — resumo, reordenação, tradução — produz uma pessoa
// diferente, porque para o modelo é outra descrição.

const ana = {
  id: "p1",
  tipo: "personagem" as const,
  nome: "Ana",
  descricao: "a woman in her 30s with short dark hair and a red leather jacket",
};
const loja = {
  id: "c1",
  tipo: "cenario" as const,
  nome: "Loja",
  descricao: "a small coffee shop with warm wooden interior",
};
const caneca = {
  id: "o1",
  tipo: "objeto" as const,
  nome: "Caneca",
  descricao: "a white ceramic mug with a blue logo",
};

const elenco = (extra: Partial<Elenco> = {}): Elenco => ({
  elementos: [ana, loja, caneca],
  travas: {},
  ...extra,
});

describe("a descrição entra no prompt sem ser alterada", () => {
  it("O TEXTO É LITERAL — é isso que faz o personagem continuar o mesmo", () => {
    // Se este teste um dia falhar porque alguém "melhorou" a frase, a
    // continuidade quebra: o modelo desenha outra pessoa.
    const texto = promptDeContinuidade(elenco());
    expect(texto).toContain(ana.descricao);
    expect(texto).toContain(loja.descricao);
    expect(texto).toContain(caneca.descricao);
  });

  it("a mesma chamada devolve exatamente o mesmo texto", () => {
    const primeiro = promptDeContinuidade(elenco());
    for (let i = 0; i < 5; i++) expect(promptDeContinuidade(elenco())).toBe(primeiro);
  });

  it("a ordem é quem, o quê, onde — sujeito primeiro", () => {
    const texto = promptDeContinuidade(elenco());
    expect(texto.indexOf(ana.descricao)).toBeLessThan(texto.indexOf(caneca.descricao));
    expect(texto.indexOf(caneca.descricao)).toBeLessThan(texto.indexOf(loja.descricao));
  });
});

describe("as travas", () => {
  it("travar rosto e roupa reforça o personagem", () => {
    const texto = promptDeContinuidade(elenco({ travas: { rosto: true, roupa: true } }));
    expect(texto).toContain("exact same face");
    expect(texto).toContain("exact same outfit");
  });

  it("A TRAVA DE ROSTO NÃO GRUDA NO CENÁRIO — instrução sem dono vira imagem estranha", () => {
    // "mesmo rosto exato" junto da descrição de uma cafeteria faria o modelo
    // tentar pôr um rosto no lugar, e ninguém entenderia por quê.
    const texto = promptDeContinuidade({
      elementos: [loja],
      travas: { rosto: true, roupa: true },
    });
    expect(texto).not.toContain("exact same face");
    expect(texto).not.toContain("exact same outfit");
  });

  it("cada trava só alcança o tipo a que pertence", () => {
    const soCenario = promptDeContinuidade({ elementos: [loja], travas: { cenario: true } });
    expect(soCenario).toContain("same location");

    const soObjeto = promptDeContinuidade({ elementos: [caneca], travas: { objetos: true } });
    expect(soObjeto).toContain("same props");
    expect(soObjeto).not.toContain("same location");
  });

  it("sem trava nenhuma, a descrição vai sozinha — e continua funcionando", () => {
    const texto = promptDeContinuidade(elenco());
    expect(texto).toContain(ana.descricao);
    expect(texto).not.toContain("exact same face");
  });
});

describe("quem não está na cena não entra no prompt", () => {
  it("DESCREVER ALGUÉM AUSENTE É PEDIR PARA O MODELO COLOCÁ-LO LÁ", () => {
    // É o erro mais caro: uma cena que era do produto sozinho volta com uma
    // pessoa dentro, porque a descrição da pessoa foi junto.
    const texto = promptDeContinuidade(elenco(), ["o1"]);
    expect(texto).toContain(caneca.descricao);
    expect(texto).not.toContain(ana.descricao);
    expect(texto).not.toContain(loja.descricao);
  });

  it("lista vazia de presentes não traz ninguém", () => {
    expect(promptDeContinuidade(elenco(), [])).toBe("");
  });

  it("sem filtro, todos entram", () => {
    expect(promptDeContinuidade(elenco())).toContain(ana.descricao);
  });
});

describe("a nota fixa", () => {
  it("entra por último, depois de todo o resto", () => {
    const texto = promptDeContinuidade(elenco({ notaFixa: "no people in the background" }));
    expect(texto.endsWith("no people in the background")).toBe(true);
  });

  it("nota só de espaço não vira sujeira no prompt", () => {
    expect(promptDeContinuidade({ elementos: [], travas: {}, notaFixa: "   " })).toBe("");
  });
});

describe("o sufixo é colável", () => {
  it("SEM ELENCO, não sobra pontuação solta", () => {
    // ". " no fim de um prompt é lido pelo modelo como frase cortada.
    expect(sufixoDeContinuidade(null)).toBe("");
    expect(sufixoDeContinuidade(ELENCO_VAZIO)).toBe("");
    expect(sufixoDeContinuidade({ elementos: [{ ...ana, descricao: "  " }], travas: {} })).toBe("");
  });

  it("com elenco, cola direto no fim de um prompt", () => {
    const sufixo = sufixoDeContinuidade({ elementos: [ana], travas: {} });
    expect(`uma cena${sufixo}`).toBe(`uma cena. ${ana.descricao}`);
  });
});

describe("importar o elenco do episódio anterior", () => {
  it("copia a aparência, mas com ids NOVOS", () => {
    // Ids compartilhados fariam uma edição no episódio 2 mudar o episódio 1,
    // que já foi publicado. A continuidade que se quer é da aparência.
    let n = 0;
    const copia = importarElenco(elenco({ travas: { rosto: true }, notaFixa: "golden hour" }), () => `novo${++n}`);

    expect(copia.elementos.map((e) => e.id)).toEqual(["novo1", "novo2", "novo3"]);
    expect(copia.elementos.map((e) => e.descricao)).toEqual([ana.descricao, loja.descricao, caneca.descricao]);
    expect(copia.travas.rosto).toBe(true);
    expect(copia.notaFixa).toBe("golden hour");
  });

  it("O ORIGINAL NÃO É TOCADO", () => {
    const original = elenco({ travas: { rosto: true } });
    const copia = importarElenco(original, () => "x");
    copia.elementos[0].descricao = "outra pessoa";
    copia.travas.rosto = false;
    expect(original.elementos[0].descricao).toBe(ana.descricao);
    expect(original.travas.rosto).toBe(true);
  });

  it("importar de nada devolve elenco vazio, e não quebra", () => {
    expect(importarElenco(null, () => "x").elementos).toEqual([]);
    expect(importarElenco(undefined, () => "x").travas).toEqual({});
  });
});

describe("avisar quando a continuidade está ligada mas não faz nada", () => {
  it("ELEMENTO SEM DESCRIÇÃO É O CASO QUE MAIS ENGANA", () => {
    // Aparece na lista, dá a impressão de que a continuidade está ligada, e
    // não entra em prompt nenhum porque não há o que dizer.
    const meio = { elementos: [ana, { ...loja, descricao: "" }], travas: {} };
    expect(elementosSemDescricao(meio).map((e) => e.nome)).toEqual(["Loja"]);
  });

  it("elenco ativo é o que chega a virar texto", () => {
    expect(elencoAtivo(elenco())).toBe(true);
    expect(elencoAtivo(ELENCO_VAZIO)).toBe(false);
    expect(elencoAtivo(null)).toBe(false);
    expect(elencoAtivo({ elementos: [{ ...ana, descricao: " " }], travas: { rosto: true } })).toBe(false);
  });
});
