import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRequest, PRAZO_DO_VIDEO_MS } from "../../functions/api/hyperframes-byteplus";

// Um vídeo preso na fila do BytePlus ficava "processando" para sempre: a tela
// e o agente pelo MCP seguiam perguntando sem fim. Agora há prazo — e o vídeo
// que o BytePlus entregar depois do prazo ainda é recuperado.

const TOKEN = "token-mcp-teste";

function kvFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    get: async (k: string) => dados.get(k) ?? null,
    put: async (k: string, v: string) => void dados.set(k, v),
    list: async () => ({ keys: [] }),
  };
}

let resposta: Record<string, unknown> = { status: "running" };

function ambiente(kv: ReturnType<typeof kvFalso>) {
  return {
    HYPERFRAMES_ENABLED: "true",
    MCP_ACCESS_TOKEN: TOKEN,
    BYTEPLUS_API_KEY: "chave-teste",
    PMIA_KV: kv,
  } as never;
}

function jobGuardado(kv: ReturnType<typeof kvFalso>, criadoHaMs: number) {
  const job = {
    id: "job-1",
    kind: "video",
    providerTaskId: "cgt-1",
    status: "processing",
    prompt: "cena",
    createdAt: Date.now() - criadoHaMs,
    updatedAt: Date.now(),
  };
  kv.dados.set("hf_byteplus:job-1", JSON.stringify(job));
}

async function consultar(kv: ReturnType<typeof kvFalso>) {
  const r = await onRequest({
    request: new Request("https://app/api/hyperframes-byteplus", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "status", jobId: "job-1" }),
    }),
    env: ambiente(kv),
  });
  return ((await r.json()) as { job: Record<string, unknown> }).job;
}

beforeEach(() => {
  resposta = { status: "running" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(resposta), { status: 200, headers: { "content-type": "application/json" } })),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("prazo do vídeo no BytePlus", () => {
  it("dentro do prazo, continua processando", async () => {
    const kv = kvFalso();
    jobGuardado(kv, 5 * 60_000);
    expect((await consultar(kv)).status).toBe("processing");
  });

  it("passou do prazo: vira falha com motivo claro, em vez de processar para sempre", async () => {
    const kv = kvFalso();
    jobGuardado(kv, PRAZO_DO_VIDEO_MS + 60_000);
    const job = await consultar(kv);
    expect(job.status).toBe("failed");
    expect(job.expirou).toBe(true);
    expect(String(job.error)).toContain("20 minutos");
  });

  it("se o BytePlus entregar depois do prazo, o vídeo é recuperado", async () => {
    const kv = kvFalso();
    jobGuardado(kv, PRAZO_DO_VIDEO_MS + 60_000);
    expect((await consultar(kv)).status).toBe("failed");

    resposta = { status: "succeeded", content: { video_url: "https://cdn.byteplus.test/video.mp4" } };
    const job = await consultar(kv);
    expect(job.status).toBe("completed");
    expect(job.url).toBe("https://cdn.byteplus.test/video.mp4");
    expect(job.expirou).toBeUndefined();
    expect(job.error).toBeUndefined();
  });

  it("falha de verdade (não por prazo) continua encerrada", async () => {
    const kv = kvFalso();
    kv.dados.set(
      "hf_byteplus:job-1",
      JSON.stringify({ id: "job-1", kind: "video", providerTaskId: "cgt-1", status: "failed", error: "recusado", prompt: "x", createdAt: Date.now(), updatedAt: Date.now() }),
    );
    const antes = (fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    const job = await consultar(kv);
    expect(job.status).toBe("failed");
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(antes);
  });
});
