import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { onRequest } from "../../functions/api/hyperframes-assets";
import type { R2Bucket } from "../../cf-shared/mediaStore";
import { envAutenticado, pedidoAutenticado } from "./helpers/sessao";

const translateSceneQueries = vi.fn<(...a: unknown[]) => Promise<string[] | null>>(async () => null);
vi.mock("../../cf-shared/hyperframesQueries", () => ({
  translateSceneQueries: (...a: unknown[]) => translateSceneQueries(...a),
}));

// A rota que busca fotografia gratuita foi a última coisa escrita e a única
// que nunca passou por CI: os workflows do HyperFrames só disparam quando muda
// workers/hyperframes/**, e estes dois commits mexeram só no aplicativo.
// Estes testes fecham essa lacuna.

type Env = Parameters<typeof onRequest>[0]["env"];

const foto = (over: Record<string, unknown> = {}) => ({
  id: over.id ?? "foto-1",
  title: "Escritório com notebook",
  url: "https://cdn.stocksnap.io/escritorio.jpg",
  foreign_landing_url: "https://stocksnap.io/photo/1",
  creator: "Fulano",
  license: "cc0",
  license_url: "https://creativecommons.org/publicdomain/zero/1.0/",
  width: 1080,
  height: 1920,
  mature: false,
  tags: [{ name: "escritorio" }],
  ...over,
});

/** Devolve resultados do Openverse e bytes para qualquer outra URL. */
function servir(porChamada: Array<{ results: unknown[] } | Error>) {
  let i = 0;
  return vi.fn(async (url: unknown) => {
    if (String(url).includes("api.openverse.org")) {
      const proximo = porChamada[Math.min(i++, porChamada.length - 1)];
      if (proximo instanceof Error) throw proximo;
      return new Response(JSON.stringify(proximo), { headers: { "Content-Type": "application/json" } });
    }
    return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/jpeg" } });
  });
}

const pedir = async (body: unknown, env: Partial<Env> = {}) =>
  onRequest({
    request: await pedidoAutenticado("https://app.exemplo/api/hyperframes-assets", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    env: envAutenticado({ HYPERFRAMES_ENABLED: "true", ...env }) as Env,
  });

beforeEach(() => {
  vi.clearAllMocks();
  translateSceneQueries.mockResolvedValue(null);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("rota das fotografias gratuitas", () => {
  it("desligada, não chega nem a bater no Openverse", async () => {
    const f = servir([{ results: [foto()] }]);
    vi.stubGlobal("fetch", f);
    const r = await pedir({ queries: ["escritório"] }, { HYPERFRAMES_ENABLED: undefined });
    expect(r.status).toBe(503);
    expect(f).not.toHaveBeenCalled();
  });

  it("devolve uma fotografia por cena, com crédito e origem", async () => {
    vi.stubGlobal("fetch", servir([{ results: [foto()] }]));
    const r = await pedir({ queries: ["escritório"] });
    const { assets } = (await r.json()) as { assets: Array<Record<string, unknown>> };
    expect(assets[0].url).toBe("https://cdn.stocksnap.io/escritorio.jpg");
    expect(assets[0].license).toBe("CC0");
    expect(assets[0].creator).toBe("Fulano");
    expect(assets[0].sourcePage).toBe("https://stocksnap.io/photo/1");
  });

  it("NÃO REPETE A MESMA FOTO EM DUAS CENAS", async () => {
    // Duas cenas com a mesma imagem viram um vídeo que parece travado — que é
    // exatamente o defeito que este trabalho todo veio consertar.
    vi.stubGlobal("fetch", servir([{ results: [foto({ id: "a" }), foto({ id: "b", url: "https://cdn.stocksnap.io/b.jpg" })] }]));
    const r = await pedir({ queries: ["escritório", "reunião"] });
    const { assets } = (await r.json()) as { assets: Array<{ url: string }> };
    expect(assets[0].url).not.toBe(assets[1].url);
  });

  it("licença que não é CC0 nem domínio público é descartada", async () => {
    // Publicar foto com atribuição obrigatória num Reels sem o crédito visível
    // é problema jurídico, não detalhe estético.
    vi.stubGlobal("fetch", servir([{ results: [foto({ license: "by-sa" })] }]));
    const r = await pedir({ queries: ["escritório"] });
    const { assets } = (await r.json()) as { assets: unknown[] };
    expect(assets[0]).toBeNull();
  });

  it("endereço interno é recusado, mesmo vindo do Openverse", async () => {
    vi.stubGlobal("fetch", servir([{ results: [foto({ url: "http://169.254.169.254/latest/meta-data" })] }]));
    const r = await pedir({ queries: ["escritório"] });
    const { assets } = (await r.json()) as { assets: unknown[] };
    expect(assets[0]).toBeNull();
  });

  it("uma busca que falha não derruba as outras cenas", async () => {
    vi.stubGlobal("fetch", servir([new Error("Openverse caiu"), { results: [foto()] }]));
    const r = await pedir({ queries: ["quebrada", "boa"] });
    const { assets } = (await r.json()) as { assets: unknown[] };
    expect(assets[0]).toBeNull();
    expect(assets[1]).not.toBeNull();
  });

  it("falha ao copiar para o R2 não perde a cena: fica a URL aberta", async () => {
    vi.stubGlobal("fetch", servir([{ results: [foto()] }]));
    const bucket = { put: vi.fn(async () => { throw new Error("R2 fora do ar"); }) } as unknown as R2Bucket;
    const r = await pedir({ queries: ["escritório"] }, { PMIA_MEDIA: bucket });
    const { assets } = (await r.json()) as { assets: Array<{ url: string; stored: boolean }> };
    expect(assets[0].stored).toBe(false);
    expect(assets[0].url).toBe("https://cdn.stocksnap.io/escritorio.jpg");
  });

  it("com R2 disponível, a foto passa a morar no nosso domínio", async () => {
    vi.stubGlobal("fetch", servir([{ results: [foto()] }]));
    const bucket = { put: vi.fn(async () => ({})) } as unknown as R2Bucket;
    const r = await pedir({ queries: ["escritório"] }, { PMIA_MEDIA: bucket });
    const { assets } = (await r.json()) as { assets: Array<{ url: string; stored: boolean }> };
    expect(assets[0].stored).toBe(true);
    expect(assets[0].url).toMatch(/^https:\/\/app\.exemplo\/media\//);
  });

  it("OPENVERSE PENDURADO NÃO PENDURA O PEDIDO", async () => {
    // Sem prazo, uma única busca sem resposta segurava a tela do Studio para
    // sempre — a mesma falha que travava o agente Max.
    // A sessão é assinada ANTES do relógio falso: assinar usa crypto.subtle, que
    // resolve fora do laço de timers, e congelar o relógio no meio disso deixa a
    // requisição sem nunca começar.
    const requisicao = await pedidoAutenticado("https://app.exemplo/api/hyperframes-assets", {
      method: "POST",
      body: JSON.stringify({ queries: ["escritório"] }),
    });

    // shouldAdvanceTime deixa o relógio real correr junto do falso. A rota
    // agora verifica a assinatura da sessão com crypto.subtle, que resolve fora
    // do laço de timers: com o relógio totalmente congelado, essa verificação
    // nunca terminava e o teste travava antes de chegar ao que ele mede.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal(
      "fetch",
      vi.fn((_u: unknown, init: RequestInit) =>
        new Promise((_, falhar) => {
          (init.signal as AbortSignal).addEventListener("abort", () => falhar(new Error("aborted")));
        }),
      ),
    );

    const p = onRequest({ request: requisicao, env: envAutenticado({ HYPERFRAMES_ENABLED: "true" }) as Env });

    // EM PASSOS, e não 20s de uma vez: a rota verifica a assinatura da sessão
    // antes de buscar, e essa verificação resolve fora do laço de timers. Um
    // salto único chegaria ao fim antes de o prazo da busca sequer existir, e o
    // teste ficaria esperando um alarme que nunca foi armado.
    //
    // E o laço anda ATÉ A RESPOSTA CHEGAR, em vez de um número fixo de passos.
    // Com número fixo ele falhava de vez em quando: sob carga, a verificação da
    // sessão não terminava dentro dos passos disponíveis, o alarme não era
    // armado e o teste travava esperando algo que ninguém ia cumprir. Falha de
    // tempo é a pior de todas — some quando você vai olhar.
    let respondeu = false;
    void p.then(() => (respondeu = true));
    for (let passo = 0; passo < 300 && !respondeu; passo++) await vi.advanceTimersByTimeAsync(1_000);

    const { assets } = (await (await p).json()) as { assets: unknown[] };
    expect(assets[0]).toBeNull();
    // Prazo próprio: o padrão de 5 s do vitest estourava sob carga (suíte
    // inteira em paralelo), porque cada passo do relógio falso também espera o
    // relógio real e o crypto.subtle. Reproduzido rodando quatro cópias ao
    // mesmo tempo: "Test timed out in 5000ms". O que o teste mede — a rota
    // desistir do Openverse pendurado — não muda.
  }, 30_000);

  it("sem busca nenhuma, recusa antes de gastar chamada", async () => {
    const f = servir([{ results: [] }]);
    vi.stubGlobal("fetch", f);
    const r = await pedir({ queries: [] });
    expect(r.status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("a busca que realmente vai ao acervo", () => {
  it("O TEXTO DA CENA VIRA BUSCA EM INGLÊS ANTES DE PROCURAR", async () => {
    // A busca saía em português — "novo iphone chegou brasil" — contra um
    // acervo indexado em inglês. Voltava zero, e o vídeo saía sem imagem.
    translateSceneQueries.mockResolvedValue(["hand holding smartphone"]);
    const f = servir([{ results: [foto()] }]);
    vi.stubGlobal("fetch", f);

    const r = await pedir({
      queries: ["novo iphone chegou brasil"],
      sceneTexts: ["O novo iPhone chegou ao Brasil com câmera melhor."],
      topic: "lançamento de celular",
    });
    const { queries, traduzidas } = (await r.json()) as { queries: string[]; traduzidas: boolean };

    expect(traduzidas).toBe(true);
    expect(queries).toEqual(["hand holding smartphone"]);
    expect(String(f.mock.calls[0][0])).toContain("hand+holding+smartphone");
  });

  it("sem tradução disponível, segue com a busca que veio — não cancela", async () => {
    translateSceneQueries.mockResolvedValue(null);
    vi.stubGlobal("fetch", servir([{ results: [foto()] }]));
    const r = await pedir({ queries: ["frutas abacaxi"], sceneTexts: ["Frutas em cena."], topic: "frutas" });
    const { queries, traduzidas } = (await r.json()) as { queries: string[]; traduzidas: boolean };
    expect(traduzidas).toBe(false);
    expect(queries).toEqual(["frutas abacaxi"]);
  });

  it("A BUSCA AMPLA ENTRA QUANDO NADA DA PRIMEIRA SERVE", async () => {
    // Vinte fotos que caem todas na licença davam lista cheia e zero imagem, e
    // a segunda tentativa — que resolveria — nunca acontecia, porque a
    // condição olhava a lista crua em vez dos candidatos utilizáveis.
    vi.stubGlobal(
      "fetch",
      servir([
        { results: [foto({ license: "by-nc" }), foto({ id: "z", license: "by-sa" })] },
        { results: [foto({ id: "ok", url: "https://cdn.stocksnap.io/ok.jpg" })] },
      ]),
    );
    const r = await pedir({ queries: ["escritório"] });
    const { assets } = (await r.json()) as { assets: Array<{ url: string } | null> };
    expect(assets[0]?.url).toBe("https://cdn.stocksnap.io/ok.jpg");
  });
});
