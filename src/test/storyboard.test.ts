import { describe, it, expect } from "vitest";
import {
  aprovada,
  aprovarTodas,
  cenasParaGerar,
  definirAprovacao,
  motivoParaNaoGerar,
  moverCena,
  duplicarCena,
  removerCena,
  resumirStoryboard,
  type CartaoDoStoryboard,
} from "../../cf-shared/storyboard";

// Storyboard. Cada cena que escapa daqui é uma chamada de API paga com a chave
// DO CLIENTE — então os testes aqui são sobre dinheiro, não sobre interface.

const cartao = (indice: number, extra: Partial<CartaoDoStoryboard> = {}): CartaoDoStoryboard => ({
  indice,
  headline: `Cena ${indice + 1}`,
  segundos: 5,
  ...extra,
});

describe("cena nasce aprovada", () => {
  it("SEM RESPOSTA CONTA COMO SIM — projeto antigo não aparece recusado", () => {
    // Cena salva antes de existir storyboard não tem o campo. Tratá-la como
    // pendente faria um projeto antigo abrir com tudo recusado.
    expect(aprovada({ aprovada: undefined })).toBe(true);
    expect(aprovada({})).toBe(true);
    expect(aprovada({ aprovada: true })).toBe(true);
    expect(aprovada({ aprovada: false })).toBe(false);
  });
});

describe("o que a geração vai processar — e cobrar", () => {
  it("cena recusada NÃO é gerada", () => {
    const cartoes = [cartao(0), cartao(1, { aprovada: false }), cartao(2)];
    expect(cenasParaGerar(cartoes).map((c) => c.indice)).toEqual([0, 2]);
  });

  it("CENA QUE JÁ TEM MÍDIA NÃO É REGERADA — pagar duas vezes pelo mesmo resultado", () => {
    // E às vezes receber um pior: a segunda geração não é a mesma imagem.
    const cartoes = [cartao(0, { mediaUrl: "https://x/1.jpg" }), cartao(1)];
    expect(cenasParaGerar(cartoes).map((c) => c.indice)).toEqual([1]);
  });

  it("refazer explícito traz a cena de volta — mas só a pedida", () => {
    const cartoes = [cartao(0, { mediaUrl: "https://x/1.jpg" }), cartao(1, { mediaUrl: "https://x/2.jpg" })];
    expect(cenasParaGerar(cartoes, { refazer: [0] }).map((c) => c.indice)).toEqual([0]);
  });

  it("refazer NÃO ressuscita cena recusada", () => {
    // Pedir "de novo" numa cena que a pessoa tirou do vídeo seria gastar com
    // algo que ela decidiu não usar.
    const cartoes = [cartao(0, { mediaUrl: "https://x/1.jpg", aprovada: false })];
    expect(cenasParaGerar(cartoes, { refazer: [0] })).toEqual([]);
  });
});

describe("o resumo que a tela mostra antes do clique", () => {
  it('conta o que vai custar, e não só "as cenas"', () => {
    // "Gerar cenas" esconde quantas chamadas de API saem. Com a chave do
    // cliente, isso é informação de preço.
    const cartoes = [
      cartao(0, { mediaUrl: "https://x/1.jpg" }),
      cartao(1),
      cartao(2),
      cartao(3, { aprovada: false }),
    ];
    expect(resumirStoryboard(cartoes)).toEqual({
      total: 4,
      aprovadas: 3,
      reaproveitadas: 1,
      aGerar: 2,
      segundos: 15,
    });
  });

  it("a duração é a das APROVADAS — é o vídeo que vai sair", () => {
    const cartoes = [cartao(0, { segundos: 6 }), cartao(1, { segundos: 4, aprovada: false })];
    expect(resumirStoryboard(cartoes).segundos).toBe(6);
  });

  it("storyboard vazio não quebra a conta", () => {
    expect(resumirStoryboard([])).toEqual({
      total: 0,
      aprovadas: 0,
      reaproveitadas: 0,
      aGerar: 0,
      segundos: 0,
    });
  });

  it("duração quebrada não vira NaN na tela", () => {
    const cartoes = [cartao(0, { segundos: Number.NaN }), cartao(1, { segundos: 3 })];
    expect(resumirStoryboard(cartoes).segundos).toBe(3);
  });
});

describe("aprovar e recusar", () => {
  it("muda só a cena pedida", () => {
    const cartoes = [cartao(0), cartao(1), cartao(2)];
    const depois = definirAprovacao(cartoes, 1, false);
    expect(depois.map(aprovada)).toEqual([true, false, true]);
  });

  it("DEVOLVE LISTA NOVA — mutar no lugar é o 'cliquei e não mudou nada'", () => {
    const cartoes = [cartao(0)];
    const depois = definirAprovacao(cartoes, 0, false);
    expect(depois).not.toBe(cartoes);
    expect(cartoes[0].aprovada).toBeUndefined();
  });

  it("aprovar todas traz de volta o que foi recusado", () => {
    const cartoes = [cartao(0, { aprovada: false }), cartao(1, { aprovada: false })];
    expect(aprovarTodas(cartoes).map(aprovada)).toEqual([true, true]);
  });

  it("índice que não existe não muda nada e não quebra", () => {
    const cartoes = [cartao(0)];
    expect(definirAprovacao(cartoes, 99, false).map(aprovada)).toEqual([true]);
  });
});

describe("o botão desabilitado tem MOTIVO", () => {
  it("cada caso tem um nome, para a tela poder explicar", () => {
    // Botão que não faz nada quando clicado é como uma interface ensina a não
    // confiar nela.
    expect(motivoParaNaoGerar([])).toBe("sem-cenas");
    expect(motivoParaNaoGerar([cartao(0, { aprovada: false })])).toBe("nenhuma-aprovada");
    expect(motivoParaNaoGerar([cartao(0, { mediaUrl: "https://x/1.jpg" })])).toBe("todas-ja-geradas");
  });

  it("havendo o que gerar, não há motivo para travar", () => {
    expect(motivoParaNaoGerar([cartao(0)])).toBeNull();
    expect(motivoParaNaoGerar([cartao(0, { mediaUrl: "https://x/1.jpg" })], { refazer: [0] })).toBeNull();
  });
});


describe("controles do editor de cenas", () => {
  it("move sem perder nenhuma cena e sem mutar a lista original", () => {
    const cenas = ["gancho", "conteúdo", "fechamento"];
    const depois = moverCena(cenas, 1, -1);
    expect(depois).toEqual(["conteúdo", "gancho", "fechamento"]);
    expect(cenas).toEqual(["gancho", "conteúdo", "fechamento"]);
  });

  it("não move para fora da timeline", () => {
    const cenas = ["gancho", "fechamento"];
    expect(moverCena(cenas, 0, -1)).toBe(cenas);
    expect(moverCena(cenas, 1, 1)).toBe(cenas);
  });

  it("duplica a cena como objeto independente e respeita o limite", () => {
    const cenas = [{ nome: "produto", aprovada: true }];
    const depois = duplicarCena(cenas, 0, 2);
    expect(depois).toEqual([
      { nome: "produto", aprovada: true },
      { nome: "produto", aprovada: true },
    ]);
    expect(depois[1]).not.toBe(cenas[0]);
    expect(duplicarCena(depois, 0, 2)).toBe(depois);
  });

  it("remove somente a cena escolhida", () => {
    const cenas = ["a", "b", "c"];
    expect(removerCena(cenas, 1)).toEqual(["a", "c"]);
    expect(removerCena(cenas, 99)).toBe(cenas);
  });
});
