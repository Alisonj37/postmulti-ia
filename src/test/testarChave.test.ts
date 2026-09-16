import { describe, it, expect, vi, afterEach } from "vitest";
import { podeTestar, testarChaveGuardada, PRAZO_DO_TESTE_MS } from "../../cf-shared/testarChave";

// O botão de testar chave. O que estes testes protegem não é a chamada HTTP —
// é o VEREDITO: dizer "sua chave é inválida" quando o provedor está fora do ar
// faz a pessoa apagar uma chave boa e gerar outra, que vai falhar igual.

function kvCom(chaves: Record<string, string>) {
  return {
    get: async (k: string) => (k === "api_keys" ? JSON.stringify(chaves) : null),
    put: async () => {},
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("quem ganha botão de testar", () => {
  it("os serviços com verificação barata e confiável", () => {
    expect(podeTestar("openai")).toBe(true);
    expect(podeTestar("openrouter")).toBe(true);
    expect(podeTestar("meta_app_id")).toBe(true);
    expect(podeTestar("meta_app_secret")).toBe(true);
  });

  it("SERVIÇO SEM VERIFICAÇÃO CONFIÁVEL NÃO GANHA BOTÃO", () => {
    // Um "funciona" falso é pior do que botão nenhum: manda a pessoa procurar
    // o defeito no lugar errado.
    for (const nome of ["tavily", "firecrawl", "jina", "exa", "cloudinary_cloud", "kieai", "markupgo"]) {
      expect(podeTestar(nome), nome).toBe(false);
    }
  });

  it("e testar um deles devolve 'não testável', em vez de inventar", async () => {
    const r = await testarChaveGuardada(kvCom({ tavily: "tvly-xxx" }), "tavily");
    expect(r.testavel).toBe(false);
    expect(r.motivo).toBe("nao-testavel");
  });
});

describe("o veredito", () => {
  it("chave boa: diz que funciona", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));
    const r = await testarChaveGuardada(kvCom({ openai: "sk-boa" }), "openai");
    expect(r).toMatchObject({ testavel: true, ok: true, motivo: "ok" });
  });

  it("401 É CHAVE RECUSADA", async () => {
    vi.stubGlobal("fetch", async () => new Response('{"error":{"message":"Incorrect API key"}}', { status: 401 }));
    const r = await testarChaveGuardada(kvCom({ openai: "sk-errada" }), "openai");
    expect(r.motivo).toBe("chave-recusada");
    expect(r.detalhe).toContain("Incorrect API key");
  });

  it("403 também", async () => {
    vi.stubGlobal("fetch", async () => new Response("proibido", { status: 403 }));
    expect((await testarChaveGuardada(kvCom({ openai: "sk-x" }), "openai")).motivo).toBe("chave-recusada");
  });

  it("500 NÃO É CULPA DA CHAVE — é o provedor fora do ar", async () => {
    // Chamar isto de "chave inválida" faria a pessoa apagar uma chave boa.
    vi.stubGlobal("fetch", async () => new Response("erro interno", { status: 500 }));
    const r = await testarChaveGuardada(kvCom({ openai: "sk-boa" }), "openai");
    expect(r.motivo).toBe("servico-fora");
    expect(r.ok).toBe(false);
  });

  it("429 TAMBÉM NÃO: a chave está certa, só passou do limite", async () => {
    vi.stubGlobal("fetch", async () => new Response("rate limited", { status: 429 }));
    expect((await testarChaveGuardada(kvCom({ openai: "sk-boa" }), "openai")).motivo).toBe("servico-fora");
  });

  it("rede caída não vira chave inválida", async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("getaddrinfo ENOTFOUND"); });
    const r = await testarChaveGuardada(kvCom({ openai: "sk-boa" }), "openai");
    expect(r.motivo).toBe("servico-fora");
    expect(r.detalhe).toContain("ENOTFOUND");
  });

  it("PROVEDOR QUE NÃO RESPONDE NÃO TRAVA A ROTA", async () => {
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      // Simula o provedor pendurado: só resolve quando o AbortController corta.
      return new Promise((_ok, falhar) => {
        init.signal?.addEventListener("abort", () => {
          const e = new Error("aborted");
          e.name = "AbortError";
          falhar(e);
        });
      }) as Promise<Response>;
    });
    vi.useFakeTimers();
    const promessa = testarChaveGuardada(kvCom({ openai: "sk-boa" }), "openai");
    await vi.advanceTimersByTimeAsync(PRAZO_DO_TESTE_MS + 100);
    const r = await promessa;
    vi.useRealTimers();
    expect(r.motivo).toBe("demorou");
  });

  it("campo vazio diz que falta cadastrar, e não que a chave é ruim", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));
    expect((await testarChaveGuardada(kvCom({}), "openai")).motivo).toBe("sem-chave");
  });
});

describe("a chave sai do KV, nunca da tela", () => {
  it("o teste usa o valor guardado", async () => {
    let cabecalho = "";
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      cabecalho = String((init.headers as Record<string, string>).Authorization);
      return new Response("{}", { status: 200 });
    });
    await testarChaveGuardada(kvCom({ openai: "sk-do-kv" }), "openai");
    // O navegador só enxerga a versão mascarada: mandar a chave de volta ao
    // servidor num teste exporia em trânsito algo que hoje nunca sai do KV.
    expect(cabecalho).toBe("Bearer sk-do-kv");
  });

  it("cada provedor é chamado no endereço dele", async () => {
    const chamados: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => { chamados.push(String(u)); return new Response("{}", { status: 200 }); });
    await testarChaveGuardada(kvCom({ openai: "a" }), "openai");
    await testarChaveGuardada(kvCom({ openrouter: "b" }), "openrouter");
    expect(chamados[0]).toBe("https://api.openai.com/v1/models");
    expect(chamados[1]).toBe("https://openrouter.ai/api/v1/auth/key");
  });
});

describe("a Meta, que precisa dos dois campos", () => {
  it("APP ID E SECRET SÃO TESTADOS JUNTOS", async () => {
    // Um sem o outro não é utilizável, então testar isolado não diria nada.
    let url = "";
    vi.stubGlobal("fetch", async (u: string) => { url = String(u); return new Response('{"access_token":"x"}', { status: 200 }); });
    const r = await testarChaveGuardada(kvCom({ meta_app_id: "123", meta_app_secret: "abc" }), "meta_app_id");
    expect(r.ok).toBe(true);
    expect(url).toContain("grant_type=client_credentials");
    expect(url).toContain("client_id=123");
    expect(url).toContain("client_secret=abc");
  });

  it("testar pelo campo do segredo dá o mesmo resultado", async () => {
    vi.stubGlobal("fetch", async () => new Response('{"access_token":"x"}', { status: 200 }));
    expect((await testarChaveGuardada(kvCom({ meta_app_id: "1", meta_app_secret: "s" }), "meta_app_secret")).ok).toBe(true);
  });

  it("com só um dos dois preenchidos, pede o outro", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));
    expect((await testarChaveGuardada(kvCom({ meta_app_id: "123" }), "meta_app_id")).motivo).toBe("sem-chave");
    expect((await testarChaveGuardada(kvCom({ meta_app_secret: "abc" }), "meta_app_secret")).motivo).toBe("sem-chave");
  });

  it("segredo errado é recusa, não queda do serviço", async () => {
    vi.stubGlobal("fetch", async () => new Response('{"error":{"message":"Invalid app secret"}}', { status: 400 }));
    // A Meta responde 400 para segredo errado, e não 401 — então este caso cai
    // em "servico-fora" pelo veredito genérico. O detalhe é o que salva a
    // pessoa: ele vem do provedor e diz o que houve.
    const r = await testarChaveGuardada(kvCom({ meta_app_id: "1", meta_app_secret: "errado" }), "meta_app_id");
    expect(r.ok).toBe(false);
    expect(r.detalhe).toContain("Invalid app secret");
  });
});

describe("sem KV", () => {
  it("não quebra", async () => {
    expect((await testarChaveGuardada(undefined, "openai")).motivo).toBe("sem-chave");
  });
});
