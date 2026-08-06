import { describe, it, expect, vi, afterEach } from "vitest";
import { waitUntilImageIsFetchable, renderHtmlToImageUrl, renderTemplateToImageUrl } from "../../cf-shared/markupgo";

// O bug real: o POST /image do MarkupGo devolve um Task cujo `url` é o
// ENDEREÇO FUTURO do arquivo — a publicação em files.markupgo.com acontece
// depois. Devolver esse url cru fazia a Graph API da Meta buscar a imagem
// antes dela existir e o Story falhar com 404. O formato feed (1080x1080)
// escapava por renderizar rápido; o story (1080x1920) perdia a corrida.

afterEach(() => vi.unstubAllGlobals());

/** Simula um arquivo que só passa a existir depois de N checagens. */
function fetchReadyAfter(headChecksUntilReady: number, taskUrl = "https://files.markupgo.com/tasks/t1/1.png") {
  let headCount = 0;
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "HEAD") {
      headCount++;
      return { ok: headCount > headChecksUntilReady, status: headCount > headChecksUntilReady ? 200 : 404 };
    }
    if (url.includes("api.markupgo.com")) {
      return { ok: true, status: 200, json: async () => ({ url: taskUrl }), text: async () => "" };
    }
    throw new Error(`rota não simulada: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, headCount: () => headCount };
}

describe("waitUntilImageIsFetchable", () => {
  it("devolve a URL assim que ela responde 200", async () => {
    const { headCount } = fetchReadyAfter(0);
    const url = await waitUntilImageIsFetchable("https://files.markupgo.com/tasks/t1/1.png");
    expect(url).toBe("https://files.markupgo.com/tasks/t1/1.png");
    expect(headCount()).toBe(1);
  });

  it("continua checando enquanto o arquivo ainda não foi publicado (404) — o caso do story", async () => {
    const { headCount } = fetchReadyAfter(3);
    await waitUntilImageIsFetchable("https://files.markupgo.com/tasks/t1/1.png");
    expect(headCount()).toBe(4);
  });

  it("não desiste por falha de rede na própria checagem", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      n++;
      if (n < 3) throw new Error("conexão caiu");
      return { ok: true, status: 200 };
    }));
    await expect(waitUntilImageIsFetchable("https://files.markupgo.com/tasks/t1/1.png")).resolves.toBeTruthy();
    expect(n).toBe(3);
  });

  it("erra com mensagem explícita se o arquivo nunca aparecer, em vez de entregar uma URL que dará 404", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(waitUntilImageIsFetchable("https://files.markupgo.com/tasks/t1/1.png")).rejects.toThrow(
      /não ficou disponível a tempo/,
    );
  }, 30000);
});

describe("renderHtmlToImageUrl", () => {
  it("só devolve a URL depois de confirmar que o arquivo já é buscável", async () => {
    const { fetchMock } = fetchReadyAfter(2);
    const url = await renderHtmlToImageUrl("k", "<h1>oi</h1>", 1080, 1920);
    expect(url).toBe("https://files.markupgo.com/tasks/t1/1.png");

    // A ordem importa: primeiro o POST de render, depois as checagens HEAD.
    const methods = fetchMock.mock.calls.map((c) => (c[1] as RequestInit | undefined)?.method ?? "GET");
    expect(methods[0]).toBe("POST");
    expect(methods.slice(1).every((m) => m === "HEAD")).toBe(true);
  });

  it("passa a altura do story (1080x1920) para o MarkupGo", async () => {
    const { fetchMock } = fetchReadyAfter(0);
    await renderHtmlToImageUrl("k", "<h1>oi</h1>", 1080, 1920);
    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(body.options.properties.width).toBe(1080);
    expect(body.options.properties.height).toBe(1920);
  });
});

describe("renderTemplateToImageUrl", () => {
  it("também espera o arquivo ficar disponível antes de devolver", async () => {
    const { fetchMock } = fetchReadyAfter(1);
    const url = await renderTemplateToImageUrl("k", "tpl1", { title: "oi" });
    expect(url).toBe("https://files.markupgo.com/tasks/t1/1.png");
    expect(fetchMock.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === "HEAD")).toBe(true);
  });
});
