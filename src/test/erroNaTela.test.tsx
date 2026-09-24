import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ErroNaTela from "@/components/ErroNaTela";
import { ehErroDeVersaoVelha, recarregarUmaVez } from "@/lib/versaoNova";

// A tela branca depois de um deploy: quem estava com o app aberto pede o
// arquivo de uma página que já não existe. Aqui se garante que isso recarrega
// sozinho UMA vez, e que qualquer outro erro mostra uma saída em vez de branco.

function Explode({ erro }: { erro: Error }): never {
  throw erro;
}

const VERSAO_VELHA = new TypeError("Failed to fetch dynamically imported module: https://app/assets/Faq-abc123.js");

beforeEach(() => {
  sessionStorage.clear();
  localStorage.setItem("pmia_idioma", "pt-BR");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("erro de versão velha", () => {
  it("reconhece as mensagens dos navegadores", () => {
    expect(ehErroDeVersaoVelha(VERSAO_VELHA)).toBe(true); // Chrome
    expect(ehErroDeVersaoVelha(new TypeError("Importing a module script failed."))).toBe(true); // Safari
    expect(ehErroDeVersaoVelha(new TypeError("error loading dynamically imported module: https://x/a.js"))).toBe(true); // Firefox
    expect(ehErroDeVersaoVelha(new Error("Unable to preload CSS for /assets/x.css"))).toBe(true);
    expect(ehErroDeVersaoVelha(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(ehErroDeVersaoVelha(null)).toBe(false);
  });

  it("recarrega uma vez, e não de novo logo em seguida (sem loop)", () => {
    const recarregar = vi.fn();
    expect(recarregarUmaVez(1_000_000, recarregar)).toBe(true);
    expect(recarregarUmaVez(1_000_000 + 5_000, recarregar)).toBe(false);
    expect(recarregar).toHaveBeenCalledTimes(1);
    // Passado o intervalo, um deploy novo recarrega de novo.
    expect(recarregarUmaVez(1_000_000 + 120_000, recarregar)).toBe(true);
    expect(recarregar).toHaveBeenCalledTimes(2);
  });
});

describe("tela de erro", () => {
  it("qualquer erro mostra mensagem e botões em vez de tela branca", () => {
    render(
      <ErroNaTela>
        <Explode erro={new Error("quebrou")} />
      </ErroNaTela>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText("Algo deu errado nesta tela")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Recarregar/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Voltar ao início" }).getAttribute("href")).toBe("/");
  });

  it("arquivo de versão velha: recarrega sozinho e mostra 'atualizando'", () => {
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload } as Location);
    render(
      <ErroNaTela>
        <Explode erro={VERSAO_VELHA} />
      </ErroNaTela>,
    );
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toContain("Atualizando para a versão nova");
  });

  it("versão velha de novo logo depois de recarregar: não entra em loop, mostra a saída", () => {
    sessionStorage.setItem("pmia_recarga_versao", String(Date.now()));
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload } as Location);
    render(
      <ErroNaTela>
        <Explode erro={VERSAO_VELHA} />
      </ErroNaTela>,
    );
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText("Algo deu errado nesta tela")).toBeTruthy();
  });

  it("mudar de página tira a tela de erro", () => {
    const { rerender } = render(
      <ErroNaTela chaveDeReinicio="/faq">
        <Explode erro={new Error("quebrou")} />
      </ErroNaTela>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    rerender(
      <ErroNaTela chaveDeReinicio="/sobre">
        <p>Outra página</p>
      </ErroNaTela>,
    );
    expect(screen.getByText("Outra página")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("em inglês, a tela de erro fala inglês", () => {
    localStorage.setItem("pmia_idioma", "en");
    render(
      <ErroNaTela>
        <Explode erro={new Error("quebrou")} />
      </ErroNaTela>,
    );
    expect(screen.getByText("Something went wrong on this screen")).toBeTruthy();
  });
});
