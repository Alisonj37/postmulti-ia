import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Plans from "../pages/Plans";
import { IdiomaProvider } from "../contexts/IdiomaContext";

// A tela de planos é onde o anúncio termina. Um botão que não leva a lugar
// nenhum aqui é dinheiro de tráfego jogado fora — é isso que estes testes
// protegem, e não o visual.

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const { toast } = await import("sonner");

function montar() {
  return render(
    <IdiomaProvider>
      <Plans />
    </IdiomaProvider>,
  );
}

/** O servidor respondendo quais formas de pagamento existem. */
function servidorCom(provedores: string[], aoCriar?: (corpo: unknown) => Response) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (!init || init.method !== "POST") return new Response(JSON.stringify({ provedores }), { status: 200 });
    const corpo = JSON.parse(String(init.body));
    return aoCriar ? aoCriar(corpo) : new Response(JSON.stringify({ url: "https://checkout/x" }), { status: 200 });
  });
}

/**
 * Troca `window.location` por um objeto que só ANOTA o destino.
 *
 * O jsdom não navega e reclama com um rastro de erro em toda chamada de
 * `location.href = ...`. O rastro não quebra teste nenhum, mas enche a saída do
 * CI de algo que parece defeito e não é — e uma saída suja é onde o defeito de
 * verdade passa despercebido.
 */
function semNavegar(): { href: string } {
  const falsa = { ...window.location, href: "", search: window.location.search, pathname: window.location.pathname };
  Object.defineProperty(window, "location", { value: falsa, writable: true, configurable: true });
  return falsa;
}

const locationReal = Object.getOwnPropertyDescriptor(window, "location");

beforeEach(() => {
  if (locationReal) Object.defineProperty(window, "location", locationReal);
  window.history.replaceState({}, "", "/plans");
  // O idioma é fixado porque o provider resolve pelo navegador, e o do jsdom
  // fala inglês: sem isto o teste procuraria "Assinar Pro" numa tela escrita
  // em inglês — e falharia por um motivo que não tem nada a ver com pagamento.
  localStorage.setItem("pmia_idioma", "pt-BR");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

describe("escolher a forma de pagamento", () => {
  it("COM DUAS FORMAS, PERGUNTA — Pix e cartão internacional não servem ao mesmo cliente", async () => {
    vi.stubGlobal("fetch", servidorCom(["stripe", "mercadopago"]));
    montar();
    await waitFor(() => expect(screen.getByRole("button", { name: /Assinar Pro/ })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: /Assinar Pro/ }));
    expect(screen.getByText(/Pix, boleto ou cartão/)).toBeTruthy();
    expect(screen.getByText(/Cartão internacional/)).toBeTruthy();
  });

  it("COM UMA SÓ, NÃO PERGUNTA — um clique a mais é uma venda a menos", async () => {
    const destino = semNavegar();
    const fetchFalso = servidorCom(["mercadopago"]);
    vi.stubGlobal("fetch", fetchFalso);
    montar();
    await waitFor(() => expect(screen.getByRole("button", { name: /Assinar Pro/ })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: /Assinar Pro/ }));
    await waitFor(() => {
      const post = fetchFalso.mock.calls.find((c) => c[1]?.method === "POST");
      expect(post).toBeTruthy();
      expect(JSON.parse(String(post![1]!.body)).provedor).toBe("mercadopago");
    });
    // E leva mesmo o cliente para o checkout do provedor.
    await waitFor(() => expect(destino.href).toBe("https://checkout/x"));
  });

  it("SEM NENHUMA CONFIGURADA, DIZ ISSO — em vez de abrir um checkout que vai falhar", async () => {
    vi.stubGlobal("fetch", servidorCom([]));
    montar();
    await waitFor(() => expect(screen.getByRole("button", { name: /Assinar Pro/ })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: /Assinar Pro/ }));
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("não está configurado"), expect.anything());
  });

  it("dá para voltar sem pagar", async () => {
    vi.stubGlobal("fetch", servidorCom(["stripe", "mercadopago"]));
    montar();
    await waitFor(() => expect(screen.getByRole("button", { name: /Assinar Pro/ })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: /Assinar Pro/ }));
    fireEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(screen.queryByText(/Pix, boleto ou cartão/)).toBeNull();
  });
});

describe("o que a tela manda para o servidor", () => {
  it("MANDA O CICLO ESCOLHIDO, e não sempre o mensal", async () => {
    semNavegar();
    const fetchFalso = servidorCom(["stripe"]);
    vi.stubGlobal("fetch", fetchFalso);
    montar();
    await waitFor(() => expect(screen.getByRole("button", { name: /Assinar Pro/ })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: /Anual/ }));
    fireEvent.click(screen.getByRole("button", { name: /Assinar Pro/ }));

    await waitFor(() => {
      const post = fetchFalso.mock.calls.find((c) => c[1]?.method === "POST");
      expect(JSON.parse(String(post![1]!.body)).ciclo).toBe("anual");
    });
  });

  it("NÃO MANDA PREÇO NENHUM — quem sabe quanto custa é o servidor", async () => {
    // Aceitar o valor do navegador é deixar o cliente digitar quanto quer
    // pagar. O teste trava o formato do pedido para isso não voltar por
    // descuido numa mudança futura.
    semNavegar();
    const fetchFalso = servidorCom(["stripe"]);
    vi.stubGlobal("fetch", fetchFalso);
    montar();
    await waitFor(() => expect(screen.getByRole("button", { name: /Assinar Pro/ })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: /Assinar Pro/ }));
    await waitFor(() => {
      const post = fetchFalso.mock.calls.find((c) => c[1]?.method === "POST");
      expect(Object.keys(JSON.parse(String(post![1]!.body))).sort()).toEqual(["ciclo", "plano", "provedor"]);
    });
  });

  it("erro do servidor aparece com a explicação, e o botão volta a funcionar", async () => {
    const fetchFalso = servidorCom(["stripe"], () =>
      new Response(JSON.stringify({ error: "Falta cadastrar o preço do plano pro anual no Stripe." }), { status: 502 }),
    );
    vi.stubGlobal("fetch", fetchFalso);
    montar();
    await waitFor(() => expect(screen.getByRole("button", { name: /Assinar Pro/ })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: /Assinar Pro/ }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Falta cadastrar o preço"), expect.anything()),
    );
    // Não pode ficar preso em "Abrindo o pagamento..." para sempre.
    await waitFor(() => expect(screen.getByRole("button", { name: /Assinar Pro/ })).toBeEnabled());
  });

  it("o plano gratuito não tem botão de pagar", async () => {
    vi.stubGlobal("fetch", servidorCom(["stripe"]));
    montar();
    await waitFor(() => expect(screen.getByRole("button", { name: /Assinar Pro/ })).toBeEnabled());
    expect(screen.getByRole("button", { name: /Plano atual/ })).toBeDisabled();
  });
});

describe("a volta do provedor", () => {
  it("PAGOU: avisa que o acesso já está liberado", async () => {
    window.history.replaceState({}, "", "/plans?pago=1");
    vi.stubGlobal("fetch", servidorCom(["stripe"]));
    montar();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("aprovado"), expect.anything()));
  });

  it("BOLETO/PIX PENDENTE: explica a espera em vez de deixar a pessoa achando que falhou", async () => {
    window.history.replaceState({}, "", "/plans?pendente=1");
    vi.stubGlobal("fetch", servidorCom(["mercadopago"]));
    montar();
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(expect.stringContaining("banco confirmar"), expect.anything()));
  });

  it("FALHOU: deixa claro que NADA foi cobrado", async () => {
    window.history.replaceState({}, "", "/plans?falhou=1");
    vi.stubGlobal("fetch", servidorCom(["stripe"]));
    montar();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Nada foi cobrado"), expect.anything()));
  });

  it("O MARCADOR SAI DA URL — senão um F5 repete o aviso", async () => {
    window.history.replaceState({}, "", "/plans?pago=1");
    vi.stubGlobal("fetch", servidorCom(["stripe"]));
    montar();
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("sem marcador nenhum, nenhum aviso aparece", async () => {
    vi.stubGlobal("fetch", servidorCom(["stripe"]));
    montar();
    await waitFor(() => expect(screen.getByRole("button", { name: /Assinar Pro/ })).toBeEnabled());
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
