import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { pt } from "@/locales/pt-BR";
import { en } from "@/locales/en";
import Faq from "@/pages/legal/Faq";
import { IdiomaProvider } from "@/contexts/IdiomaContext";
import { CHAVE_DO_IDIOMA } from "@/lib/i18n";

// ============================================================================
// O FAQ deriva a chave da resposta a partir da chave da pergunta: faq.g4q2
// responde em faq.g4a2. Isso evita duas listas paralelas saindo de sincronia,
// mas o compilador NÃO confere a conta — `respostaDe()` termina num cast.
//
// Se uma resposta faltar, traduzir() devolve a própria chave e o cliente lê
// "faq.g4a2" no lugar do texto. É o mesmo defeito que apareceu no Robô de
// Criativos; aqui ele fica coberto por teste antes de acontecer.
// ============================================================================

const PERGUNTAS = Object.keys(pt).filter((c) => /^faq\.g\d+q\d+$/.test(c));

describe("FAQ: toda pergunta tem resposta", () => {
  it("existem perguntas suficientes para o teste valer", () => {
    expect(PERGUNTAS.length).toBeGreaterThanOrEqual(20);
  });

  it("cada pergunta tem a resposta correspondente nos DOIS idiomas", () => {
    const semResposta: string[] = [];
    for (const pergunta of PERGUNTAS) {
      const resposta = pergunta.replace(/q(\d+)$/, "a$1");
      if (!(resposta in pt)) semResposta.push(`pt-BR: ${resposta}`);
      if (!(resposta in en)) semResposta.push(`en: ${resposta}`);
    }
    expect(semResposta, `resposta(s) faltando — apareceriam como chave na tela: ${semResposta.join(", ")}`).toEqual([]);
  });

  it("nenhuma resposta ficou vazia", () => {
    for (const pergunta of PERGUNTAS) {
      const resposta = pergunta.replace(/q(\d+)$/, "a$1") as keyof typeof pt;
      expect(pt[resposta].trim().length, `${resposta} em pt-BR`).toBeGreaterThan(20);
      expect(en[resposta].trim().length, `${resposta} em en`).toBeGreaterThan(20);
    }
  });

  // A tela monta os grupos a partir de uma constante própria. Se alguém
  // acrescentar a pergunta ao dicionário e esquecer de listá-la ali, ela fica
  // traduzida e invisível — que é a forma silenciosa do mesmo erro.
  it("toda pergunta E resposta do dicionário está listada na tela", () => {
    const tela = readFileSync("src/pages/legal/Faq.tsx", "utf-8");
    const esquecidas = PERGUNTAS.flatMap((pergunta) => [pergunta, pergunta.replace(/q(\d+)$/, "a$1")]).filter(
      (chave) => !tela.includes(`"${chave}"`),
    );
    expect(esquecidas, `chave(s) traduzida(s) que a tela nunca mostra: ${esquecidas.join(", ")}`).toEqual([]);
  });
});

describe("FAQ: a tela funciona", () => {
  // O jsdom se apresenta como en-US, então sem fixar a escolha a tela abriria
  // em inglês e os textos conferidos aqui não bateriam. Fixar deixa claro que
  // o teste é sobre o COMPORTAMENTO da tela, não sobre a detecção de idioma —
  // essa já tem os testes dela em i18n.test.tsx.
  beforeEach(() => localStorage.setItem(CHAVE_DO_IDIOMA, "pt-BR"));
  afterEach(() => localStorage.removeItem(CHAVE_DO_IDIOMA));

  const montar = () =>
    render(
      <MemoryRouter>
        <IdiomaProvider>
          <Faq />
        </IdiomaProvider>
      </MemoryRouter>,
    );

  it("abre a resposta ao clicar na pergunta", () => {
    montar();
    const pergunta = screen.getByText(pt["faq.g2q3"]);
    expect(screen.queryByText(pt["faq.g2a3"])).toBeNull();
    fireEvent.click(pergunta);
    expect(screen.getByText(pt["faq.g2a3"])).toBeTruthy();
  });

  it("a busca filtra pelo texto da pergunta", () => {
    montar();
    fireEvent.change(screen.getByPlaceholderText(pt["faq.buscar"]), { target: { value: "MCP" } });
    expect(screen.getByText(pt["faq.g7q1"])).toBeTruthy();
    expect(screen.queryByText(pt["faq.g1q1"])).toBeNull();
  });

  it("busca sem resultado explica o que fazer, em vez de sumir com a página", () => {
    montar();
    fireEvent.change(screen.getByPlaceholderText(pt["faq.buscar"]), { target: { value: "zzzznadaaqui" } });
    expect(screen.getByText(/zzzznadaaqui/)).toBeTruthy();
  });
});
