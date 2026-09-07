import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Destacado } from "../components/Destacado";

// O que estes testes protegem é a tradução de guia de configuração: a ênfase
// tem que sobreviver à tradução SEM picar a frase em pedaços sem sentido.

describe("destaque dentro do texto traduzido", () => {
  it("põe em negrito só o que está entre **", () => {
    const { container } = render(<Destacado texto="copie o **App ID** e cole aqui" />);
    const fortes = container.querySelectorAll("strong");
    expect(fortes).toHaveLength(1);
    expect(fortes[0].textContent).toBe("App ID");
    expect(container.textContent).toBe("copie o App ID e cole aqui");
  });

  it("aguenta vários destaques na mesma frase", () => {
    const { container } = render(
      <Destacado texto="em **Configurações** copie o **App ID** e a **Chave Secreta**" />,
    );
    expect([...container.querySelectorAll("strong")].map((e) => e.textContent)).toEqual([
      "Configurações",
      "App ID",
      "Chave Secreta",
    ]);
  });

  it("texto sem marcação nenhuma passa inteiro", () => {
    render(<Destacado texto="uma frase comum" />);
    expect(screen.getByText("uma frase comum")).toBeTruthy();
  });

  it("ASTERISCO SOLTO NÃO ENGOLE O RESTO DA FRASE", () => {
    // Com "**" ímpar não dá para saber onde a ênfase fecha. Adivinhar aqui
    // faria metade do parágrafo sumir da tela numa tradução com erro de digitação —
    // o texto tem que aparecer torto, e não desaparecer.
    const { container } = render(<Destacado texto="copie o **App ID e cole aqui" />);
    expect(container.querySelector("strong")).toBeNull();
    expect(container.textContent).toBe("copie o **App ID e cole aqui");
  });

  it("NÃO INTERPRETA HTML VINDO DA TRADUÇÃO", () => {
    // A marcação vira <strong> e nada mais. Um dicionário com marcação dentro
    // não pode injetar elemento nenhum na página.
    const { container } = render(<Destacado texto={'oi <img src=x onerror="1"> tchau'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img");
  });

  it("destaque no começo e no fim da frase", () => {
    const { container } = render(<Destacado texto="**Recomendado** — use o login. **Pronto**" />);
    expect([...container.querySelectorAll("strong")].map((e) => e.textContent)).toEqual([
      "Recomendado",
      "Pronto",
    ]);
    expect(container.textContent).toBe("Recomendado — use o login. Pronto");
  });

  it("texto vazio não quebra", () => {
    const { container } = render(<Destacado texto="" />);
    expect(container.textContent).toBe("");
  });
});
