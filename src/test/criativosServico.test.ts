import { describe, it, expect, vi, beforeEach } from "vitest";

// O ROBÔ DE CRIATIVOS EM SEGUNDO PLANO, PELA TELA.
//
// A tela gerava tudo no navegador: fechar a aba no meio deixava o Kie.ai
// cobrando imagens que ninguém via, e os links expiravam se ninguém clicasse
// em "Salvar". Estes testes rodam as rotas de verdade com a rede de mentira.

// ── Dependências de fora, todas de mentira ─────────────────────────────────

function kvFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    async get(k: string) {
      return dados.get(k) ?? null;
    },
    async put(k: string, v: string) {
      dados.set(k, v);
    },
    async delete(k: string) {
      dados.delete(k);
    },
    async list({ prefix }: { prefix: string }) {
      return { keys: [...dados.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) };
    },
  };
}

let kv = kvFalso();
let chaves: Record<string, string> = {};
let logado = true;

vi.mock("../../cf-shared/acesso", () => ({
  identificar: async () => (logado ? { conta: null, dono: true } : null),
  kvDoPedido: () => kv,
}));
vi.mock("../../cf-shared/chavesDaConta", () => ({
  chaveGuardada: async (_kv: unknown, nome: string) => chaves[nome] ?? "",
}));

const analisar = vi.fn(async () => JSON.stringify({ persona: "quem treina", beneficio_visual: "força" }));
vi.mock("../../cf-shared/criativos", async () => {
  const real = await vi.importActual<typeof import("../../cf-shared/criativos")>("../../cf-shared/criativos");
  return { ...real, analisarProdutoComVisao: () => analisar() };
});

const escrever = vi.fn(async () =>
  JSON.stringify({ prompts: [1, 2, 3, 4].map((n) => ({ prompt: `anúncio ${n}`, descricao: `peça ${n}` })) }),
);
vi.mock("../../cf-shared/serverAi", () => ({ generateServerText: (...a: unknown[]) => escrever(...(a as [])) }));

let tarefas = 0;
const recusar = new Set<number>();
const status = new Map<string, { status: "processing" | "completed" | "failed"; urls: string[]; error?: string }>();
vi.mock("../../cf-shared/kieai", () => ({
  createKieImageTask: async () => {
    tarefas += 1;
    if (recusar.has(tarefas)) throw new Error("Kie.ai sem saldo (402)");
    return { taskId: `t${tarefas}`, family: "jobs" };
  },
  getKieTaskStatus: async (_k: string, { taskId }: { taskId: string }) => {
    const s = status.get(taskId);
    if (!s) throw new Error("rede caiu");
    return s;
  },
}));

const copiar = vi.fn(async (_b: unknown, url: string) => ({ url: `https://app/media/2026-09-27/${url.slice(-2)}.png`, key: `2026-09-27/${url.slice(-2)}.png`, bytes: 1, contentType: "image/png" }));
vi.mock("../../cf-shared/mediaStore", () => ({ copyToBucket: (...a: unknown[]) => copiar(...(a as [unknown, string])) }));

import { onRequest as iniciar } from "../../functions/api/criativos";
import { onRequest as acompanhar, PASTA_DOS_CRIATIVOS } from "../../functions/api/criativos-status";
import { atualizarJobDeCriativos, PRAZO_DA_PECA_MS } from "../../cf-shared/criativosServico";
import type { JobDeCriativos } from "../../cf-shared/criativosJob";
import { MEDIA_JOURNAL_PREFIX } from "../../cf-shared/mediaLibrary";

const bucket = {};

function pedir(corpo: Record<string, unknown>) {
  return iniciar({
    request: new Request("https://app/api/criativos", { method: "POST", body: JSON.stringify(corpo) }),
    env: {} as never,
  });
}

function consultar(jobId?: string) {
  const qs = jobId ? `?jobId=${jobId}` : "";
  return acompanhar({ request: new Request(`https://app/api/criativos-status${qs}`), env: { PMIA_MEDIA: bucket } as never });
}

const FOTO = "https://cdn.exemplo/whey.jpg";

beforeEach(() => {
  kv = kvFalso();
  chaves = { openai: "sk-o", kieai: "kie" };
  logado = true;
  tarefas = 0;
  recusar.clear();
  status.clear();
  analisar.mockClear();
  escrever.mockClear();
  copiar.mockClear();
});

describe("pedir criativos pela tela", () => {
  it("SEM A CHAVE DO KIE.AI, recusa antes de pagar a análise", async () => {
    chaves = { openai: "sk-o" };
    const res = await pedir({ fotoUrl: FOTO, quantidade: 2 });
    expect(res.status).toBe(400);
    expect((await res.json()).falta).toBe("kieai");
    expect(analisar).not.toHaveBeenCalled();
  });

  it("foto http (que o Kie.ai recusa) é barrada na porta", async () => {
    const res = await pedir({ fotoUrl: "http://cdn.exemplo/whey.jpg" });
    expect(res.status).toBe(400);
    expect(analisar).not.toHaveBeenCalled();
  });

  it("volta na hora com as peças NA FILA, sem esperar as imagens, e guarda no histórico", async () => {
    const res = await pedir({ fotoUrl: FOTO, quantidade: 3, detalhe: "whey 900g" });
    expect(res.status).toBe(200);
    const { job } = await res.json();
    expect(job.estado).toBe("gerando");
    // Pediu 3: o modelo escreveu 4, mas só 3 viram tarefa paga.
    expect(job.pecas).toHaveLength(3);
    expect(tarefas).toBe(3);
    expect(job.pecas[0].descricao).toBe("peça 1");

    const lista = await (await consultar()).json();
    expect(lista.jobs.map((j: { jobId: string }) => j.jobId)).toEqual([job.jobId]);
  });

  it("o modelo de texto escolhido é usado; se falhar, cai no padrão do servidor", async () => {
    escrever.mockRejectedValueOnce(new Error("sem crédito no OpenRouter"));
    const res = await pedir({ fotoUrl: FOTO, quantidade: 1, modeloTexto: "anthropic/claude-sonnet-5", provedorTexto: "openrouter" });
    expect(res.status).toBe(200);
    expect(escrever).toHaveBeenCalledTimes(2);
    const primeira = escrever.mock.calls[0] as unknown as [{ model: string }, string, number, string, string];
    expect(primeira[0].model).toBe("anthropic/claude-sonnet-5");
    expect(primeira[4]).toBe("openrouter");
  });

  it("uma tarefa recusada não derruba as outras; todas recusadas vira erro claro", async () => {
    recusar.add(2);
    const { job } = await (await pedir({ fotoUrl: FOTO, quantidade: 3 })).json();
    expect(job.pecas.map((p: { estado: string }) => p.estado)).toEqual(["gerando", "falhou", "gerando"]);
    expect(job.pecas[1].erro).toContain("402");

    tarefas = 0;
    [1, 2, 3].forEach((n) => recusar.add(n));
    const res = await pedir({ fotoUrl: FOTO, quantidade: 3 });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toContain("Nenhuma imagem entrou na fila");
  });

  it("sem login não entra", async () => {
    logado = false;
    expect((await pedir({ fotoUrl: FOTO })).status).toBe(401);
  });
});

describe("acompanhar e guardar", () => {
  it("a imagem pronta é COPIADA para o bucket e entra sozinha na Biblioteca", async () => {
    const { job } = await (await pedir({ fotoUrl: FOTO, quantidade: 2, detalhe: "whey" })).json();
    status.set("t1", { status: "completed", urls: ["https://kie.tmp/a1"] });
    status.set("t2", { status: "processing", urls: [] });

    const r = await (await consultar(job.jobId)).json();
    expect(r.job.pecas[0]).toMatchObject({ estado: "pronta", url: "https://app/media/2026-09-27/a1.png" });
    expect(r.job.pecas[1].estado).toBe("gerando");
    expect(r.job.estado).toBe("gerando");

    const entrada = JSON.parse(kv.dados.get(`${MEDIA_JOURNAL_PREFIX}criativo-${job.jobId}-0`)!);
    expect(entrada).toMatchObject({
      url: "https://app/media/2026-09-27/a1.png",
      kind: "image",
      folder: PASTA_DOS_CRIATIVOS,
      storedKey: "2026-09-27/a1.png",
      title: "peça 1",
    });

    // Peça pronta não é perguntada nem copiada de novo.
    status.set("t2", { status: "completed", urls: ["https://kie.tmp/b2"] });
    const fim = await (await consultar(job.jobId)).json();
    expect(fim.job.estado).toBe("pronto");
    expect(copiar).toHaveBeenCalledTimes(2);
  });

  it("falha de REDE na consulta não marca a peça como perdida", async () => {
    const { job } = await (await pedir({ fotoUrl: FOTO, quantidade: 1 })).json();
    const r = await (await consultar(job.jobId)).json();
    expect(r.job.pecas[0].estado).toBe("gerando");
  });

  it("pedido desconhecido responde 404", async () => {
    expect((await consultar("nao-existe")).status).toBe(404);
  });
});

describe("regras da atualização", () => {
  const job = (): JobDeCriativos => ({
    jobId: "j",
    criadoEm: 0,
    atualizadoEm: 0,
    fotoUrl: FOTO,
    estilo: "auto",
    analise: {},
    pecas: [{ taskId: "x", prompt: "p", estado: "gerando" }],
  });

  it("se a cópia falhar, a peça fica pronta com o link original em vez de travar", async () => {
    const j = job();
    await atualizarJobDeCriativos(j, {
      consultar: async () => ({ status: "completed", urls: ["https://kie.tmp/z"] }),
      guardar: async () => {
        throw new Error("bucket fora");
      },
      agora: () => 1,
    });
    expect(j.pecas[0]).toMatchObject({ estado: "pronta", url: "https://kie.tmp/z", guardada: false });
  });

  it("peça que o Kie.ai nunca entrega vira 'falhou' depois do prazo, e a tela para de consultar", async () => {
    const j = job();
    const mudou = await atualizarJobDeCriativos(j, {
      consultar: async () => ({ status: "processing", urls: [] }),
      agora: () => PRAZO_DA_PECA_MS + 1,
    });
    expect(mudou).toBe(true);
    expect(j.pecas[0].estado).toBe("falhou");
    expect(j.pecas[0].erro).toContain("30 minutos");
  });
});
