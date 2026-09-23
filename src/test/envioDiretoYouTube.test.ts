import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// O VÍDEO DO APARELHO VAI DIRETO PARA O YOUTUBE.
//
// Publicar no YouTube "sem Zernio" com um vídeo do celular falhava com "Failed
// to fetch": antes de ir ao YouTube, o arquivo subia para o armazenamento do
// ZERNIO só para ganhar um link, e o servidor depois baixava o vídeo inteiro
// para a memória, com teto de ~95 MB. Um vídeo de 10 minutos morria no
// primeiro passo e, se passasse, seria recusado no segundo.
//
// Agora o servidor só abre a sessão e o navegador envia em pedaços de 8 MB,
// retomando de onde parou quando a rede cai.

const apiFetch = vi.fn();
vi.mock("@/lib/apiClient", () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { enviarVideoAoYouTube, PEDACO_BYTES } from "@/services/youtubeService";
import { precisaHospedar } from "@/lib/hospedagemDaMidia";

const SESSAO = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc";
const json = (d: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json", ...headers } });
const incompleto = (range?: string) => new Response(null, { status: 308, headers: range ? { range } : {} });

/** Um vídeo de `mb` MiB — o conteúdo não importa, o tamanho sim. */
const video = (mb: number) => new File([new Uint8Array(mb * 1024 * 1024)], "v.mp4", { type: "video/mp4" });
const dados = { accountId: "yt-1", title: "Custo da Arrogância", description: "d" };
const semEspera = async () => undefined;

type Pedido = { url: string; init?: RequestInit };
let pedidosAoGoogle: Pedido[];

function servidorResponde() {
  apiFetch.mockImplementation(async (_url: string, init: RequestInit) => {
    const corpo = JSON.parse(String(init.body));
    if (corpo.action === "iniciar") return json({ ok: true, uploadUrl: SESSAO });
    if (corpo.action === "concluir") return json({ ok: true, url: `https://www.youtube.com/watch?v=${corpo.videoId}` });
    return json({ error: "inesperado" }, 400);
  });
}

const intervalo = (p: Pedido) => new Headers(p.init?.headers).get("content-range");

beforeEach(() => {
  apiFetch.mockReset();
  pedidosAoGoogle = [];
  servidorResponde();
});

describe("envio em pedaços", () => {
  it("manda o arquivo em pedaços de 8 MB, com o intervalo certo em cada um", async () => {
    const google = vi.fn(async (url: string, init?: RequestInit) => {
      pedidosAoGoogle.push({ url, init });
      const n = pedidosAoGoogle.length;
      return n < 3 ? incompleto(`bytes=0-${n * PEDACO_BYTES - 1}`) : json({ id: "vid123" }, 200);
    });

    const r = await enviarVideoAoYouTube(video(20), dados, undefined, { fetch: google as never, esperar: semEspera });

    const total = 20 * 1024 * 1024;
    expect(pedidosAoGoogle.map(intervalo)).toEqual([
      `bytes 0-${PEDACO_BYTES - 1}/${total}`,
      `bytes ${PEDACO_BYTES}-${2 * PEDACO_BYTES - 1}/${total}`,
      `bytes ${2 * PEDACO_BYTES}-${total - 1}/${total}`,
    ]);
    expect(pedidosAoGoogle.every((p) => p.url === SESSAO)).toBe(true);
    expect(r).toMatchObject({ ok: true, videoId: "vid123" });
  });

  it("o servidor nunca vê os bytes do vídeo — só abre e fecha a sessão", async () => {
    const google = vi.fn(async (url: string, init?: RequestInit) => {
      pedidosAoGoogle.push({ url, init });
      return json({ id: "v" }, 200);
    });

    await enviarVideoAoYouTube(video(1), dados, undefined, { fetch: google as never, esperar: semEspera });

    const acoes = apiFetch.mock.calls.map((c) => JSON.parse(String((c[1] as RequestInit).body)).action);
    expect(acoes).toEqual(["iniciar", "concluir"]);
    // Nenhuma chamada do servidor carrega o arquivo.
    for (const c of apiFetch.mock.calls) expect(String((c[1] as RequestInit).body).length).toBeLessThan(2000);
  });

  it("avisa o servidor do tamanho exato e do tipo, para ele abrir a sessão certa", async () => {
    const google = vi.fn(async () => json({ id: "v" }, 200));
    await enviarVideoAoYouTube(video(3), dados, undefined, { fetch: google as never, esperar: semEspera });

    const ini = JSON.parse(String((apiFetch.mock.calls[0][1] as RequestInit).body));
    expect(ini).toMatchObject({ action: "iniciar", tamanho: 3 * 1024 * 1024, contentType: "video/mp4", title: "Custo da Arrogância" });
  });

  it("sem cabeçalho Range, conta o pedaço inteiro como aceito", async () => {
    // O Google nem sempre expõe o Range ao navegador.
    const google = vi.fn(async (url: string, init?: RequestInit) => {
      pedidosAoGoogle.push({ url, init });
      return pedidosAoGoogle.length < 2 ? incompleto() : json({ id: "v" }, 200);
    });
    await enviarVideoAoYouTube(video(10), dados, undefined, { fetch: google as never, esperar: semEspera });
    expect(intervalo(pedidosAoGoogle[1])).toBe(`bytes ${PEDACO_BYTES}-${10 * 1024 * 1024 - 1}/${10 * 1024 * 1024}`);
  });
});

describe("quando a rede cai", () => {
  it("pergunta até onde chegou e continua dali, sem recomeçar", async () => {
    const total = 20 * 1024 * 1024;
    const meio = PEDACO_BYTES + 1024 * 1024; // o Google gravou 1 MB além do primeiro pedaço
    let caiu = false;
    const google = vi.fn(async (url: string, init?: RequestInit) => {
      pedidosAoGoogle.push({ url, init });
      const faixa = intervalo(pedidosAoGoogle[pedidosAoGoogle.length - 1]) || "";
      if (faixa === `bytes */${total}`) return incompleto(`bytes=0-${meio - 1}`);
      if (faixa.startsWith(`bytes ${PEDACO_BYTES}-`) && !caiu) {
        caiu = true;
        throw new TypeError("Failed to fetch");
      }
      if (faixa.startsWith("bytes 0-")) return incompleto(`bytes=0-${PEDACO_BYTES - 1}`);
      if (faixa.endsWith(`-${total - 1}/${total}`)) return json({ id: "vid" }, 200);
      return incompleto(faixa.replace(/^bytes (\d+)-(\d+)\/.*/, "bytes=0-$2"));
    });

    const r = await enviarVideoAoYouTube(video(20), dados, undefined, { fetch: google as never, esperar: semEspera });

    expect(r.videoId).toBe("vid");
    const faixas = pedidosAoGoogle.map(intervalo);
    expect(faixas).toContain(`bytes */${total}`);
    // Depois da pergunta, o envio retoma EXATAMENTE do byte confirmado.
    const depois = faixas[faixas.indexOf(`bytes */${total}`) + 1];
    expect(depois).toMatch(new RegExp(`^bytes ${meio}-`));
    // E o primeiro pedaço não foi reenviado.
    expect(faixas.filter((f) => f?.startsWith("bytes 0-"))).toHaveLength(1);
  });

  it("desiste depois de várias quedas seguidas, e registra a falha", async () => {
    const google = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    await expect(
      enviarVideoAoYouTube(video(1), dados, undefined, { fetch: google as never, esperar: semEspera }),
    ).rejects.toThrow(/conexão caiu várias vezes/);

    const ultimo = JSON.parse(String((apiFetch.mock.calls.at(-1)![1] as RequestInit).body));
    expect(ultimo).toMatchObject({ action: "concluir", error: expect.stringMatching(/conexão caiu/) });
  });

  it("erro 5xx do Google é passageiro: tenta o mesmo pedaço de novo", async () => {
    let primeira = true;
    const google = vi.fn(async (url: string, init?: RequestInit) => {
      pedidosAoGoogle.push({ url, init });
      const faixa = intervalo(pedidosAoGoogle[pedidosAoGoogle.length - 1]) || "";
      if (faixa.startsWith("bytes */")) return incompleto();
      if (primeira) {
        primeira = false;
        return json({ error: { message: "backend error" } }, 503);
      }
      return json({ id: "vid" }, 200);
    });

    const r = await enviarVideoAoYouTube(video(1), dados, undefined, { fetch: google as never, esperar: semEspera });

    expect(r.videoId).toBe("vid");
    expect(pedidosAoGoogle.filter((p) => intervalo(p)?.startsWith("bytes 0-"))).toHaveLength(2);
  });

  it("recusa do YouTube (4xx) não é tentada de novo — é resposta, não queda", async () => {
    const google = vi.fn(async () => json({ error: { message: "quota excedida" } }, 403));

    await expect(
      enviarVideoAoYouTube(video(1), dados, undefined, { fetch: google as never, esperar: semEspera }),
    ).rejects.toThrow("quota excedida");
    expect(google).toHaveBeenCalledTimes(1);
  });
});

describe("quando hospedar o arquivo antes de publicar", () => {
  const base = { temArquivo: true, arquivoEhVideo: true, lotesZernio: 0 };

  it("vídeo do aparelho só para o YouTube: NÃO hospeda — é o caso que falhava", () => {
    expect(precisaHospedar({ ...base, diretos: ["youtube:a"] })).toBe(false);
    expect(precisaHospedar({ ...base, diretos: ["youtube:a", "youtube:b"] })).toBe(false);
  });

  it("com Meta ou LinkedIn junto, hospeda — eles buscam por link", () => {
    expect(precisaHospedar({ ...base, diretos: ["youtube:a", "meta:m"] })).toBe(true);
    expect(precisaHospedar({ ...base, diretos: ["linkedin:l"] })).toBe(true);
  });

  it("imagem para o YouTube continua hospedando (o YouTube recusa, mas com a mensagem certa)", () => {
    expect(precisaHospedar({ ...base, arquivoEhVideo: false, diretos: ["youtube:a"] })).toBe(true);
  });

  it("vários lotes do Zernio hospedam uma vez só", () => {
    expect(precisaHospedar({ ...base, lotesZernio: 2, diretos: [] })).toBe(true);
  });

  it("sem arquivo, nada a hospedar", () => {
    expect(precisaHospedar({ ...base, temArquivo: false, diretos: ["meta:m"] })).toBe(false);
  });
});
