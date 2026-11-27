import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// A TELA DO ROBÔ DE CRIATIVOS, DE PONTA A PONTA (com o servidor de mentira).
//
// Sair e voltar tem de retomar o pedido; a chave do Kie.ai é conferida antes
// de gastar; link http é barrado na hora, e não depois de pagar a análise.

const pedirCriativos = vi.fn();
const consultarCriativos = vi.fn();
const historicoDeCriativos = vi.fn();
vi.mock("@/services/criativosService", () => ({
  pedirCriativos: (...a: unknown[]) => pedirCriativos(...a),
  consultarCriativos: (...a: unknown[]) => consultarCriativos(...a),
  historicoDeCriativos: () => historicoDeCriativos(),
}));

let chaves: Record<string, boolean> = {};
vi.mock("@/services/apiKeyService", () => ({ hasApiKey: async (n: string) => !!chaves[n], getApiKey: async () => null }));
vi.mock("@/components/ModelSelector", () => ({ default: () => null }));
const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: (...a: unknown[]) => toastError(...a), warning: vi.fn() } }));

import Criativos from "@/pages/Criativos";

const gerando = {
  jobId: "j1",
  criadoEm: 1,
  fotoUrl: "https://cdn/x.jpg",
  estilo: "auto",
  formato: "1:1",
  detalhe: "whey",
  estado: "gerando",
  pecas: [{ estado: "gerando" }, { estado: "falhou", erro: "sem saldo" }],
};

function abrir() {
  return render(
    <MemoryRouter>
      <Criativos />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  chaves = { openai: true, kieai: true };
  pedirCriativos.mockReset();
  consultarCriativos.mockReset();
  historicoDeCriativos.mockReset().mockResolvedValue([]);
  toastError.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("tela do Robô de Criativos", () => {
  it("VOLTAR À PÁGINA RETOMA o pedido que ainda gera, até a imagem aparecer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    historicoDeCriativos.mockResolvedValue([gerando]);
    consultarCriativos.mockResolvedValue({
      ...gerando,
      estado: "parcial",
      pecas: [{ estado: "pronta", url: "https://app/media/a.png", descricao: "Whey na academia" }, gerando.pecas[1]],
    });
    abrir();

    expect(await screen.findByText("Gerando...")).toBeTruthy();
    expect(screen.getByText("Falhou: sem saldo")).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(consultarCriativos).toHaveBeenCalledWith("j1");
    expect(await screen.findByText("Whey na academia")).toBeTruthy();
    expect(screen.getByText(/pasta “Robô de Criativos”/)).toBeTruthy();
  });

  it("SEM A CHAVE DO KIE.AI, avisa e não pede nada ao servidor", async () => {
    chaves = { openai: true };
    abrir();
    fireEvent.change(screen.getByPlaceholderText("ou cole o endereço da foto"), { target: { value: "https://cdn/x.jpg" } });
    fireEvent.click(screen.getByText("Gerar anúncios"));
    await vi.waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(String(toastError.mock.calls[0][0])).toContain("Kie.ai");
    expect(pedirCriativos).not.toHaveBeenCalled();
  });

  it("link http é barrado na hora, com o motivo", async () => {
    abrir();
    fireEvent.change(screen.getByPlaceholderText("ou cole o endereço da foto"), { target: { value: "http://cdn/x.jpg" } });
    expect(screen.getByText("O link da foto precisa começar com https://")).toBeTruthy();
    expect((screen.getByText("Gerar anúncios").closest("button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("com tudo certo, manda o pedido completo e mostra as peças na fila", async () => {
    pedirCriativos.mockResolvedValue({ ...gerando, jobId: "novo", pecas: [{ estado: "gerando" }] });
    consultarCriativos.mockResolvedValue({ ...gerando, jobId: "novo", pecas: [{ estado: "gerando" }] });
    abrir();
    fireEvent.change(screen.getByPlaceholderText("ou cole o endereço da foto"), { target: { value: "https://cdn/x.jpg" } });
    fireEvent.click(screen.getByText("Gerar anúncios"));
    await vi.waitFor(() => expect(pedirCriativos).toHaveBeenCalled());
    expect(pedirCriativos.mock.calls[0][0]).toMatchObject({ fotoUrl: "https://cdn/x.jpg", quantidade: 3, formato: "1:1", estilo: "auto" });
    expect(await screen.findByText("Gerando...")).toBeTruthy();
  });
});
