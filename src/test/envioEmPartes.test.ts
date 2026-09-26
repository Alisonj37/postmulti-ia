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
    if (init.method === "PUT" && part) {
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
    return onRequest({ request: new Request(url, { ...init, body }), env: { PMIA_MEDIA: bucket } as never });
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
    await expect(enviarEmPartes(video(100), { esperar: semEsperar })).rejects.toThrow(/A conexão caiu ao enviar o vídeo \(parte 1 de 1\)/);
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

  it("não aceita chave inventada (só as geradas pelo servidor)", async () => {
    const bucket = bucketFalso();
    const res = await onRequest({
      request: new Request(`${ORIGEM}/api/media-upload?key=../segredo&uploadId=x&part=1`, { method: "PUT", body: "oi" }),
      env: { PMIA_MEDIA: bucket } as never,
    });
    expect(res.status).toBe(400);
  });
});
