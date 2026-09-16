import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Landing from "../pages/Landing";
import { IdiomaProvider } from "../contexts/IdiomaContext";

// A landing é onde o anúncio termina. Se ela abre em português para quem
// clicou num anúncio em inglês, o dinheiro do tráfego morre na primeira tela —
// é isso que estes testes protegem, e não o visual.

function montar() {
  return render(
    <MemoryRouter>
      <IdiomaProvider>
        <Landing />
      </IdiomaProvider>
    </MemoryRouter>,
  );
}

afterEach(() => localStorage.clear());

describe("a landing em português", () => {
  beforeEach(() => localStorage.setItem("pmia_idioma", "pt-BR"));

  it("mostra a proposta, a chamada e os recursos", () => {
    montar();
    expect(screen.getAllByText(/Acessar a plataforma/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Do zero ao primeiro post em/)).toBeTruthy();
    expect(screen.getByText(/Painel de Status/)).toBeTruthy();
  });

  it("os quatro pilares e os quatro passos aparecem inteiros", () => {
    montar();
    for (const passo of [/Conecte suas contas/, /Organize por perfil/, /Crie com IA/, /Publique e acompanhe/]) {
      expect(screen.getByText(passo), String(passo)).toBeTruthy();
    }
  });
});

describe("a landing em inglês", () => {
  beforeEach(() => localStorage.setItem("pmia_idioma", "en"));

  it("A PÁGINA INTEIRA VIRA INGLÊS — não só o cabeçalho", () => {
    // O modo de falhar que importa não é a página ficar em português: é ela
    // ficar METADE traduzida, com o topo em inglês e os recursos em português.
    // Quem chega por anúncio lê isso como produto mal feito.
    montar();
    expect(screen.getAllByText(/Open the platform/).length).toBeGreaterThan(0);
    expect(screen.getByText(/From zero to your first post in/)).toBeTruthy();
    expect(screen.getByText(/Status panel/)).toBeTruthy();
    expect(screen.getByText(/Built to serve several clients/)).toBeTruthy();
  });

  it("NÃO SOBRA PORTUGUÊS NO MEIO", () => {
    const { container } = montar();
    const texto = container.textContent || "";
    // Frases que só existem no dicionário português. Qualquer uma aparecendo
    // com o idioma em inglês é uma constante que ficou com texto cru.
    // A lista cobre a página E os dois componentes de demonstração que ficam
    // dentro dela: foi ali que sobrou português na primeira tentativa.
    for (const sobra of [
      "Acessar a plataforma",
      "Painel de Status",
      "Conecte suas contas",
      "Pronto para começar",
      "Gerar com IA",
      "Descreva o post",
      "Publicados",
      "Próximo agendamento",
      "Alcance por rede",
      "Minha marca",
    ]) {
      expect(texto, `sobrou em português: ${sobra}`).not.toContain(sobra);
    }
  });

  it("o rodapé legal também vira — é o que a plataforma de anúncio confere", () => {
    montar();
    expect(screen.getByText("Privacy Policy")).toBeTruthy();
    expect(screen.getByText("Terms of Use")).toBeTruthy();
    expect(screen.getByText("Data Deletion")).toBeTruthy();
  });
});

describe("trocar de idioma na própria landing", () => {
  it("O VISITANTE CONSEGUE TROCAR ANTES DE ENTRAR", () => {
    // Sem o seletor aqui, quem chega por um anúncio em inglês teria de criar
    // conta para só então descobrir como mudar o idioma.
    localStorage.setItem("pmia_idioma", "pt-BR");
    montar();
    expect(screen.getAllByText(/Acessar a plataforma/).length).toBeGreaterThan(0);

    // O seletor existe na página e muda a página inteira.
    fireEvent.click(screen.getAllByRole("button", { name: /English/i })[0]);
    expect(screen.getAllByText(/Open the platform/).length).toBeGreaterThan(0);
  });
});

describe("as promessas da página continuam honestas", () => {
  // A própria página declara duas regras no topo do arquivo: nada de prova
  // social inventada, e cada recurso listado existe de fato. Traduzir não pode
  // ter sido a oportunidade de afrouxar isso.
  it("nenhum número de cliente inventado, nos dois idiomas", () => {
    for (const idioma of ["pt-BR", "en"]) {
      localStorage.setItem("pmia_idioma", idioma);
      const { container, unmount } = montar();
      const texto = (container.textContent || "").toLowerCase();
      for (const invencao of ["milhares de clientes", "thousands of customers", "mil usuários", "5 estrelas"]) {
        expect(texto, `${idioma}: ${invencao}`).not.toContain(invencao);
      }
      unmount();
    }
  });
});
