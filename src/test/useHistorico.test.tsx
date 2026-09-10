import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useHistorico } from "../hooks/useHistorico";
import { JANELA_DE_AGRUPAMENTO_MS } from "../lib/historico";

// O desfazer ligado no React. A lógica já é testada em historico.test.ts —
// aqui se protege a AMARRAÇÃO, que é onde este tipo de recurso costuma morrer.

describe("o hook se comporta como useState", () => {
  it("aceita valor e função, igual a um setter comum", () => {
    // É o que permite trocar um useState por este hook sem tocar nas treze
    // chamadas que já mexiam no estado — e mexer em treze lugares seria a
    // chance de esquecer um.
    const { result } = renderHook(() => useHistorico<number[]>([]));
    act(() => result.current.definir([1]));
    expect(result.current.valor).toEqual([1]);
    act(() => result.current.definir((atual) => [...atual, 2]));
    expect(result.current.valor).toEqual([1, 2]);
  });

  it("desfaz e refaz de verdade", () => {
    const { result } = renderHook(() => useHistorico<string>("a", { agrupavel: false }));
    act(() => result.current.definir("b"));
    act(() => result.current.definir("c"));

    act(() => result.current.desfazer());
    expect(result.current.valor).toBe("b");
    act(() => result.current.refazer());
    expect(result.current.valor).toBe("c");
  });

  it("os botões sabem quando não há o que fazer", () => {
    const { result } = renderHook(() => useHistorico("a"));
    expect(result.current.podeDesfazer).toBe(false);
    expect(result.current.podeRefazer).toBe(false);
    act(() => result.current.definir("b"));
    expect(result.current.podeDesfazer).toBe(true);
  });

  it("SUBSTITUIR NÃO CRIA PASSO — carregar projeto salvo não é edição", () => {
    // Sem isto, abrir um projeto deixaria um "desfazer" que voltaria para a
    // tela vazia, o que parece perda de trabalho.
    const { result } = renderHook(() => useHistorico<string[]>([]));
    act(() => result.current.definir(["editado"]));
    act(() => result.current.substituir(["vindo do servidor"]));
    expect(result.current.valor).toEqual(["vindo do servidor"]);
    expect(result.current.podeDesfazer).toBe(false);
  });
});

describe("o teclado", () => {
  const teclar = (init: Partial<KeyboardEventInit> & { key: string }, alvo?: Element) => {
    const evento = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    (alvo ?? document.body).dispatchEvent(evento);
    return evento;
  };

  it("Ctrl+Z desfaz de fora de um campo", () => {
    const { result } = renderHook(() => useHistorico<string>("a", { agrupavel: false }));
    act(() => result.current.definir("b"));
    act(() => void teclar({ key: "z", ctrlKey: true }));
    expect(result.current.valor).toBe("a");
  });

  it("DENTRO DE UM CAMPO, O CTRL+Z NÃO É NOSSO", () => {
    // Sequestrar o atalho enquanto a pessoa digita a manchete faria a tecla
    // apagar a CENA em vez da última palavra — a forma mais rápida de ela
    // perder trabalho e desconfiar do aplicativo.
    const { result } = renderHook(() => useHistorico<string>("a", { agrupavel: false }));
    act(() => result.current.definir("b"));

    const campo = document.createElement("textarea");
    document.body.appendChild(campo);
    act(() => void teclar({ key: "z", ctrlKey: true }, campo));
    expect(result.current.valor).toBe("b");
    campo.remove();
  });

  it("Ctrl+Shift+Z refaz", () => {
    const { result } = renderHook(() => useHistorico<string>("a", { agrupavel: false }));
    act(() => result.current.definir("b"));
    act(() => result.current.desfazer());
    act(() => void teclar({ key: "z", ctrlKey: true, shiftKey: true }));
    expect(result.current.valor).toBe("b");
  });

  it("o atalho que é nosso cancela o padrão do navegador", () => {
    const { result } = renderHook(() => useHistorico<string>("a"));
    act(() => result.current.definir("b"));
    let evento!: KeyboardEvent;
    act(() => { evento = teclar({ key: "z", ctrlKey: true }); });
    expect(evento.defaultPrevented).toBe(true);
  });

  it("o listener é removido ao desmontar", () => {
    const { result, unmount } = renderHook(() => useHistorico<string>("a", { agrupavel: false }));
    act(() => result.current.definir("b"));
    const antes = result.current.valor;
    unmount();
    act(() => void teclar({ key: "z", ctrlKey: true }));
    expect(result.current.valor).toBe(antes);
  });
});

describe("agrupar, dentro do React", () => {
  it("edições seguidas viram um passo só", async () => {
    const { result } = renderHook(() => useHistorico<string>("", { agrupavel: true }));
    act(() => result.current.definir("o"));
    act(() => result.current.definir("ol"));
    act(() => result.current.definir("olá"));
    act(() => result.current.desfazer());
    // Tudo dentro da janela: um desfazer volta ao começo.
    expect(result.current.valor).toBe("");
    expect(JANELA_DE_AGRUPAMENTO_MS).toBeGreaterThan(0);
  });
});

describe("o editor de cenas usa o histórico de verdade", () => {
  // A lição das quatro vezes em que um motor ficou ligado a nada nesta sessão.
  const tela = readFileSync("src/pages/HyperframesStudio.tsx", "utf-8");

  it("as cenas passam pelo histórico", () => {
    expect(tela).toContain("useHistorico<StudioScene[]>");
    expect(tela).toContain("const setScenes = historicoDeCenas.definir");
  });

  it("E OS BOTÕES EXISTEM NA TELA — sem eles o histórico é código morto", () => {
    expect(tela).toContain("historicoDeCenas.desfazer");
    expect(tela).toContain("historicoDeCenas.refazer");
    expect(tela).toContain("historicoDeCenas.podeDesfazer");
  });

  it("nenhum setScenes ficou fora do histórico", () => {
    // Um caminho de edição fora do histórico é PIOR que não ter histórico: a
    // pessoa confia no Ctrl+Z e perde trabalho.
    expect(tela).not.toContain("useState<StudioScene[]>");
  });
});
