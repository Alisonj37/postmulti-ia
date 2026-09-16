import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { Film } from "lucide-react";
import { CabecalhoDaPagina, EstadoDeCarregando, EstadoDeErro } from "../components/CascaDaPagina";

// A casca comum das telas. O que estes testes protegem não é o visual — é a
// CONSISTÊNCIA: o produto parecer uma coisa só, e não uma coleção de telas
// escritas em dias diferentes.

describe("o cabeçalho da página", () => {
  it("mostra título, subtítulo e ações", () => {
    render(
      <CabecalhoDaPagina
        titulo="Biblioteca de Mídia"
        subtitulo="Tudo que você já gerou"
        Icone={Film}
        acoes={<button>Enviar</button>}
      />,
    );
    expect(screen.getByRole("heading", { name: /Biblioteca de Mídia/ })).toBeTruthy();
    expect(screen.getByText("Tudo que você já gerou")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enviar" })).toBeTruthy();
  });

  it("funciona sem subtítulo, sem ícone e sem ações", () => {
    // Nem toda tela tem os três, e a que não tem não pode quebrar.
    render(<CabecalhoDaPagina titulo="Só o título" />);
    expect(screen.getByRole("heading", { name: "Só o título" })).toBeTruthy();
  });

  it("TÍTULO COMPRIDO NÃO EMPURRA OS BOTÕES PARA FORA DA TELA", () => {
    // Foi assim que o cabeçalho quebrou no celular antes: sem truncar e sem
    // shrink-0, o título empurrava o resto para fora.
    const { container } = render(
      <CabecalhoDaPagina titulo={"Um título absurdamente comprido ".repeat(6)} acoes={<button>Ação</button>} />,
    );
    expect(container.querySelector("h1 .truncate")).toBeTruthy();
    expect(container.querySelector(".shrink-0")).toBeTruthy();
  });
});

describe("carregando", () => {
  it("PODE DIZER O QUE ESTÁ CARREGANDO — 'carregando' e 'travou' são iguais na tela", () => {
    // A diferença entre os dois é o que decide se a pessoa espera mais dez
    // segundos ou recarrega a página.
    render(<EstadoDeCarregando texto="Buscando suas contas..." />);
    expect(screen.getByText("Buscando suas contas...")).toBeTruthy();
  });

  it("é anunciado para quem usa leitor de tela", () => {
    render(<EstadoDeCarregando />);
    expect(screen.getByRole("status")).toBeTruthy();
  });
});

describe("erro", () => {
  it("diz o que houve e oferece tentar de novo", () => {
    const tentar = vi.fn();
    render(
      <EstadoDeErro
        titulo="Não deu para carregar"
        detalhe="A conexão caiu no meio."
        aoTentarDeNovo={tentar}
        rotuloTentarDeNovo="Tentar de novo"
      />,
    );
    expect(screen.getByText("Não deu para carregar")).toBeTruthy();
    expect(screen.getByText("A conexão caiu no meio.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Tentar de novo/ }));
    expect(tentar).toHaveBeenCalledOnce();
  });

  it("SEM COMO TENTAR DE NOVO, não mostra um botão que não faz nada", () => {
    render(<EstadoDeErro titulo="Erro" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("é anunciado de imediato: interrompe o que a pessoa ia fazer", () => {
    render(<EstadoDeErro titulo="Erro" />);
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});

describe("as telas usam a casca em vez de cada uma inventar a sua", () => {
  // Um componente que ninguém usa não padroniza nada. Este teste é o que
  // impede a casca de virar código morto enquanto as telas seguem cada uma
  // com o seu cabeçalho.
  const TELAS = [
    "Accounts",
    "Profiles",
    "Automations",
    "CommentAutomations",
    "MediaLibrary",
    "ScrapingHub",
    "ContentStudio",
    "Status",
  ];

  it("as telas convertidas importam o cabeçalho comum", () => {
    for (const tela of TELAS) {
      const fonte = readFileSync(`src/pages/${tela}.tsx`, "utf-8");
      expect(fonte, `${tela} não usa CabecalhoDaPagina`).toContain("CabecalhoDaPagina");
    }
  });

  it("e não sobrou <h1> à mão nelas", () => {
    // Um <h1> solto é uma tela que voltou a divergir das outras.
    for (const tela of TELAS) {
      const fonte = readFileSync(`src/pages/${tela}.tsx`, "utf-8");
      expect(fonte, `${tela} ainda tem <h1> próprio`).not.toContain("<h1");
    }
  });
});
