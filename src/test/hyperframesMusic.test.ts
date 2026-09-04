import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { onRequest, CLIMAS_DISPONIVEIS } from "../../functions/api/hyperframes-music";
import type { R2Bucket } from "../../cf-shared/mediaStore";
import { envAutenticado, pedidoAutenticado } from "./helpers/sessao";

type Env = Parameters<typeof onRequest>[0]["env"];

const faixa = (over: Record<string, unknown> = {}) => ({
  id: "f1",
  title: "Manhã tranquila",
  url: "https://cdn.freesound.org/manha.mp3",
  foreign_landing_url: "https://openverse.org/audio/f1",
  creator: "Fulano",
  license: "cc0",
  duration: 30_000,
  mature: false,
  ...over,
});

function servir(resultados: unknown[] | Error) {
  return vi.fn(async (url: unknown) => {
    if (String(url).includes("api.openverse.org")) {
      if (resultados instanceof Error) throw resultados;
      return new Response(JSON.stringify({ results: resultados }), {
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "audio/mpeg" } });
  });
}

const pedir = async (body: unknown, env: Partial<Env> = {}) =>
  onRequest({
    request: await pedidoAutenticado("https://app.exemplo/api/hyperframes-music", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    env: envAutenticado({ HYPERFRAMES_ENABLED: "true", ...env }) as Env,
  });

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe("trilha gratuita", () => {
  it("desligada, não chega nem a bater no acervo", async () => {
    const f = servir([faixa()]);
    vi.stubGlobal("fetch", f);
    const r = await pedir({ mood: "calmo", seconds: 10 }, { HYPERFRAMES_ENABLED: undefined });
    expect(r.status).toBe(503);
    expect(f).not.toHaveBeenCalled();
  });

  it("devolve a faixa com crédito, licença e duração", async () => {
    vi.stubGlobal("fetch", servir([faixa()]));
    const { track } = (await (await pedir({ mood: "calmo", seconds: 10 })).json()) as {
      track: Record<string, unknown>;
    };
    expect(track.title).toBe("Manhã tranquila");
    expect(track.license).toBe("CC0");
    expect(track.seconds).toBe(30);
    expect(track.sourcePage).toBe("https://openverse.org/audio/f1");
  });

  it("PREFERE A FAIXA QUE COBRE O VÍDEO INTEIRO", async () => {
    // Trilha mais curta que o vídeo entrega silêncio no fim, e silêncio no fim
    // soa como defeito — não como escolha.
    vi.stubGlobal(
      "fetch",
      servir([
        faixa({ id: "curta", title: "Curta", duration: 8_000, url: "https://cdn.x/curta.mp3" }),
        faixa({ id: "certa", title: "Certa", duration: 22_000, url: "https://cdn.x/certa.mp3" }),
      ]),
    );
    const { track } = (await (await pedir({ mood: "calmo", seconds: 20 })).json()) as { track: { title: string } };
    expect(track.title).toBe("Certa");
  });

  it("entre as que cobrem, a mais próxima ganha", async () => {
    vi.stubGlobal(
      "fetch",
      servir([
        faixa({ id: "longa", title: "Longa", duration: 300_000, url: "https://cdn.x/longa.mp3" }),
        faixa({ id: "justa", title: "Justa", duration: 25_000, url: "https://cdn.x/justa.mp3" }),
      ]),
    );
    const { track } = (await (await pedir({ mood: "calmo", seconds: 20 })).json()) as { track: { title: string } };
    expect(track.title).toBe("Justa");
  });

  it("LICENÇA COM ATRIBUIÇÃO OBRIGATÓRIA É DESCARTADA", async () => {
    // Um Reels não tem onde exibir o crédito sem estragar a peça. Recusar aqui
    // é melhor que o dono descobrir depois de publicar.
    vi.stubGlobal("fetch", servir([faixa({ license: "by-nc" }), faixa({ id: "b", license: "by-sa" })]));
    const r = await pedir({ mood: "calmo", seconds: 10 });
    expect(r.status).toBe(404);
    expect(((await r.json()) as { error: string }).error).toMatch(/CC0|domínio público/i);
  });

  it("endereço interno é recusado mesmo vindo do acervo", async () => {
    vi.stubGlobal("fetch", servir([faixa({ url: "http://169.254.169.254/latest" })]));
    expect((await pedir({ mood: "calmo", seconds: 10 })).status).toBe(404);
  });

  it("com R2, a trilha passa a morar no nosso domínio", async () => {
    // Link de terceiro que expira depois do projeto salvo transforma um vídeo
    // pronto em erro no render.
    vi.stubGlobal("fetch", servir([faixa()]));
    const bucket = { put: vi.fn(async () => ({})) } as unknown as R2Bucket;
    const { track } = (await (await pedir({ mood: "calmo", seconds: 10 }, { PMIA_MEDIA: bucket })).json()) as {
      track: { url: string; stored: boolean };
    };
    expect(track.stored).toBe(true);
    expect(track.url).toMatch(/^https:\/\/app\.exemplo\/media\//);
  });

  it("R2 fora do ar não perde a trilha: fica a URL aberta", async () => {
    vi.stubGlobal("fetch", servir([faixa()]));
    const bucket = { put: vi.fn(async () => { throw new Error("R2 caiu"); }) } as unknown as R2Bucket;
    const { track } = (await (await pedir({ mood: "calmo", seconds: 10 }, { PMIA_MEDIA: bucket })).json()) as {
      track: { url: string; stored: boolean };
    };
    expect(track.stored).toBe(false);
    expect(track.url).toBe("https://cdn.freesound.org/manha.mp3");
  });

  it("clima desconhecido cai no calmo em vez de dar erro", async () => {
    const f = servir([faixa()]);
    vi.stubGlobal("fetch", f);
    const r = await pedir({ mood: "reggaeton-de-terça", seconds: 10 });
    expect(r.status).toBe(200);
    expect(String(f.mock.calls[0][0])).toContain("calm");
  });

  it("acervo fora do ar vira 502 com motivo, não exceção", async () => {
    vi.stubGlobal("fetch", servir(new Error("Openverse caiu")));
    const r = await pedir({ mood: "calmo", seconds: 10 });
    expect(r.status).toBe(502);
  });

  it("os climas oferecidos na tela existem no servidor", async () => {
    expect(CLIMAS_DISPONIVEIS).toContain("calmo");
    expect(CLIMAS_DISPONIVEIS).toContain("epico");
  });
});
