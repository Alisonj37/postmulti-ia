import { describe, it, expect } from "vitest";
import { onRequest } from "../../functions/api/hyperframes/[[path]]";
import { signSession } from "../../cf-shared/session";
import { JOBS_INDEX, jobKey } from "../../cf-shared/hyperframes";
import { MEDIA_KEY } from "../../cf-shared/mediaLibrary";

// ============================================================================
// UM VÍDEO PRONTO NÃO PODE FICAR INVISÍVEL.
//
// Este teste nasceu de um caso real. O dono renderizou, a consulta de
// andamento falhou cinco vezes seguidas, a tela desistiu de perguntar — de
// propósito, para não martelar um servidor com problema — e o render terminou
// sem ninguém ler o resultado.
//
// O arquivo ficou no R2. Pago, existente, e invisível: quem põe o vídeo na
// Biblioteca é justamente a leitura do andamento, e ela nunca aconteceu. A
// mensagem "o render continua no servidor" virou uma promessa que ninguém
// cumpria.
//
// A correção é fazer a LISTAGEM registrar também. Como a tela lista os renders
// ao abrir, reabrir o aplicativo passa a bastar.
// ============================================================================

function kvFalso(inicial: Record<string, string> = {}) {
  const dados = new Map<string, string>(Object.entries(inicial));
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

const JOB_PRONTO = {
  jobId: "job-1",
  status: "completed",
  title: "Vídeo do iPhone 18",
  outputKey: "hyperframes/tenants/owner/renders/job-1/output.mp4",
  width: 1080,
  height: 1920,
};

const SENHA = "senha-do-dono";

/** Um ambiente com o módulo ligado, um job terminado e a Biblioteca vazia. */
function ambiente(job: Record<string, unknown> = JOB_PRONTO) {
  const kv = kvFalso({
    [JOBS_INDEX]: JSON.stringify([job.jobId]),
    [jobKey(String(job.jobId))]: JSON.stringify(job),
  });
  return { env: { PMIA_KV: kv, HYPERFRAMES_ENABLED: "true", APP_PASSWORD: SENHA }, kv };
}

/** A rota exige sessão — e é certo que exija: são os vídeos de alguém. */
async function pedir(env: unknown, caminho: string[]) {
  const token = await signSession(SENHA, 3600);
  return onRequest({
    request: new Request(`https://app.test/api/hyperframes/${caminho.join("/")}`, {
      headers: { authorization: `Bearer ${token}` },
    }),
    env,
    params: { path: caminho },
  } as unknown as Parameters<typeof onRequest>[0]);
}

const acervo = (kv: ReturnType<typeof kvFalso>) =>
  JSON.parse(kv.dados.get(MEDIA_KEY) || "[]") as { url: string; title: string; folder?: string }[];

describe("a listagem de renders recupera vídeo esquecido", () => {
  it("SÓ ABRIR O APLICATIVO põe na Biblioteca o que terminou sem ninguém olhando", async () => {
    const { env, kv } = ambiente();
    expect(acervo(kv), "a Biblioteca começa vazia").toHaveLength(0);

    const resposta = await pedir(env, ["render"]);
    expect(resposta.status).toBe(200);

    const itens = acervo(kv);
    expect(itens, "o vídeo pronto não entrou na Biblioteca pela listagem").toHaveLength(1);
    expect(itens[0].url).toContain(JOB_PRONTO.outputKey);
    expect(itens[0].title).toBe("Vídeo do iPhone 18");
    expect(itens[0].folder).toBe("HyperFrames");
  });

  it("registrar é idempotente — abrir duas vezes não duplica o vídeo", async () => {
    const { env, kv } = ambiente();
    await pedir(env, ["render"]);
    await pedir(env, ["render"]);
    expect(acervo(kv)).toHaveLength(1);
  });

  it("a rota de UM job continua registrando, como antes", async () => {
    const { env, kv } = ambiente();
    await pedir(env, ["render", "job-1"]);
    expect(acervo(kv)).toHaveLength(1);
  });

  it("render em andamento não entra na Biblioteca", async () => {
    // Só o que terminou. Um job a 92% não tem arquivo para registrar.
    const { env, kv } = ambiente({ ...JOB_PRONTO, status: "rendering" });
    await pedir(env, ["render"]);
    expect(acervo(kv)).toHaveLength(0);
  });

  it("render terminado SEM arquivo não inventa item", async () => {
    const { env, kv } = ambiente({ ...JOB_PRONTO, outputKey: undefined });
    await pedir(env, ["render"]);
    expect(acervo(kv)).toHaveLength(0);
  });

  it("a listagem devolve os jobs mesmo assim", async () => {
    const { env } = ambiente();
    const corpo = (await (await pedir(env, ["render"])).json()) as { jobs: { jobId: string }[] };
    expect(corpo.jobs).toHaveLength(1);
    expect(corpo.jobs[0].jobId).toBe("job-1");
  });
});
