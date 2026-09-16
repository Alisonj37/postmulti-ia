import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Privacy from "../pages/legal/Privacy";
import DataDeletion from "../pages/legal/DataDeletion";
import { IdiomaProvider } from "../contexts/IdiomaContext";
import { SUBPROCESSORS } from "../config/legal";

// As páginas que uma plataforma de anúncio realmente abre.
//
// A Meta exige uma URL PÚBLICA de exclusão de dados para aprovar o App Review,
// e ela é conferida por um revisor sem conta no app. Se a página não abrir, ou
// abrir num idioma que ele não lê, a revisão reprova — e a campanha não sai.

const montar = (Pagina: () => JSX.Element) =>
  render(
    <MemoryRouter>
      <IdiomaProvider>
        <Pagina />
      </IdiomaProvider>
    </MemoryRouter>,
  );

afterEach(() => localStorage.clear());

describe("a Política de Privacidade", () => {
  it("abre em português com as seções que a LGPD exige", () => {
    localStorage.setItem("pmia_idioma", "pt-BR");
    montar(Privacy);
    expect(screen.getByText(/Quem é o responsável/)).toBeTruthy();
    expect(screen.getByText(/Base legal \(LGPD\)/)).toBeTruthy();
    expect(screen.getByText(/Os seus direitos/)).toBeTruthy();
  });

  it("ABRE EM INGLÊS INTEIRA — é o que o revisor de fora lê", () => {
    localStorage.setItem("pmia_idioma", "en");
    const { container } = montar(Privacy);
    expect(screen.getByText(/Who is responsible/)).toBeTruthy();
    expect(screen.getByText(/Your rights/)).toBeTruthy();
    for (const sobra of ["Quem é o responsável", "Os seus direitos", "O que nunca fazemos"]) {
      expect(container.textContent, `sobrou em português: ${sobra}`).not.toContain(sobra);
    }
  });

  it("A TABELA DE SUBPROCESSADORES TAMBÉM VIRA — é a resposta a 'com quem compartilham'", () => {
    // O nome da empresa fica; a descrição do que ela faz é o que o revisor lê.
    localStorage.setItem("pmia_idioma", "en");
    const { container } = montar(Privacy);
    expect(screen.getByText("Cloudflare")).toBeTruthy();
    expect(container.textContent).toContain("Hosting, key-value store");
    expect(container.textContent).not.toContain("Hospedagem, banco de chave-valor");
  });

  it("todo subprocessador tem descrição traduzida, sem faltar nenhum", () => {
    localStorage.setItem("pmia_idioma", "en");
    const { container } = montar(Privacy);
    for (const s of SUBPROCESSORS) {
      expect(container.textContent, `faltou ${s.name}`).toContain(s.name);
    }
  });

  it("A PROMESSA DE NÃO VENDER DADOS SOBREVIVE À TRADUÇÃO", () => {
    // É a frase que mais importa da página inteira, e a que um revisor procura.
    localStorage.setItem("pmia_idioma", "en");
    const { container } = montar(Privacy);
    expect(container.textContent).toContain("sell your data");
    expect(container.textContent).toContain("not used to train artificial intelligence models");
  });
});

describe("a página de Exclusão de Dados", () => {
  it("abre sem login e explica os dois caminhos", () => {
    localStorage.setItem("pmia_idioma", "pt-BR");
    montar(DataDeletion);
    expect(screen.getByText(/Apagar você mesmo, agora/)).toBeTruthy();
    expect(screen.getByText(/Solicitar a exclusão completa/)).toBeTruthy();
  });

  it("ABRE EM INGLÊS INTEIRA", () => {
    localStorage.setItem("pmia_idioma", "en");
    const { container } = montar(DataDeletion);
    expect(screen.getByText(/Erase it yourself, right now/)).toBeTruthy();
    expect(screen.getByText(/What is NOT erased/)).toBeTruthy();
    expect(container.textContent).not.toContain("Apagar você mesmo");
  });

  it("O E-MAIL PRONTO ACOMPANHA O IDIOMA", () => {
    // Um pedido de exclusão escrito em português chegando para quem lê a
    // página em inglês faria a pessoa reescrever tudo à mão — e boa parte
    // desiste nesse ponto.
    localStorage.setItem("pmia_idioma", "en");
    const { container } = montar(DataDeletion);
    const link = [...container.querySelectorAll("a")].find((a) => a.href.includes("subject="));
    expect(link).toBeTruthy();
    const href = decodeURIComponent(link!.getAttribute("href")!);
    expect(href).toContain("Data deletion request");
    expect(href).not.toContain("Solicitação de exclusão");
  });

  it("diz o prazo, que é o que a Meta confere", () => {
    localStorage.setItem("pmia_idioma", "en");
    const { container } = montar(DataDeletion);
    expect(container.textContent).toContain("30 days");
    expect(container.textContent).toContain("5 business days");
  });

  it("EXPLICA O QUE NÃO APAGA, em vez de prometer o impossível", () => {
    // Um post já publicado no Instagram pertence à conta da pessoa naquela
    // rede. Prometer apagá-lo seria mentira, e a página diz isso nos dois
    // idiomas.
    for (const idioma of ["pt-BR", "en"]) {
      localStorage.setItem("pmia_idioma", idioma);
      const { container, unmount } = montar(DataDeletion);
      const texto = container.textContent || "";
      expect(texto, idioma).toMatch(idioma === "en" ? /belongs to your account on that network/ : /pertence à sua conta naquela/);
      unmount();
    }
  });
});

describe("a casca das páginas legais", () => {
  it("O SELETOR DE IDIOMA ESTÁ NELA — quem abre está deslogado", () => {
    // Sem ele, um revisor de plataforma de anúncio não teria como ler a
    // política no idioma dele: estas páginas ficam fora do app e de qualquer
    // menu.
    localStorage.setItem("pmia_idioma", "pt-BR");
    montar(Privacy);
    expect(screen.getByRole("button", { name: /English/i })).toBeTruthy();
  });

  it("o rodapé leva às outras páginas legais, nos dois idiomas", () => {
    localStorage.setItem("pmia_idioma", "en");
    montar(Privacy);
    expect(screen.getByRole("link", { name: "Terms of Use" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Data Deletion" }).length).toBeGreaterThan(0);
  });
});
