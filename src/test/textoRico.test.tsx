import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TextoRico } from "@/components/TextoRico";

const mostrar = (texto: string) =>
  render(
    <MemoryRouter>
      <TextoRico texto={texto} />
    </MemoryRouter>,
  );

describe("TextoRico", () => {
  it("transforma **negrito** em ênfase de verdade", () => {
    const { container } = mostrar("revise **antes** de publicar");
    expect(container.querySelector("strong")?.textContent).toBe("antes");
    expect(container.textContent).toBe("revise antes de publicar");
  });

  it("transforma `código` em <code>", () => {
    const { container } = mostrar("marque `youtube.readonly` também");
    expect(container.querySelector("code")?.textContent).toBe("youtube.readonly");
  });

  it("liga [rótulo](/rota) a uma rota interna sem recarregar a página", () => {
    mostrar("veja a [Política de Privacidade](/privacidade)");
    const link = screen.getByRole("link", { name: "Política de Privacidade" });
    expect(link.getAttribute("href")).toBe("/privacidade");
  });

  it("usa <a> comum para endereço externo", () => {
    const { container } = mostrar("abra o [console](https://exemplo.test/x)");
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("https://exemplo.test/x");
  });

  // A regra que importa: marcação quebrada não pode virar HTML nem sumir da
  // tela. O pior resultado possível seria uma frase perdendo um pedaço porque
  // o tradutor esqueceu um asterisco.
  it("devolve marcação malformada como texto, sem perder nada", () => {
    for (const texto of ["um ** asterisco solto", "cerca ` sozinha", "[link sem destino]", "(só parênteses)"]) {
      const { container } = mostrar(texto);
      expect(container.textContent).toBe(texto);
      expect(container.querySelector("strong")).toBeNull();
      expect(container.querySelector("a")).toBeNull();
    }
  });

  it("aguenta várias marcações na mesma frase", () => {
    const { container } = mostrar("**A** e `b` e [c](/d) e fim");
    expect(container.textContent).toBe("A e b e c e fim");
    expect(container.querySelector("strong")?.textContent).toBe("A");
    expect(container.querySelector("code")?.textContent).toBe("b");
    expect(container.querySelector("a")?.textContent).toBe("c");
  });
});
