// API do HyperFrames Studio. Rota: /api/hyperframes/*
//
// Esta é a única porta entre o aplicativo e o renderer. O que ela faz:
// autentica, valida, guarda o projeto e MANDA o trabalho para o Worker —
// nunca renderiza. Renderizar num Pages Function é impossível de qualquer
// forma (nem Container nem Durable Object existem aqui), e é o que o plano
// proíbe explicitamente.
//
// Endpoints:
//   GET    /api/hyperframes/projects            lista
//   POST   /api/hyperframes/projects            cria
//   GET    /api/hyperframes/projects/:id        lê
//   PATCH  /api/hyperframes/projects/:id        edita
//   POST   /api/hyperframes/projects/:id/render pede render  -> 202
//   GET    /api/hyperframes/render/:jobId       estado
//   GET    /api/hyperframes/formats             formatos disponíveis

import { contaDaIdentidade, identificar, kvDoPedido, type AcessoEnv } from "../../../cf-shared/acesso";
import { kvDaConta } from "../../../cf-shared/kvDaConta";
import { readList, readRecord, writeList, type KVNamespace } from "../../../cf-shared/kvStore";
import { MEDIA_KEY, addItems, type MediaItem } from "../../../cf-shared/mediaLibrary";
import { fetchWithTimeout } from "../../../cf-shared/timeout";
import {
  FORMATOS,
  JOBS_INDEX,
  PROJECTS_INDEX,
  applyEdit,
  emAndamento,
  hyperframesEnabled,
  idempotencyKey,
  jobKey,
  newProject,
  projectKey,
  summarizeProject,
  type AspectRatio,
  type HyperframesProject,
  type ProjectSummary,
  type RenderQuality,
} from "../../../cf-shared/hyperframes";
import { renderIdentity } from "../../../cf-shared/hyperframes";
import { timingSafeEqual } from "../../../cf-shared/session";
import { studioNarrationPreflight } from "../../../cf-shared/studioNarrationPreflight";

interface Env extends AcessoEnv {
  APP_PASSWORD?: string;
  /** Token do MCP: permite que o endpoint MCP use esta API sem cookie de navegador. */
  MCP_ACCESS_TOKEN?: string;
  /** Desligado por padrão. Só "true" liga o módulo inteiro. */
  HYPERFRAMES_ENABLED?: string;
  /** URL do Worker do renderer (workers/hyperframes). */
  HYPERFRAMES_WORKER_URL?: string;
  /** Segredo compartilhado com o Worker — ele recusa qualquer chamada sem ele. */
  HYPERFRAMES_SECRET?: string;
  /** Fila de admissão do renderer. Obrigatória em produção; fallback direto apenas para preview local. */
  HYPERFRAMES_QUEUE?: { send(message: unknown): Promise<void> };
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

/** Guarda o projeto e mantém o índice da listagem. */
async function saveProject(kv: KVNamespace, p: HyperframesProject): Promise<void> {
  await kv.put(projectKey(p.id), JSON.stringify(p));
  const index = await readList<ProjectSummary>(kv, PROJECTS_INDEX);
  const outros = index.filter((s) => s.id !== p.id);
  await writeList(kv, PROJECTS_INDEX, [summarizeProject(p), ...outros].slice(0, 200));
}

/**
 * Põe na Biblioteca o vídeo de um render que terminou.
 *
 * ── POR QUE AQUI, E NÃO NO WORKER
 *
 * A Biblioteca é do aplicativo: reimplementá-la no Worker criaria duas
 * verdades sobre o mesmo acervo, e a primeira correção só chegaria numa delas.
 *
 * ── POR QUE ISTO VIROU UMA FUNÇÃO
 *
 * Antes o registro morava SÓ na rota de um job, aquela que a tela chama
 * enquanto pergunta "ficou pronto?". Parecia bastar, porque é quando o usuário
 * está olhando — mas nem sempre ele está.
 *
 * Foi o que aconteceu de verdade: a consulta de andamento falhou cinco vezes
 * seguidas, a tela desistiu de perguntar (de propósito, para não martelar o
 * servidor), e o render terminou no servidor sem ninguém ler o resultado. O
 * arquivo ficou no R2, pago e invisível — a Biblioteca não sabia dele, e a
 * mensagem "o render continua no servidor" virou uma promessa que ninguém
 * cumpria.
 *
 * Agora a LISTAGEM faz o mesmo trabalho. Como a tela lista os renders ao
 * abrir, reabrir o aplicativo basta para recuperar qualquer vídeo pronto —
 * sem depender de alguém estar olhando na hora certa.
 *
 * A marca `libraryRegistered` faz isso valer uma vez, e o addItems ainda
 * descarta URL repetida: nem duas execuções simultâneas duplicariam o item.
 */
async function registrarNaBiblioteca(
  kv: NonNullable<ReturnType<typeof kvDoPedido>>,
  job: Record<string, unknown>,
  jobId: string,
  origem: string,
): Promise<Record<string, unknown>> {
  if (job.status !== "completed" || job.libraryRegistered || typeof job.outputKey !== "string") return job;

  const url = `${origem}/media/${job.outputKey}`;
  try {
    const acervo = await readList<MediaItem>(kv, MEDIA_KEY);
    const proximo = addItems(acervo, [
      {
        url,
        kind: "video",
        title: typeof job.title === "string" ? job.title : "Vídeo do HyperFrames",
        source: "hyperframes",
        // Pasta própria para não misturar com o resto do acervo — o
        // agrupamento por projeto é o que o dono já usa para as séries.
        folder: "HyperFrames",
        width: typeof job.width === "number" ? job.width : undefined,
        height: typeof job.height === "number" ? job.height : undefined,
        // O arquivo JÁ está no bucket: declarar isso evita que a biblioteca
        // faça uma segunda cópia do mesmo vídeo.
        storedKey: job.outputKey,
        storedUrl: url,
        thumbnailUrl: typeof job.coverUrl === "string" ? job.coverUrl : undefined,
      },
    ]);
    if (proximo !== acervo) await writeList(kv, MEDIA_KEY, proximo);
    job.libraryRegistered = true;
    job.outputUrl = url;
    if (typeof job.coverKey === "string") job.coverUrl = `${origem}/media/${job.coverKey}`;
    if (typeof job.downloadName === "string") {
      job.downloadUrl = `${url}?download=1&filename=${encodeURIComponent(job.downloadName)}`;
    }
    await kv.put(jobKey(jobId), JSON.stringify(job), { expirationTtl: 60 * 60 * 24 * 7 });
  } catch {
    // Entrar na biblioteca é melhoria; o vídeo existe no R2 de qualquer jeito
    // e a tela já sabe mostrá-lo. Falhar aqui não pode transformar um render
    // bem-sucedido em erro.
  }
  return job;
}

export const onRequest = async (context: {
  request: Request;
  env: Env;
  params: { path?: string | string[] };
}): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  // ── A flag é a PRIMEIRA porta, antes de autenticar.
  //
  // Desligar o módulo tem que desligar tudo, inclusive o caminho de erro. Se a
  // verificação viesse depois, um defeito na autenticação ainda seria um
  // defeito do HyperFrames afetando quem nem ligou o módulo.
  if (!hyperframesEnabled(env.HYPERFRAMES_ENABLED)) {
    return json(
      {
        error: "O HyperFrames Studio está desligado.",
        comoLigar: "Defina HYPERFRAMES_ENABLED=true nas variáveis do projeto Pages.",
      },
      503,
    );
  }

  const bearer = request.headers.get("authorization");
  const peloMcp = !!env.MCP_ACCESS_TOKEN && timingSafeEqual(bearer || "", `Bearer ${env.MCP_ACCESS_TOKEN}`);
  const identidade = await identificar(request, env);
  if (!peloMcp && !identidade) return json({ error: "Não autorizado — faça login" }, 401);

  const internalSecret = request.headers.get("x-pmia-internal-secret") || "";
  const requestedScope = request.headers.get("x-pmia-account-scope") || "";
  // Comparação em tempo constante, como em toda outra porta do aplicativo
  // (login, cron do Instagram, fila de comentários). `===` sai no primeiro
  // byte diferente, e essa diferença de tempo, medida muitas vezes, entrega
  // o segredo byte a byte. Estas três rotas eram as únicas fora do padrão.
  const internalScope = peloMcp && !!env.HYPERFRAMES_SECRET && timingSafeEqual(internalSecret, env.HYPERFRAMES_SECRET)
    ? requestedScope.trim()
    : "";
  const tenantId = internalScope || contaDaIdentidade(identidade) || undefined;
  const kv = tenantId ? kvDaConta(env.PMIA_KV, tenantId, { herdarGlobais: identidade?.dono }) : kvDoPedido(env, identidade);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const partes = (Array.isArray(context.params.path) ? context.params.path : [context.params.path || ""]).filter(
    Boolean,
  );
  const [recurso, id, acao] = partes;

  // ── Saúde do renderer publicado. A URL pode ficar ausente em produção
  // quando a fila faz o encaminhamento; nesse caso, não inventamos um estado.
  if (request.method === "GET" && recurso === "health") {
    const workerUrl = env.HYPERFRAMES_WORKER_URL?.trim().replace(/\/+$/, "");
    if (!workerUrl) return json({ configured: false, available: false, version: null });

    try {
      const response = await fetchWithTimeout(`${workerUrl}/health`, { method: "GET" }, 5_000);
      const health = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      return json({
        configured: true,
        available: response.ok && health.ok === true,
        version: typeof health.version === "string" ? health.version : null,
      });
    } catch {
      return json({ configured: true, available: false, version: null });
    }
  }

  // ── Formatos: a tela precisa deles para montar o seletor.
  if (request.method === "GET" && recurso === "formats") {
    return json({
      formats: Object.entries(FORMATOS).map(([aspectRatio, f]) => ({ aspectRatio, ...f })),
    });
  }

  // ── Projetos
  if (recurso === "projects") {
    if (request.method === "GET" && !id) {
      return json({ projects: await readList<ProjectSummary>(kv, PROJECTS_INDEX) });
    }

    if (request.method === "POST" && !id) {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const projeto = newProject(crypto.randomUUID(), {
        title: typeof body.title === "string" ? body.title : undefined,
        templateId: typeof body.templateId === "string" ? body.templateId : undefined,
        aspectRatio: body.aspectRatio as AspectRatio | undefined,
        fps: typeof body.fps === "number" ? body.fps : undefined,
        html: typeof body.html === "string" ? body.html : undefined,
        files: body.files as Record<string, string> | undefined,
      });
      await saveProject(kv, projeto);
      return json({ project: projeto }, 201);
    }

    if (!id) return json({ error: "Método não suportado" }, 405);

    const projeto = await readRecord<HyperframesProject>(kv, projectKey(id));
    if (!projeto) return json({ error: "Projeto não encontrado" }, 404);

    if (request.method === "GET" && !acao) return json({ project: projeto });

    if (request.method === "PATCH" && !acao) {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const atualizado = applyEdit(projeto, {
        title: typeof body.title === "string" ? body.title : undefined,
        templateId: typeof body.templateId === "string" ? body.templateId : undefined,
        aspectRatio: body.aspectRatio as AspectRatio | undefined,
        fps: typeof body.fps === "number" ? body.fps : undefined,
        html: typeof body.html === "string" ? body.html : undefined,
        files: body.files as Record<string, string> | undefined,
      });
      await saveProject(kv, atualizado);
      return json({ project: atualizado });
    }

    // ── Pedir renderização.
    if (request.method === "POST" && acao === "render") {
      const narrationProblem = studioNarrationPreflight(projeto.files, projeto.html);
      if (narrationProblem) return json({ error: narrationProblem }, 409);
      if (!projeto.html.trim()) {
        return json({ error: "Este projeto ainda não tem composição — escreva o conteúdo antes de renderizar." }, 400);
      }
      if ((!env.HYPERFRAMES_QUEUE && !env.HYPERFRAMES_WORKER_URL) || !env.HYPERFRAMES_SECRET) {
        return json(
          {
            error: "O renderer não está configurado.",
            comoLigar: "Ligue HYPERFRAMES_QUEUE e HYPERFRAMES_SECRET (ou HYPERFRAMES_WORKER_URL somente em preview).",
          },
          503,
        );
      }

      const body = (await request.json().catch(() => ({}))) as { quality?: RenderQuality };
      const quality: RenderQuality =
        body.quality === "draft" || body.quality === "high" ? body.quality : "standard";

      // ── Idempotência.
      //
      // Clicar duas vezes em "Renderizar" é o comportamento NORMAL de quem não
      // vê resposta imediata — e cada clique custa um container. Se já existe
      // um trabalho igual em andamento, devolvemos ele em vez de abrir outro.
      const renderHash = await renderIdentity(projeto.id, projeto.compositionVersion, {
        quality,
        fps: projeto.fps,
        width: projeto.width,
        height: projeto.height,
      });

      const jobExistente = await kv.get(idempotencyKey(renderHash));
      if (jobExistente) {
        const job = await readRecord<{ status: string }>(kv, jobKey(jobExistente));
        if (job && emAndamento(job.status as never)) {
          return json({ ok: true, jobId: jobExistente, status: job.status, reaproveitado: true }, 202);
        }
      }

      const jobId = crypto.randomUUID();
      const renderPayload = {
            jobId,
            tenantId,
            publicOrigin: new URL(request.url).origin,
            projectId: projeto.id,
            templateId: projeto.templateId,
            title: projeto.title,
            html: projeto.html,
            files: projeto.files,
            fps: projeto.fps,
            width: projeto.width,
            height: projeto.height,
            quality,
      };
      const agora = Date.now();
      await kv.put(jobKey(jobId), JSON.stringify({
        jobId, tenantId, projectId: projeto.id, templateId: projeto.templateId, title: projeto.title,
        status: "queued", progress: 0, stage: "na fila", width: projeto.width, height: projeto.height,
        fps: projeto.fps, quality, retryCount: 0, createdAt: agora, updatedAt: agora,
      }), { expirationTtl: 60 * 60 * 24 * 7 });
      const jobs = await readList<string>(kv, JOBS_INDEX);
      await writeList(kv, JOBS_INDEX, [jobId, ...jobs.filter((id) => id !== jobId)].slice(0, 100));

      try {
        if (env.HYPERFRAMES_QUEUE) {
          await env.HYPERFRAMES_QUEUE.send(renderPayload);
        } else {
          const resposta = await fetchWithTimeout(
            `${env.HYPERFRAMES_WORKER_URL!.replace(/\/$/, "")}/render`,
            { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${env.HYPERFRAMES_SECRET}` }, body: JSON.stringify(renderPayload) },
            20_000,
          );
          if (!resposta.ok) throw new Error(`renderer ${resposta.status}: ${(await resposta.text().catch(() => "")).slice(0, 300)}`);
        }
      } catch (error) {
        await kv.put(jobKey(jobId), JSON.stringify({
          jobId, tenantId, projectId: projeto.id, title: projeto.title, status: "failed", progress: 0,
          stage: "falhou ao entrar na fila", failedStage: "queued", retryCount: 0,
          errorMessage: error instanceof Error ? error.message : "Falha ao enfileirar", createdAt: agora, updatedAt: Date.now(),
        }), { expirationTtl: 60 * 60 * 24 * 7 });
        return json({ error: "Não foi possível colocar a renderização na fila. Tente novamente." }, 503);
      }

      // A chave de idempotência expira: um trabalho abandonado não pode
      // bloquear para sempre um pedido igual feito amanhã.
      await kv.put(idempotencyKey(renderHash), jobId, { expirationTtl: 60 * 60 });

      return json({ ok: true, jobId, status: "queued" }, 202);
    }

    return json({ error: "Método não suportado" }, 405);
  }

  // ── Cancelamento.
  //
  // A Pages Function autentica o usuário; o Worker é quem acorda o Durable
  // Object e interrompe a chamada ao Container. Marcar no KV antes evita que
  // um progresso atrasado ressuscite o job na tela.
  if (request.method === "POST" && recurso === "render" && id && acao === "cancel") {
    const job = await readRecord<Record<string, unknown>>(kv, jobKey(id));
    if (!job) return json({ error: "Renderização não encontrada" }, 404);
    const cancelado = {
      ...job,
      status: "cancelled",
      stage: "cancelado pelo usuário",
      updatedAt: Date.now(),
    };
    await kv.put(jobKey(id), JSON.stringify(cancelado), { expirationTtl: 60 * 60 * 24 * 7 });

    // Se ainda estava apenas na Queue, a marca acima basta: o Durable Object
    // lê o KV antes de iniciar. A URL direta é usada para interromper também
    // um Container que já esteja ativo.
    if (!env.HYPERFRAMES_WORKER_URL || !env.HYPERFRAMES_SECRET) {
      return json({ job: cancelado });
    }

    const resposta = await fetchWithTimeout(
      `${env.HYPERFRAMES_WORKER_URL.replace(/\/$/, "")}/jobs/${encodeURIComponent(id)}/cancel`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${env.HYPERFRAMES_SECRET}`,
        },
        body: JSON.stringify({ tenantId }),
      },
      15_000,
    );
    const body = (await resposta.json().catch(() => ({}))) as { error?: string; job?: Record<string, unknown> };
    if (!resposta.ok) return json({ error: body.error || `O job foi marcado como cancelado, mas o Container não confirmou (${resposta.status}).` }, 502);
    return json({ job: body.job || cancelado });
  }

  if (request.method === "GET" && recurso === "render" && !id) {
    const origem = new URL(request.url).origin;
    const ids = await readList<string>(kv, JOBS_INDEX);
    const lidos = await Promise.all(
      ids.map(async (jobId) => {
        const job = await readRecord<Record<string, unknown>>(kv, jobKey(jobId));
        // É AQUI que um vídeo esquecido volta. A tela lista os renders ao
        // abrir, então reabrir o aplicativo recupera o que terminou enquanto
        // ninguém perguntava — ver registrarNaBiblioteca.
        return job ? await registrarNaBiblioteca(kv, job, jobId, origem) : null;
      }),
    );
    return json({ jobs: lidos.filter((job): job is Record<string, unknown> => Boolean(job)) });
  }

  // ── Estado da renderização.
  //
  // Lê direto do KV, o mesmo namespace onde o Worker escreve. Passar pelo
  // Worker aqui só somaria uma ida e volta a cada 2 segundos de polling.
  if (request.method === "GET" && recurso === "render" && id) {
    const job = await readRecord<Record<string, unknown>>(kv, jobKey(id));
    if (!job) return json({ error: "Renderização não encontrada" }, 404);

    await registrarNaBiblioteca(kv, job, id, new URL(request.url).origin);

    return json({ job });
  }

  return json({ error: "not found" }, 404);
};
