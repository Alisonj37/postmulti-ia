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

import { identificar, kvDoPedido, type AcessoEnv } from "../../../cf-shared/acesso";
import { readList, readRecord, writeList, type KVNamespace } from "../../../cf-shared/kvStore";
import { MEDIA_KEY, addItems, type MediaItem } from "../../../cf-shared/mediaLibrary";
import { fetchWithTimeout } from "../../../cf-shared/timeout";
import {
  FORMATOS,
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
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

/** Guarda o projeto e mantém o índice da listagem. */
async function saveProject(kv: KVNamespace, p: HyperframesProject): Promise<void> {
  await kv.put(projectKey(p.id), JSON.stringify(p));
  const index = await readList<ProjectSummary>(kv, PROJECTS_INDEX);
  const outros = index.filter((s) => s.id !== p.id);
  await writeList(kv, PROJECTS_INDEX, [summarizeProject(p), ...outros].slice(0, 200));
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
  const peloMcp = !!env.MCP_ACCESS_TOKEN && bearer === `Bearer ${env.MCP_ACCESS_TOKEN}`;
  const identidade = await identificar(request, env);
  if (!peloMcp && !identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // Projetos e renders de vídeo são do cliente. Pelo token do MCP ainda não há
  // conta — o MCP por cliente é a fase seguinte, e até lá esse caminho enxerga
  // o KV inteiro, como sempre enxergou.
  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const partes = (Array.isArray(context.params.path) ? context.params.path : [context.params.path || ""]).filter(
    Boolean,
  );
  const [recurso, id, acao] = partes;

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
      if (!projeto.html.trim()) {
        return json({ error: "Este projeto ainda não tem composição — escreva o conteúdo antes de renderizar." }, 400);
      }
      if (!env.HYPERFRAMES_WORKER_URL || !env.HYPERFRAMES_SECRET) {
        return json(
          {
            error: "O renderer não está configurado.",
            comoLigar: "Defina HYPERFRAMES_WORKER_URL e HYPERFRAMES_SECRET nas variáveis do projeto Pages.",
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
      const identidade = await renderIdentity(projeto.id, projeto.compositionVersion, {
        quality,
        fps: projeto.fps,
        width: projeto.width,
        height: projeto.height,
      });

      const jobExistente = await kv.get(idempotencyKey(identidade));
      if (jobExistente) {
        const job = await readRecord<{ status: string }>(kv, jobKey(jobExistente));
        if (job && emAndamento(job.status as never)) {
          return json({ ok: true, jobId: jobExistente, status: job.status, reaproveitado: true }, 202);
        }
      }

      const jobId = crypto.randomUUID();
      const resposta = await fetchWithTimeout(
        `${env.HYPERFRAMES_WORKER_URL.replace(/\/$/, "")}/render`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${env.HYPERFRAMES_SECRET}`,
          },
          body: JSON.stringify({
            jobId,
            projectId: projeto.id,
            templateId: projeto.templateId,
            title: projeto.title,
            html: projeto.html,
            files: projeto.files,
            fps: projeto.fps,
            width: projeto.width,
            height: projeto.height,
            quality,
          }),
        },
        20_000,
      );

      if (!resposta.ok) {
        const detalhe = await resposta.text().catch(() => "");
        return json({ error: `O renderer recusou o pedido (${resposta.status}): ${detalhe.slice(0, 300)}` }, 502);
      }

      // A chave de idempotência expira: um trabalho abandonado não pode
      // bloquear para sempre um pedido igual feito amanhã.
      await kv.put(idempotencyKey(identidade), jobId, { expirationTtl: 60 * 60 });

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
    if (!env.HYPERFRAMES_WORKER_URL || !env.HYPERFRAMES_SECRET) {
      return json({ error: "O renderer não está configurado para cancelar trabalhos." }, 503);
    }
    const job = await readRecord<Record<string, unknown>>(kv, jobKey(id));
    if (!job) return json({ error: "Renderização não encontrada" }, 404);

    const resposta = await fetchWithTimeout(
      `${env.HYPERFRAMES_WORKER_URL.replace(/\/$/, "")}/jobs/${encodeURIComponent(id)}/cancel`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${env.HYPERFRAMES_SECRET}`,
        },
        body: "{}",
      },
      15_000,
    );
    const body = (await resposta.json().catch(() => ({}))) as { error?: string; job?: Record<string, unknown> };
    if (!resposta.ok) return json({ error: body.error || `Não foi possível cancelar o render (${resposta.status}).` }, 502);
    return json({ job: body.job || job });
  }

  // ── Estado da renderização.
  //
  // Lê direto do KV, o mesmo namespace onde o Worker escreve. Passar pelo
  // Worker aqui só somaria uma ida e volta a cada 2 segundos de polling.
  if (request.method === "GET" && recurso === "render" && id) {
    const job = await readRecord<Record<string, unknown>>(kv, jobKey(id));
    if (!job) return json({ error: "Renderização não encontrada" }, 404);

    // ── O vídeo pronto entra na biblioteca AQUI, e não no Worker.
    //
    // A biblioteca é do aplicativo: reimplementá-la no Worker criaria duas
    // verdades sobre o mesmo acervo, e a primeira correção só chegaria numa
    // delas. Como o registro depende de uma leitura, ele acontece no exato
    // momento em que a tela pergunta "ficou pronto?" — que é quando o usuário
    // está olhando.
    //
    // A marca no job faz isso valer uma vez. O addItems ainda descarta URL
    // repetida, então nem duas execuções simultâneas duplicariam o item.
    if (job.status === "completed" && !job.libraryRegistered && typeof job.outputKey === "string") {
      const origem = new URL(request.url).origin;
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
            // O arquivo JÁ está no bucket: declarar isso evita que a
            // biblioteca faça uma segunda cópia do mesmo vídeo.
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
        await kv.put(jobKey(id), JSON.stringify(job), { expirationTtl: 60 * 60 * 24 * 7 });
      } catch {
        // Entrar na biblioteca é melhoria; o vídeo existe no R2 de qualquer
        // jeito e a tela já sabe mostrá-lo. Falhar aqui não pode transformar
        // um render bem-sucedido em erro.
      }
    }

    return json({ job });
  }

  return json({ error: "not found" }, 404);
};
