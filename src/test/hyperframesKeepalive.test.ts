import { describe, expect, it, vi } from "vitest";

// O RenderJob depende do runtime da Cloudflare; aqui só importa o roteamento
// do Worker.
vi.mock("../../workers/hyperframes/src/RenderJob.js", () => ({ RenderJob: class {} }));

// Import dinâmico por caminho em variável: o typecheck da raiz não conhece os
// tipos do runtime da Cloudflare que o Worker usa (tem tsconfig próprio).
const caminhoDoWorker = "../../workers/hyperframes/src/index";
const carregar = async () =>
  (await import(/* @vite-ignore */ caminhoDoWorker)).default as { fetch: (r: Request, env: never) => Promise<Response> };

// Um Durable Object sem pedidos de entrada é despejado após 70–140 s, e o
// container morre junto: todo render parava perto dos 100 s. O aviso de
// progresso do container precisa chegar também ao Durable Object.

function ambiente(status: string) {
  const kv = new Map<string, string>([
    ["hf_job:j1", JSON.stringify({ jobId: "j1", status, progress: 40, updatedAt: 0 })],
  ]);
  const stubFetch = vi.fn(async () => new Response(null, { status: 204 }));
  const env = {
    HYPERFRAMES_SECRET: "seg",
    PMIA_KV: {
      get: vi.fn(async (k: string) => kv.get(k) ?? null),
      put: vi.fn(async (k: string, v: string) => void kv.set(k, v)),
    },
    RENDER_JOB: {
      idFromName: vi.fn((nome: string) => nome),
      get: vi.fn(() => ({ fetch: stubFetch })),
    },
  };
  return { env, stubFetch };
}

function progresso() {
  return new Request("https://hf.test/jobs/j1/progress", {
    method: "POST",
    headers: { authorization: "Bearer seg", "content-type": "application/json" },
    body: JSON.stringify({ step: "renderizando", stage: "rendering", progress: 50 }),
  });
}

describe("aviso de progresso mantém o Durable Object vivo", () => {
  it("render em andamento: o aviso vira um pedido ao Durable Object do job", async () => {
    const { env, stubFetch } = ambiente("rendering");
    const worker = await carregar();
    const r = await worker.fetch(progresso(), env as never);
    expect(r.status).toBe(204);
    expect(env.RENDER_JOB.idFromName).toHaveBeenCalledWith("owner:j1");
    expect(stubFetch).toHaveBeenCalledWith("https://render-job/keepalive", { method: "POST" });
  });

  it("job cancelado não é acordado", async () => {
    const { env, stubFetch } = ambiente("cancelled");
    await (await carregar()).fetch(progresso(), env as never);
    expect(stubFetch).not.toHaveBeenCalled();
  });
});
