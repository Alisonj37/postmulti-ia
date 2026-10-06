import { describe, it, expect, vi, afterEach } from "vitest";
import { generateServerText } from "../../cf-shared/serverAi";

afterEach(() => vi.unstubAllGlobals());

/** fetch falso que responde por host e registra a ordem das tentativas. */
function stubProviders(handler: (url: string) => { status?: number; content?: string; text?: string }) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(String(url));
      const r = handler(String(url));
      const status = r.status ?? 200;
      return {
        ok: status < 400,
        status,
        text: async () => r.text ?? "",
        json: async () => ({ choices: [{ message: { content: r.content ?? "" } }] }),
      };
    }),
  );
  return calls;
}

describe("generateServerText", () => {
  it("aborta a geração sem repetir chamadas depois do limite de tempo", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
      expect(options.signal).toBe(controller.signal);
      controller.abort();
      throw new DOMException("Aborted", "AbortError");
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(generateServerText({ openai: "test" }, "motion", 14000, "low", "openai", controller.signal)).rejects.toThrow("limite de tempo");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("usa o OpenRouter primeiro — é roteador e não quebra quando um modelo sai do ar", async () => {
    const calls = stubProviders(() => ({ content: "texto gerado" }));
    const out = await generateServerText({ openrouter: "or-key", openai: "oa-key" }, "prompt");
    expect(out).toBe("texto gerado");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("openrouter.ai");
  });

  it("respeita o provedor escolhido e não usa fallback escondido", async () => {
    const calls = stubProviders(() => ({ content: "texto da OpenAI" }));
    const out = await generateServerText(
      { openrouter: "or-key", openai: "oa-key", model: "gpt-5.6-luna" },
      "prompt",
      800,
      "low",
      "openai",
    );
    expect(out).toBe("texto da OpenAI");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("api.openai.com");
  });

  it("cai para a OpenAI quando o OpenRouter falha", async () => {
    const calls = stubProviders((url) =>
      url.includes("openrouter") ? { status: 402, text: "sem crédito" } : { content: "veio da OpenAI" },
    );
    expect(await generateServerText({ openrouter: "or", openai: "oa" }, "p")).toBe("veio da OpenAI");
    expect(calls).toHaveLength(2);
  });

  it("resposta vazia conta como falha e passa para o próximo", async () => {
    // Modelo de raciocínio pode gastar todo o orçamento no raciocínio e
    // devolver conteúdo vazio — sem isso, o texto sumiria em silêncio.
    stubProviders((url) => (url.includes("openrouter") ? { content: "   " } : { content: "reserva" }));
    expect(await generateServerText({ openrouter: "or", openai: "oa" }, "p")).toBe("reserva");
  });

  it("sem chave nenhuma, diz o que configurar", async () => {
    await expect(generateServerText({}, "p")).rejects.toThrow(/Nenhuma chave de IA/i);
  });

  it("com todos falhando, devolve o motivo de cada um", async () => {
    // "todos os modelos falharam" sem motivo obriga a adivinhar entre chave
    // errada, sem crédito e modelo inexistente.
    stubProviders((url) => (url.includes("openrouter") ? { status: 401, text: "chave inválida" } : { status: 429, text: "limite" }));
    await expect(generateServerText({ openrouter: "or", openai: "oa" }, "p")).rejects.toThrow(/401[\s\S]*429/);
  });

  it("só uma chave configurada tenta só aquele provedor", async () => {
    const calls = stubProviders(() => ({ content: "ok" }));
    await generateServerText({ openai: "oa" }, "p");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("api.openai.com");
  });

  it("insiste no mesmo fornecedor em falha passageira, sem cair pro próximo à toa", async () => {
    // "resposta vazia" e 5xx/429 costumam ser sobrecarga momentânea do
    // provedor — vale insistir 2-3 vezes antes de desistir dele.
    let openaiCalls = 0;
    const calls = stubProviders((url) => {
      if (!url.includes("api.openai.com")) return { content: "não deveria chamar" };
      openaiCalls++;
      return openaiCalls < 3 ? { content: "" } : { content: "veio na 3ª tentativa" };
    });
    const out = await generateServerText({ openai: "oa" }, "p");
    expect(out).toBe("veio na 3ª tentativa");
    expect(calls).toHaveLength(3);
    expect(calls.every((u) => u.includes("api.openai.com"))).toBe(true);
  });

  it("erro 401 não gera retentativa — passa direto pro próximo fornecedor", async () => {
    let openrouterCalls = 0;
    const calls = stubProviders((url) => {
      if (url.includes("openrouter")) {
        openrouterCalls++;
        return { status: 401, text: "chave inválida" };
      }
      return { content: "reserva" };
    });
    const out = await generateServerText({ openrouter: "or", openai: "oa" }, "p");
    expect(out).toBe("reserva");
    expect(openrouterCalls).toBe(1);
    expect(calls).toHaveLength(2);
  });

  it("desiste do fornecedor depois do limite de tentativas em falha persistente", async () => {
    let openaiCalls = 0;
    stubProviders((url) => {
      if (!url.includes("api.openai.com")) return { content: "não deveria chamar" };
      openaiCalls++;
      return { content: "" };
    });
    await expect(generateServerText({ openai: "oa" }, "p")).rejects.toThrow(/resposta vazia/);
    expect(openaiCalls).toBe(3);
  });
});
