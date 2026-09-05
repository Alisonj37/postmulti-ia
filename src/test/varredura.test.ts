import { describe, it, expect } from "vitest";
import { emCadaConta, passadasPorConta } from "../../cf-shared/varredura";
import { criarConta, liberarConta, suspenderConta } from "../../cf-shared/contas";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { onRequest as filaDeDms } from "../../functions/api/process-comment-queue";
import { PENDING_DMS_KV_KEY } from "../../cf-shared/commentAutomations";

// O trabalho que roda sem sessão: webhook e agendador. Estas três rotas foram
// as últimas a serem isoladas porque não havia de quem herdar o escopo.

const DIA = 24 * 60 * 60;

function kvFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    get: async (k: string) => dados.get(k) ?? null,
    put: async (k: string, v: string) => void dados.set(k, v),
    delete: async (k: string) => void dados.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({
      keys: [...dados.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
    }),
  };
}

const ambiente = (kv: ReturnType<typeof kvFalso>, contas = true) =>
  ({ PMIA_CONTAS: contas ? "true" : undefined, PMIA_DONO_EMAIL: "dono@x.com", PMIA_KV: kv }) as never;

async function contaLiberada(kv: ReturnType<typeof kvFalso>, email: string) {
  const r = await criarConta(kv, { email, senha: "senha-do-cliente" });
  return liberarConta(kv, r.conta!, { dias: 30 });
}

describe("as passadas por conta", () => {
  it("fora do regime de contas, é UMA passada com o KV inteiro", async () => {
    // É o que estas rotas sempre fizeram, e continuam fazendo na instalação de
    // dono único.
    const kv = kvFalso();
    const passadas = await passadasPorConta(ambiente(kv, false));
    expect(passadas).toHaveLength(1);
    expect(passadas[0].contaId).toBeNull();
    expect(passadas[0].kv).toBe(kv);
  });

  it("uma passada por conta liberada", async () => {
    const kv = kvFalso();
    await contaLiberada(kv, "a@x.com");
    await contaLiberada(kv, "b@x.com");
    const passadas = await passadasPorConta(ambiente(kv));
    expect(passadas).toHaveLength(2);
    expect(passadas.every((p) => p.contaId)).toBe(true);
  });

  it("CONTA AGUARDANDO NÃO ENTRA — cadastrar não liga automação nenhuma", async () => {
    const kv = kvFalso();
    await criarConta(kv, { email: "novo@x.com", senha: "senha-do-cliente" });
    expect(await passadasPorConta(ambiente(kv))).toHaveLength(0);
  });

  it("SUSPENDER TAMBÉM PARA AS AUTOMAÇÕES", async () => {
    // Se o suspenso continuasse respondendo comentário sozinho, o bloqueio
    // seria só da tela — e a automação é a parte que trabalha sem ninguém
    // olhando.
    const kv = kvFalso();
    const conta = await contaLiberada(kv, "atrasado@x.com");
    await suspenderConta(kv, conta, "Pagamento em atraso.");
    expect(await passadasPorConta(ambiente(kv))).toHaveLength(0);
  });

  it("conta vencida não entra, sem ninguém precisar rodar limpeza", async () => {
    const kv = kvFalso();
    const r = await criarConta(kv, { email: "vencido@x.com", senha: "senha-do-cliente" });
    const agora = Math.floor(Date.now() / 1000);
    await liberarConta(kv, r.conta!, { dias: 1 }, agora - 10 * DIA);
    expect(await passadasPorConta(ambiente(kv))).toHaveLength(0);
  });

  it("cada passada enxerga o pedaço da conta dela", async () => {
    const kv = kvFalso();
    const a = await contaLiberada(kv, "a@x.com");
    const b = await contaLiberada(kv, "b@x.com");
    await kvDaConta(kv, a.id)!.put("regra", "a");
    await kvDaConta(kv, b.id)!.put("regra", "b");

    const vistos: string[] = [];
    await emCadaConta(ambiente(kv), async (kvDaVez) => vistos.push((await kvDaVez!.get("regra")) || ""));
    expect(vistos.sort()).toEqual(["a", "b"]);
  });

  it("ERRO NUMA CONTA NÃO DERRUBA AS OUTRAS", async () => {
    // São clientes diferentes: a fila de um não pode ficar parada porque a de
    // outro tem um dado torto.
    const kv = kvFalso();
    const a = await contaLiberada(kv, "a@x.com");
    await contaLiberada(kv, "b@x.com");

    const { resultados, erros } = await emCadaConta(ambiente(kv), async (_kv, passada) => {
      if (passada.contaId === a.id) throw new Error("dado torto");
      return "feito";
    });
    expect(resultados).toEqual(["feito"]);
    expect(erros).toHaveLength(1);
    expect(erros[0].erro).toBe("dado torto");
  });
});

describe("a fila de DMs, pela rota do agendador", () => {
  const pedir = (env: never) =>
    filaDeDms({
      request: new Request("https://app.exemplo/api/process-comment-queue", {
        method: "POST",
        headers: { "X-Cron-Secret": "segredo-do-agendador" },
      }),
      env,
    });

  const comSegredo = (kv: ReturnType<typeof kvFalso>) =>
    ({ ...(ambiente(kv) as object), CRON_SECRET: "segredo-do-agendador" }) as never;

  it("soma o resultado de cada conta e diz por quantas passou", async () => {
    const kv = kvFalso();
    const a = await contaLiberada(kv, "a@x.com");
    const b = await contaLiberada(kv, "b@x.com");
    // Uma DM vencida em cada conta.
    const vencida = JSON.stringify([{ id: "1", runAt: new Date(Date.now() - 60_000).toISOString() }]);
    await kvDaConta(kv, a.id)!.put(PENDING_DMS_KV_KEY, vencida);
    await kvDaConta(kv, b.id)!.put(PENDING_DMS_KV_KEY, vencida);

    const corpo = (await (await pedir(comSegredo(kv))).json()) as { ok: boolean; contas: number; processed: number };
    expect(corpo.ok).toBe(true);
    expect(corpo.contas).toBe(2);
    expect(corpo.processed).toBe(2);
  });

  it("sem o segredo do agendador, não roda", async () => {
    const kv = kvFalso();
    const r = await filaDeDms({
      request: new Request("https://app.exemplo/api/process-comment-queue", { method: "POST" }),
      env: comSegredo(kv),
    });
    expect(r.status).toBe(403);
  });
});
