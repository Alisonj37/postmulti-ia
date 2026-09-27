import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// A tela da Inteligência Viral: pesquisar mostra resumo, fontes e ideias; o
// país escolhe o idioma; erro do histórico aparece em vez de sumir.

const pesquisar = vi.fn();
const listar = vi.fn();
vi.mock("@/services/viralIntelligence", () => ({
  pesquisarOportunidade: (...a: unknown[]) => pesquisar(...a),
  avaliarManual: vi.fn(),
  recalcularOportunidade: vi.fn(),
  generateViralScript: vi.fn(),
  listViralOpportunities: () => listar(),
}));
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: (...a: unknown[]) => toastError(...a) } }));

import ViralIntelligence from "@/pages/ViralIntelligence";

const registro = {
  id: "r1",
  createdAt: 1,
  input: { topic: "celulares dobráveis", niche: "tecnologia", country: "Brasil", platform: "TikTok", signals: { growth: 80, competition: 20, freshness: 90, formatFit: 80, evidenceQuality: 70 } },
  analysis: {
    score: 82,
    band: "alta",
    confidence: 77,
    recommendation: "",
    factors: [80, 90, 80, 70, 80].map((value) => ({ label: "", value, weight: 0.2, contribution: 0 })),
    ideas: [{ title: "Ideia A", hook: "Hook A", angle: "Ângulo", outline: [], cta: "" }],
  },
  source: "pesquisa",
  sourceUrls: [],
  idioma: "pt-BR",
  pesquisa: { resumo: "O interesse cresceu.", porque: { growth: "Muitas notícias recentes" }, sinaisSugeridos: {}, fontes: [{ titulo: "Fonte Real", url: "https://fonte/1", trecho: "" }] },
};

function abrir() {
  return render(<MemoryRouter><ViralIntelligence /></MemoryRouter>);
}

beforeEach(() => {
  pesquisar.mockReset().mockResolvedValue(registro);
  listar.mockReset().mockResolvedValue([]);
  toastError.mockReset();
});

describe("tela da Inteligência Viral", () => {
  it("pesquisar mostra a nota, o resumo, o porquê, as fontes e as ideias", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Tema"), { target: { value: "celulares dobráveis" } });
    fireEvent.change(screen.getByLabelText("Nicho"), { target: { value: "tecnologia" } });
    fireEvent.click(screen.getByText("Pesquisar com IA"));

    expect(await screen.findByText("O interesse cresceu.")).toBeTruthy();
    expect(screen.getAllByText("82").length).toBeGreaterThan(0);
    expect(screen.getByText("Muitas notícias recentes")).toBeTruthy();
    expect(screen.getByText("Fonte Real").closest("a")?.getAttribute("href")).toBe("https://fonte/1");
    expect(screen.getByText("Ideia A")).toBeTruthy();
    expect(pesquisar.mock.calls[0][0]).toMatchObject({ topic: "celulares dobráveis", country: "Brasil", idioma: "pt-BR" });
  });

  // No botão principal quem barra o formulário vazio é o próprio navegador
  // (campos obrigatórios). Na avaliação manual, é a página.
  it("sem tema, avisa e não gasta", async () => {
    abrir();
    fireEvent.click(screen.getByText("Dar as notas eu mesmo"));
    fireEvent.click(screen.getByText("Avaliar com minhas notas"));
    await vi.waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(pesquisar).not.toHaveBeenCalled();
  });

  it("erro ao carregar o histórico aparece, em vez de sumir em silêncio", async () => {
    listar.mockRejectedValue(new Error("Não autorizado — faça login"));
    abrir();
    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith("Não autorizado — faça login"));
  });
});
