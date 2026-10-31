// Entrada do Worker do HyperFrames Studio.
//
// Deploy separado do projeto Pages e separado do editor de vídeo (ver
// README.md). Quem chama é a Pages Function em functions/api/hyperframes/*,
// autenticada por segredo compartilhado — este Worker NUNCA é público.
//
// O status não volta por aqui: ele é lido direto do PMIA_KV pela Pages
// Function, mesmo namespace. É o que o editor de vídeo já faz, e evita uma
// ida e volta extra a cada 2 segundos de polling.

export { RenderJob } from "./RenderJob.js";

import { PROGRESS, scopedJobKey, scopedKey, VERSAO_DO_SERVIDOR_DE_RENDER, type RenderJobRecord } from "./types.js";

export interface Env {
  PMIA_READ_ONLY?: string;
  RENDER_JOB: DurableObjectNamespace;
  PMIA_KV: KVNamespace;
  HYPERFRAMES_SECRET?: string;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

/** Compara sem vazar, pelo tempo, em qual byte as strings diferem. */
function tempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

function autorizado(request: Request, env: Env): boolean {
  // Sem segredo configurado, NADA passa. O padrão inseguro seria abrir o
  // renderer para a internet — o plano proíbe explicitamente (Fase 45).
  if (!env.HYPERFRAMES_SECRET) return false;
  const enviado = request.headers.get("authorization") || "";
  // Comparação em tempo constante: `===` sai no primeiro byte diferente, e
  // essa diferença de tempo, medida muitas vezes, entrega o segredo byte a
  // byte. O aplicativo já faz assim nas outras portas.
  return tempoConstante(enviado, `Bearer ${env.HYPERFRAMES_SECRET}`);
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if(env.PMIA_READ_ONLY === "true" && request.method === "POST" && ["/render", "/jobs", "/tts"].includes(url.pathname)) return json({ error: "Manutenção para migração" }, 503);

    // /health é a única rota aberta: serve para o deploy saber que o Worker
    // subiu, e não expõe nem revela nada.
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, version: VERSAO_DO_SERVIDOR_DE_RENDER });
    }

    if (!autorizado(request, env)) return json({ error: "Não autorizado" }, 401);

    // NARRAÇÃO. Passa direto para o container, que é onde o cliente do Edge
    // consegue viver: ele fala por WebSocket com um token calculado na hora.
    //
    // Vai sempre pela MESMA instância ("tts"), e não por uma por pedido: cada
    // nome novo acorda um container novo, e acordar container para falar uma
    // frase de dois segundos é o caminho mais caro possível para a tarefa mais
    // barata.
    if (request.method === "POST" && url.pathname === "/tts") {
      const stub = env.RENDER_JOB.get(env.RENDER_JOB.idFromName("tts"));
      return stub.fetch("https://render-job/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      });
    }

    // Inicia uma renderização. Responde 202 e devolve o jobId na hora — nunca
    // segura a conexão esperando o MP4.
    if (request.method === "POST" && url.pathname === "/render") {
      const body = (await request.json()) as {
        html?: string;
        files?: Record<string, string>;
        /** Arquivos binários em base64, usados por mídia/TTS empacotada. */
        binaryFiles?: Record<string, string>;
        projectId?: string;
        templateId?: string;
        title?: string;
        fps?: number;
        width?: number;
        height?: number;
        quality?: "draft" | "standard" | "high";
        jobId?: string;
        tenantId?: string;
      };

      if (!body.html || body.html.trim() === "") {
        return json({ error: "O campo 'html' (a composição) é obrigatório." }, 400);
      }

      // O jobId pode vir de fora: é assim que a idempotência funciona sem este
      // Worker precisar conhecer a regra — quem calcula o hash do projeto é a
      // camada de cima, que sabe o que é "a mesma renderização".
      const jobId = body.jobId || crypto.randomUUID();
      const tenantId = typeof body.tenantId === "string" && body.tenantId.trim() ? body.tenantId.trim() : undefined;
      const agora = Date.now();

      const registro: RenderJobRecord = {
        jobId,
        tenantId,
        projectId: body.projectId,
        templateId: body.templateId,
        title: body.title,
        status: "queued",
        progress: PROGRESS.queued,
        stage: "na fila",
        width: body.width,
        height: body.height,
        fps: body.fps,
        quality: body.quality,
        retryCount: 0,
        createdAt: agora,
        updatedAt: agora,
      };
      await env.PMIA_KV.put(scopedJobKey(tenantId, jobId), JSON.stringify(registro), { expirationTtl: 60 * 60 * 24 * 7 });
      await env.PMIA_KV.put(scopedKey(tenantId, `hf_payload:${jobId}`), JSON.stringify({ ...body, jobId, tenantId }), { expirationTtl: 60 * 60 * 24 * 7 });

      const stub = env.RENDER_JOB.get(env.RENDER_JOB.idFromName(`${tenantId || "owner"}:${jobId}`));
      await stub.fetch("https://render-job/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, jobId, selfOrigin: url.origin }),
      });

      return json({ ok: true, jobId, status: "queued" }, 202);
    }

    // Cancelar é uma operação do dono autenticado do job. O estado é marcado
    // antes de avisar o Durable Object: assim nenhum callback de progresso
    // atrasado volta a mostrar uma renderização já cancelada como ativa.
    const cancelamento = url.pathname.match(/^\/jobs\/([^/]+)\/cancel$/);
    if (request.method === "POST" && cancelamento) {
      const jobId = cancelamento[1];
      const body = (await request.json().catch(() => ({}))) as { tenantId?: string };
      const tenantId = typeof body.tenantId === "string" && body.tenantId.trim() ? body.tenantId.trim() : undefined;
      const key = scopedJobKey(tenantId, jobId);
      const raw = await env.PMIA_KV.get(key);
      if (!raw) return json({ error: "Renderização não encontrada" }, 404);
      const atual = JSON.parse(raw) as RenderJobRecord;
      if (atual.status === "completed" || atual.status === "failed" || atual.status === "cancelled") {
        return json({ ok: true, job: atual });
      }

      const cancelado: RenderJobRecord = {
        ...atual,
        status: "cancelled",
        stage: "cancelado pelo usuário",
        errorMessage: undefined,
        updatedAt: Date.now(),
      };
      await env.PMIA_KV.put(key, JSON.stringify(cancelado), { expirationTtl: 60 * 60 * 24 * 7 });
      const stub = env.RENDER_JOB.get(env.RENDER_JOB.idFromName(`${tenantId || "owner"}:${jobId}`));
      await stub.fetch("https://render-job/cancel", { method: "POST" });
      return json({ ok: true, job: cancelado });
    }

    // Progresso real vindo de dentro do Container. Chega com o mesmo segredo,
    // então já passou pela autorização acima.
    const progresso = url.pathname.match(/^\/jobs\/([^/]+)\/progress$/);
    if (request.method === "POST" && progresso) {
      const jobId = progresso[1];
      const tenantId = url.searchParams.get("tenantId") || undefined;
      const { step, stage, progress } = (await request.json()) as { step?: string; stage?: string; progress?: number };
      const key = scopedJobKey(tenantId, jobId);
      const raw = await env.PMIA_KV.get(key);
      if (raw) {
        const atual = JSON.parse(raw) as RenderJobRecord;
        // Só enriquece o texto da etapa: o STATUS quem manda é o Durable
        // Object. Um aviso de progresso atrasado não pode ressuscitar um job
        // que já falhou ou foi cancelado.
        if (atual.status === "preparing" || atual.status === "rendering") {
          await env.PMIA_KV.put(
            key,
            JSON.stringify({
              ...atual,
              stage: step || atual.stage,
              progress:
                typeof progress === "number" && Number.isFinite(progress)
                  ? Math.max(atual.progress, Math.min(94, Math.round(progress)))
                  : atual.progress,
              updatedAt: Date.now(),
            }),
            { expirationTtl: 60 * 60 * 24 * 7 },
          );
          // MANTÉM O DURABLE OBJECT VIVO. Ele responde ao /start na hora e daí
          // em diante só FAZ chamadas (ao container); não recebe nenhuma. A
          // Cloudflare despeja um Durable Object após 70–140 s sem pedido de
          // entrada — e fetch() de saída não conta, nem com a resposta ainda
          // em streaming (docs: durable-object-lifecycle). Resultado: todo
          // render morria perto dos 100 s, sem erro e sem nova tentativa, e o
          // container ia junto. Cada aviso do container (quadro a quadro, e o
          // batimento a cada 15 s) passa a ser também um pedido de entrada.
          try {
            const stub = env.RENDER_JOB.get(env.RENDER_JOB.idFromName(`${tenantId || "owner"}:${jobId}`));
            await stub.fetch("https://render-job/keepalive", { method: "POST" });
          } catch {
            // Melhor-esforço: o progresso já foi gravado.
          }
        }
      }
      return new Response(null, { status: 204 });
    }

    return json({ error: "not found" }, 404);
  },
  async queue(batch: MessageBatch<Record<string, unknown>>, env: Env): Promise<void> {
    for (const message of batch.messages) {
      try {
        const response = await worker.fetch(new Request("https://queue.internal/render", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + (env.HYPERFRAMES_SECRET || "") },
          body: JSON.stringify(message.body),
        }), env);
        if (!response.ok) throw new Error("O Worker recusou a mensagem da fila (" + response.status + ").");
        message.ack();
      } catch {
        message.retry();
      }
    }
  },
};

export default worker;

