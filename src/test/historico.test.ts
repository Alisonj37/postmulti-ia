import { describe, it, expect } from "vitest";
import {
  JANELA_DE_AGRUPAMENTO_MS,
  MAXIMO_DE_PASSOS,
  acaoDoTeclado,
  desfazer,
  ehAtalhoNosso,
  empilhar,
  iniciar,
  podeDesfazer,
  podeRefazer,
  refazer,
} from "../lib/historico";

// Desfazer/refazer. O que estes testes protegem é a diferença entre um
// desfazer que a pessoa USA e um que ela desliga: agrupar a digitação, não
// estourar a memória, e nunca sequestrar o Ctrl+Z de dentro de um campo.

const t0 = 1_000_000;

describe("o básico", () => {
  it("começa sem passado nem futuro", () => {
    const h = iniciar("a", t0);
    expect(h.presente).toBe("a");
    expect(podeDesfazer(h)).toBe(false);
    expect(podeRefazer(h)).toBe(false);
  });

  it("empilha, desfaz e refaz", () => {
    let h = iniciar("a", t0);
    h = empilhar(h, "b", { agora: t0 + 5000 });
    h = empilhar(h, "c", { agora: t0 + 10000 });
    expect(h.presente).toBe("c");

    h = desfazer(h);
    expect(h.presente).toBe("b");
    h = desfazer(h);
    expect(h.presente).toBe("a");
    expect(podeDesfazer(h)).toBe(false);

    h = refazer(h);
    expect(h.presente).toBe("b");
    h = refazer(h);
    expect(h.presente).toBe("c");
    expect(podeRefazer(h)).toBe(false);
  });

  it("desfazer no começo e refazer no fim não quebram", () => {
    const h = iniciar("a", t0);
    expect(desfazer(h)).toBe(h);
    expect(refazer(h)).toBe(h);
  });
});

describe("agrupar a digitação", () => {
  it("CADA LETRA NÃO VIRA UM PASSO", () => {
    // Sem isto, desfazer uma vez apagaria uma letra. A pessoa quer voltar a
    // EDIÇÃO, não o caractere.
    let h = iniciar("", t0);
    for (let i = 1; i <= 10; i++) {
      h = empilhar(h, "x".repeat(i), { agrupavel: true, agora: t0 + i * 50 });
    }
    expect(h.presente).toBe("xxxxxxxxxx");
    // Um passo só: volta para o começo de tudo.
    h = desfazer(h);
    expect(h.presente).toBe("");
  });

  it("mas pausa longa começa um passo novo", () => {
    let h = iniciar("", t0);
    h = empilhar(h, "olá", { agrupavel: true, agora: t0 + 100 });
    h = empilhar(h, "olá mundo", { agrupavel: true, agora: t0 + 100 + JANELA_DE_AGRUPAMENTO_MS + 1 });
    expect(desfazer(h).presente).toBe("olá");
  });

  it("AÇÃO DISCRETA NUNCA SE FUNDE COM A DIGITAÇÃO", () => {
    // Fundir um clique de "apagar cena" com a digitação anterior faria um
    // único desfazer reverter as duas coisas — e isso assusta.
    let h = iniciar("texto", t0);
    h = empilhar(h, "texto editado", { agrupavel: true, agora: t0 + 50 });
    h = empilhar(h, "cena apagada", { agrupavel: false, agora: t0 + 80 });
    expect(desfazer(h).presente).toBe("texto editado");
  });

  it("o primeiro passo nunca funde — não há com o que fundir", () => {
    let h = iniciar("a", t0);
    h = empilhar(h, "b", { agrupavel: true, agora: t0 + 10 });
    expect(desfazer(h).presente).toBe("a");
  });
});

describe("o teto da pilha", () => {
  it("NÃO CRESCE SEM FIM — cada passo é uma lista de cenas com URLs", () => {
    let h = iniciar(0, t0);
    for (let i = 1; i <= MAXIMO_DE_PASSOS + 30; i++) {
      h = empilhar(h, i, { agora: t0 + i * 5000 });
    }
    expect(h.passado.length).toBeLessThanOrEqual(MAXIMO_DE_PASSOS);
  });

  it("descarta o MAIS ANTIGO, que é o que menos importa agora", () => {
    let h = iniciar(0, t0);
    for (let i = 1; i <= MAXIMO_DE_PASSOS + 5; i++) {
      h = empilhar(h, i, { agora: t0 + i * 5000 });
    }
    // O passo mais recente do passado continua sendo o penúltimo valor.
    expect(h.passado[h.passado.length - 1]).toBe(MAXIMO_DE_PASSOS + 4);
    expect(h.passado[0]).toBeGreaterThan(0);
  });
});

describe("o futuro morre na hora certa", () => {
  it("EDITAR DEPOIS DE DESFAZER APAGA O REFAZER", () => {
    // Manter aqueles "futuros" faria o botão restaurar um estado que nunca
    // existiu nessa linha do tempo.
    let h = iniciar("a", t0);
    h = empilhar(h, "b", { agora: t0 + 5000 });
    h = empilhar(h, "c", { agora: t0 + 10000 });
    h = desfazer(h);
    h = desfazer(h);
    expect(podeRefazer(h)).toBe(true);

    h = empilhar(h, "outro caminho", { agora: t0 + 20000 });
    expect(podeRefazer(h)).toBe(false);
  });

  it("o passo depois de um desfazer NÃO se funde com o de antes", () => {
    // Fundir ali misturaria duas linhas do tempo.
    let h = iniciar("a", t0);
    h = empilhar(h, "b", { agrupavel: true, agora: t0 + 10 });
    h = desfazer(h);
    h = empilhar(h, "c", { agrupavel: true, agora: t0 + 20 });
    expect(desfazer(h).presente).toBe("a");
  });
});

describe("estado repetido", () => {
  it("MUDANÇA QUE NÃO MUDA NADA NÃO VIRA PASSO", () => {
    // Um re-render que reescreve o mesmo estado encheria o histórico de
    // entradas idênticas, e desfazer pareceria não fazer nada.
    const lista = ["a"];
    let h = iniciar(lista, t0);
    h = empilhar(h, lista, { agora: t0 + 9999 });
    expect(podeDesfazer(h)).toBe(false);
  });
});

describe("o teclado", () => {
  it("entende os três atalhos", () => {
    expect(acaoDoTeclado({ key: "z", ctrlKey: true, metaKey: false, shiftKey: false })).toBe("desfazer");
    expect(acaoDoTeclado({ key: "z", ctrlKey: true, metaKey: false, shiftKey: true })).toBe("refazer");
    expect(acaoDoTeclado({ key: "y", ctrlKey: true, metaKey: false, shiftKey: false })).toBe("refazer");
  });

  it("funciona no Mac", () => {
    expect(acaoDoTeclado({ key: "z", ctrlKey: false, metaKey: true, shiftKey: false })).toBe("desfazer");
  });

  it("aceita maiúscula — Shift+Z chega como 'Z'", () => {
    expect(acaoDoTeclado({ key: "Z", ctrlKey: true, metaKey: false, shiftKey: true })).toBe("refazer");
  });

  it("ignora tecla sem modificador e outras letras", () => {
    expect(acaoDoTeclado({ key: "z", ctrlKey: false, metaKey: false, shiftKey: false })).toBeNull();
    expect(acaoDoTeclado({ key: "s", ctrlKey: true, metaKey: false, shiftKey: false })).toBeNull();
  });
});

describe("de quem é o Ctrl+Z", () => {
  const elemento = (tag: string, editavel = false) => {
    const el = document.createElement(tag);
    if (editavel) el.setAttribute("contenteditable", "true");
    return el;
  };

  it("DENTRO DE UM CAMPO, O DESFAZER É DO NAVEGADOR", () => {
    // Sequestrar Ctrl+Z enquanto a pessoa digita a manchete faria a tecla
    // apagar a CENA inteira em vez da última palavra — o oposto do que
    // qualquer editor faz, e a forma mais rápida de ela perder trabalho.
    expect(ehAtalhoNosso(elemento("input"))).toBe(false);
    expect(ehAtalhoNosso(elemento("textarea"))).toBe(false);
    expect(ehAtalhoNosso(elemento("select"))).toBe(false);
  });

  it("campo de texto rico também é do navegador", () => {
    const div = elemento("div", true);
    Object.defineProperty(div, "isContentEditable", { value: true });
    expect(ehAtalhoNosso(div)).toBe(false);
  });

  it("fora de campo, o atalho é nosso", () => {
    expect(ehAtalhoNosso(elemento("div"))).toBe(true);
    expect(ehAtalhoNosso(elemento("button"))).toBe(true);
    expect(ehAtalhoNosso(null)).toBe(true);
  });
});
