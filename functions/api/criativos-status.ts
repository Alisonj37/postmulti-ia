// Acompanhar os pedidos do Robô de Criativos. Rota: /api/criativos-status
//
//   GET                → os últimos pedidos (histórico), como estavam da última vez
//   GET ?jobId=…       → pergunta ao Kie.ai o que ficou pronto, guarda e devolve
//
// Cada imagem pronta é COPIADA para o bucket do app e entra sozinha na
// Biblioteca. Os links do Kie.ai expiram em poucos dias; os do bucket, não.
// Antes a imagem só ia para a Biblioteca se a pessoa lembrasse de clicar.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { chaveGuardada } from "../../cf-shared/chavesDaConta";
import {
  CHAVE_DO_HISTORICO_DE_CRIATIVOS,
  TTL_DO_JOB,
  chaveDoJobDeCriativos,
  type JobDeCriativos,
} from "../../cf-shared/criativosJob";
import { atualizarJobDeCriativos, resumoDoJob } from "../../cf-shared/criativosServico";
import { getKieTaskStatus } from "../../cf-shared/kieai";
import { readList, type KVNamespace } from "../../cf-shared/kvStore";
import { MEDIA_JOURNAL_PREFIX } from "../../cf-shared/mediaLibrary";
import { copyToBucket, type R2Bucket } from "../../cf-shared/mediaStore";
import { withTimeout } from "../../cf-shared/timeout";

interface Env extends AcessoEnv {
  PMIA_MEDIA?: R2Bucket;
}

/** A pasta da Biblioteca onde os criativos caem. */
export const PASTA_DOS_CRIATIVOS = "Robô de Criativos";

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function lerJob(kv: KVNamespace, jobId: string): Promise<JobDeCriativos | null> {
  const cru = await kv.get(chaveDoJobDeCriativos(jobId));
  if (!cru) return null;
  try {
    return JSON.parse(cru) as JobDeCriativos;
  } catch {
    return null;
  }
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method !== "GET") return json({ error: "Use GET" }, 405);

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  const kv = kvDoPedido(env, identidade) as KVNamespace | undefined;
  if (!kv) return json({ jobs: [] });

  const url = new URL(request.url);
  const jobId = url.searchParams.get("jobId");

  if (!jobId) {
    const ids = await readList<string>(kv, CHAVE_DO_HISTORICO_DE_CRIATIVOS);
    const jobs = (await Promise.all(ids.map((id) => lerJob(kv, id)))).filter((j): j is JobDeCriativos => !!j);
    return json({ jobs: jobs.map(resumoDoJob) });
  }

  const job = await lerJob(kv, jobId);
  if (!job) return json({ error: "Pedido não encontrado. Ele expira em sete dias." }, 404);

  const chaveKie = (await chaveGuardada(kv, "kieai")).trim();
  if (!chaveKie) return json({ job: resumoDoJob(job), aviso: "Cadastre a chave do Kie.ai em Configurações para acompanhar a geração." });

  const bucket = env.PMIA_MEDIA;
  const origem = url.origin;
  const mudou = await atualizarJobDeCriativos(job, {
    consultar: (taskId) => getKieTaskStatus(chaveKie, { taskId, family: "jobs" }),
    guardar: bucket
      ? (link) => withTimeout(copyToBucket(bucket, link, origem), 60_000, "Cópia do criativo")
      : undefined,
    // Entra na Biblioteca pelo diário, como os outros geradores: a Biblioteca
    // junta as entradas na próxima leitura, sem duas escritas se atropelarem.
    paraBiblioteca: async (peca, dono, indice) => {
      await kv.put(
        `${MEDIA_JOURNAL_PREFIX}criativo-${dono.jobId}-${indice}`,
        JSON.stringify({
          url: peca.url,
          kind: "image",
          title: (peca.descricao || dono.detalhe || "Criativo").slice(0, 120),
          source: "criativos",
          folder: PASTA_DOS_CRIATIVOS,
          createdAt: new Date(dono.criadoEm).toISOString(),
          storedUrl: peca.guardada ? peca.url : undefined,
          storedKey: peca.chaveNoBucket,
        }),
        { expirationTtl: TTL_DO_JOB },
      );
    },
    agora: () => Date.now(),
  });
  if (mudou) await kv.put(chaveDoJobDeCriativos(job.jobId), JSON.stringify(job), { expirationTtl: TTL_DO_JOB });

  return json({ job: resumoDoJob(job) });
};
