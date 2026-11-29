import { describe, it, expect, vi, beforeEach } from "vitest";

// VÍDEO DO CELULAR NÃO PODE MORRER NUMA OSCILAÇÃO DA REDE.
//
// O vídeo subia de uma vez só para o armazenamento do Zernio; uma queda no
// meio virava "Failed to fetch" e o TikTok e o Instagram ficavam sem nada.
// Agora ele sobe em pedaços para o bucket do app, e o pedaço que cai é
// reenviado sozinho.

let logado = true;
vi.mock("../../cf-shared/acesso", () => ({
  identificar: async () => (logado ? { conta: null, dono: true } : null),
}));

import { onRequest } from "../../functions/api/media-upload";
import { enviarEmPartes, SemArmazenamentoDoApp, TAMANHO_DA_PARTE } from "@/lib/envioEmPartes";

/** Um bucket de mentira com o mesmo contrato de envio em partes do R2. */
function bucketFalso() {
  const envios = new Map<string, { key: string; partes: Map<number, number>; pronto?: number[] }>();
  const objetos = new Map<string, { bytes: number; tipo?: string }>();
  let n = 0;
  const envio = (key: string, uploadId: string) => ({
    key,
    uploadId,
    async uploadPart(partNumber: number, value: ArrayBuffer) {
      const e = envios.get(uploadId);
      if (!e || e.key !== key) throw new Error("envio desconhecido");
      e.partes.set(partNumber, value.byteLength);
      return { partNumber, etag: `etag-${partNumber}` };
    },
    async complete(parts: { partNumber: number; etag: string }[]) {
      const e = envios.get(uploadId)!;
      for (const p of parts.slice(0, -1)) {
        if ((e.partes.get(p.partNumber) ?? 0) < 5 * 1024 * 1024) throw new Error("parte menor que o mínimo do R2");
      }
      const bytes = parts.reduce((s, p) => s + (e.partes.get(p.partNumber) ?? 0), 0);
      objetos.set(key, { bytes });
      e.pronto = parts.map((p) => p.partNumber);
    },
    async abort() {
      envios.delete(uploadId);
    },
  });
  return {
    envios,
    objetos,
    async createMultipartUpload(key: string) {
      const uploadId = `up-${++n}`;
      envios.set(uploadId, { key, partes: new Map() });
      return envio(key, uploadId);
    },
    resumeMultipartUpload: envio,
  };
}

const ORIGEM = "https://app.exemplo";

/** Liga o cliente ao endpoint de verdade, com falhas de rede programáveis. */
function ligar(bucket: ReturnType<typeof bucketFalso> | undefined, falhas: Record<number, number> = {}) {
  const tentativasPorParte: Record<number, number> = {};
  const chamar = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, ORIGEM);
    const part = Number(url.searchParams.get("part"));
    if ((init.method === "PUT" || url.searchParams.get("action") === "part") && part) {
      tentativasPorParte[part] = (tentativasPorParte[part] ?? 0) + 1;
      if ((falhas[part] ?? 0) >= tentativasPorParte[part]) throw new TypeError("Failed to fetch");
    }
    let body = init.body as BodyInit | undefined;
    if (body instanceof Blob) {
      const blob = body;
      // O Blob do jsdom não tem arrayBuffer().
      body = await new Promise<ArrayBuffer>((ok) => {
        const leitor = new FileReader();
        leitor.onload = () => ok(leitor.result as ArrayBuffer);
        leitor.readAsArrayBuffer(blob);
      });
    }
    // The server has a separate request lifecycle; jsdom's signal is not a Node AbortSignal.
    const serverInit = { ...init, body };
    delete serverInit.signal;
    return onRequest({ request: new Request(url, serverInit), env: { PMIA_MEDIA: bucket } as never });
  });
  globalThis.fetch = chamar as unknown as typeof fetch;
  return { chamar, tentativasPorParte };
}

function video(bytes: number): File {
  return new File([new Uint8Array(bytes)], "video.mp4", { type: "video/mp4" });
}

const semEsperar = async () => {};

describe("envio de vídeo em partes", () => {
  beforeEach(() => {
    logado = true;
  });

  it("sobe um vídeo grande em pedaços e devolve o link público /media", async () => {
    const bucket = bucketFalso();
    ligar(bucket);
    const tamanho = TAMANHO_DA_PARTE * 2 + 123;
    const progresso: number[] = [];
    const url = await enviarEmPartes(video(tamanho), { aoProgredir: (f) => progresso.push(f), esperar: semEsperar });

    expect(url).toMatch(/^https:\/\/app\.exemplo\/media\/\d{4}-\d{2}-\d{2}\/[a-z0-9]+\.mp4$/);
    const key = url.replace(`${ORIGEM}/media/`, "");
    expect(bucket.objetos.get(key)?.bytes).toBe(tamanho);
    expect(progresso).toEqual([1 / 3, 2 / 3, 1]);
  });

  it("quando a rede cai no meio, reenvia só aquele pedaço", async () => {
    const bucket = bucketFalso();
    const { tentativasPorParte } = ligar(bucket, { 2: 2 });
    const url = await enviarEmPartes(video(TAMANHO_DA_PARTE * 2 + 5), { esperar: semEsperar });

    expect(url).toContain("/media/");
    expect(tentativasPorParte).toEqual({ 1: 1, 2: 3, 3: 1 });
  });

  it("se a rede não volta, explica o que houve em vez de 'Failed to fetch' e descarta o envio", async () => {
    const bucket = bucketFalso();
    ligar(bucket, { 1: 99 });
    await expect(enviarEmPartes(video(100), { esperar: semEsperar })).rejects.toThrow(/Não foi possível enviar a mídia \(parte 1 de 1\)/);
    await vi.waitFor(() => expect(bucket.envios.size).toBe(0));
  });

  it("sem bucket configurado, avisa para quem chama usar o caminho antigo", async () => {
    ligar(undefined);
    await expect(enviarEmPartes(video(100), { esperar: semEsperar })).rejects.toBeInstanceOf(SemArmazenamentoDoApp);
  });

  it("recusa quem não está logado e arquivo que não é vídeo nem imagem", async () => {
    const bucket = bucketFalso();
    const pedir = (body: unknown) =>
      onRequest({
        request: new Request(`${ORIGEM}/api/media-upload`, { method: "POST", body: JSON.stringify(body) }),
        env: { PMIA_MEDIA: bucket } as never,
      });

    expect((await pedir({ action: "start", contentType: "text/html" })).status).toBe(400);
    logado = false;
    expect((await pedir({ action: "start", contentType: "video/mp4" })).status).toBe(401);
  });

  it("aceita vídeo da galeria de tablet que chega com file.type vazio", async () => {
    const bucket = bucketFalso();
    ligar(bucket);
    const header = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x00, 0x00]);
    const tabletVideo = new File([header], "1000045123", { type: "" });
    const url = await enviarEmPartes(tabletVideo, { esperar: semEsperar });
    expect(url).toMatch(/^https:\/\/app\.exemplo\/media\/\d{4}-\d{2}-\d{2}\/[a-z0-9]+\.mp4$/);
  });

  it("não aceita chave inventada (só as geradas pelo servidor)", async () => {
    const bucket = bucketFalso();
    const res = await onRequest({
      request: new Request(`${ORIGEM}/api/media-upload?key=../segredo&uploadId=x&part=1`, { method: "PUT", body: "oi" }),
      env: { PMIA_MEDIA: bucket } as never,
    });
    expect(res.status).toBe(400);
  });

  it("envia as partes por POST binário e mantém o tamanho mínimo exigido pelo R2", async () => {
    const bucket = bucketFalso();
    const { chamar } = ligar(bucket);
    await enviarEmPartes(video(TAMANHO_DA_PARTE + 123), { esperar: semEsperar });
    const partes = chamar.mock.calls.filter(([url]) => new URL(url, ORIGEM).searchParams.get("action") === "part");
    expect(partes).toHaveLength(2);
    expect(partes.every(([, init]) => init?.method === "POST")).toBe(true);
    expect(new Headers(partes[0][1]?.headers).get("content-type")).toBe("application/octet-stream");
  });

  it("aceita PUT de clientes antigos no endpoint", async () => {
    const bucket = bucketFalso();
    const envio = await bucket.createMultipartUpload("2026-10-05/abcdefghijkl.mp4");
    const qs = new URLSearchParams({ key: envio.key, uploadId: envio.uploadId, part: "1" });
    const res = await onRequest({ request: new Request(`${ORIGEM}/api/media-upload?${qs}`, { method: "PUT", body: "video" }), env: { PMIA_MEDIA: bucket } as never });
    expect(res.status).toBe(200);
    expect((await res.json()).etag).toBe("etag-1");
  });

  it("não repete uma parte recusada por sessão expirada", async () => {
    const bucket = bucketFalso();
    const { chamar } = ligar(bucket);
    const original = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input, init) => {
      if (String(input).includes("action=part")) {
        return new Response(JSON.stringify({ error: "Não autorizado" }), { status: 401 });
      }
      return original(input, init);
    }) as typeof fetch;
    await expect(enviarEmPartes(video(100), { esperar: semEsperar })).rejects.toThrow("Sua sessão expirou");
    const falhas = vi.mocked(globalThis.fetch).mock.calls.filter(([input]) => String(input).includes("action=part"));
    expect(falhas).toHaveLength(1);
    await vi.waitFor(() => expect(bucket.envios.size).toBe(0));
    expect(chamar).toHaveBeenCalled();
  });

  it("interrompe a espera quando o servidor nunca responde", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    globalThis.fetch = vi.fn((_input, init) => {
      signal = init?.signal as AbortSignal;
      return new Promise<Response>(() => {});
    });
    try {
      const resultado = expect(enviarEmPartes(video(100))).rejects.toThrow("não recebeu resposta dentro do prazo");
      await vi.advanceTimersByTimeAsync(30_000);
      await resultado;
      expect(signal?.aborted).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it("não confunde servidor temporariamente indisponível com bucket não configurado", async () => {
    globalThis.fetch = vi.fn(async () => new Response("Serviço indisponível", { status: 503 }));
    await expect(enviarEmPartes(video(100))).rejects.toThrow("Erro 503 ao iniciar o envio");
  });

  it("uma parte pendurada é abortada sem repetir mais três esperas de dois minutos", async () => {
    const bucket = bucketFalso();
    ligar(bucket);
    const original = globalThis.fetch;
    let signal: AbortSignal | undefined;
    let tentativas = 0;
    globalThis.fetch = vi.fn(async (input, init) => {
      if (String(input).includes("action=part")) {
        tentativas++;
        signal = init?.signal as AbortSignal;
        return new Promise<Response>(() => {});
      }
      return original(input, init);
    }) as typeof fetch;
    vi.useFakeTimers();
    try {
      const resultado = expect(enviarEmPartes(video(100))).rejects.toThrow("dentro do prazo");
      await vi.waitFor(() => expect(tentativas).toBe(1));
      await vi.advanceTimersByTimeAsync(120_000);
      await resultado;
      expect(signal?.aborted).toBe(true);
      expect(tentativas).toBe(1);
      await vi.waitFor(() => expect(bucket.envios.size).toBe(0));
    } finally { vi.useRealTimers(); }
  });
});
