// Durable Object dono de UMA renderização e do Container que a executa.
//
// Mesmo desenho do workers/video-editor/src/VideoJob.ts, que já roda em
// produção: uma instância de DO por job (ver idFromName(jobId) no index.ts),
// então o ciclo de vida do Container fica naturalmente preso a um job só — que
// é também a recomendação de concorrência do plano (Fase 19): um render pesado
// por container, escalando em instâncias e não em paralelismo dentro da mesma.

import { Container } from "@cloudflare/containers";
import {
  PROGRESS,
  declaredLength,
  jobKey,
  renderProbeFromHeaders,
  type RenderJobRecord,
  type RenderStatus,
} from "./types.js";

export interface Env {
  PMIA_KV: KVNamespace;
  PMIA_MEDIA: R2Bucket;
  HYPERFRAMES_SECRET?: string;
}

interface StartPayload {
  jobId: string;
  projectId?: string;
  /** A composição: HTML que o HyperFrames abre no Chrome. */
  html: string;
  files?: Record<string, string>;
  /** Arquivos binários em base64; o Container valida nomes e tamanho. */
  binaryFiles?: Record<string, string>;
  fps?: number;
  width?: number;
  height?: number;
  templateId?: string;
  /** draft = mais rápido e barato, para revisar; high = entrega final. */
  quality?: "draft" | "standard" | "high";
  /** Origem pública deste Worker, para o Container avisar progresso de volta. */
  selfOrigin?: string;
}

const JOB_TTL_SECONDS = 60 * 60 * 24 * 7;

/**
 * Teto do render visto pelo Worker.
 *
 * O container tem o próprio prazo (RENDER_TIMEOUT_MS, 10 min). Este aqui é
 * maior de propósito: se o container conseguir se matar sozinho, queremos a
 * mensagem DELE, que diz o que travou. Este é a rede de baixo, para o caso de
 * o próprio container não responder mais.
 */
const CONTAINER_TIMEOUT_MS = 12 * 60 * 1000;

/** Falar uma frase leva segundos; um minuto é folga com sobra. */
const TTS_TIMEOUT_MS = 60_000;

async function setStatus(env: Env, jobId: string, patch: Partial<RenderJobRecord>): Promise<void> {
  const key = jobKey(jobId);
  const raw = await env.PMIA_KV.get(key);
  const atual: Partial<RenderJobRecord> = raw ? JSON.parse(raw) : {};
  const proximo: RenderJobRecord = {
    jobId,
    status: "queued",
    progress: 0,
    retryCount: 0,
    createdAt: Date.now(),
    ...atual,
    ...patch,
    updatedAt: Date.now(),
  } as RenderJobRecord;
  await env.PMIA_KV.put(key, JSON.stringify(proximo), { expirationTtl: JOB_TTL_SECONDS });
}

export class RenderJob extends Container<Env> {
  defaultPort = 8080;
  // MAIOR que CONTAINER_TIMEOUT_MS acima — a lição já registrada no editor de
  // vídeo: com sleepAfter menor que o teto do job, o Container dormia no meio
  // de um render longo e a requisição morria sem virar erro. Na tela isso vira
  // barra girando para sempre.
  sleepAfter = "20m";

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/start" && request.method === "POST") {
      const payload = (await request.json()) as StartPayload;
      // Responde já e renderiza depois: quem chamou não pode ficar segurando
      // a conexão por minutos — é a regra do 202 do plano.
      this.ctx.waitUntil(this.render(payload));
      return new Response(null, { status: 202 });
    }

    // NARRAÇÃO: síncrona de propósito. Falar uma frase leva segundos, não
    // minutos, e quem pediu precisa do áudio junto das legendas para montar a
    // composição. Um job em segundo plano aqui só somaria estado para guardar.
    if (url.pathname === "/tts" && request.method === "POST") {
      const corpo = await request.text();
      const resposta = await this.fetchComPrazo(
        new Request("http://container/tts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: corpo,
        }),
        TTS_TIMEOUT_MS,
      );
      return new Response(resposta.body, { status: resposta.status, headers: resposta.headers });
    }

    return new Response("not found", { status: 404 });
  }

  private async render(payload: StartPayload): Promise<void> {
    const { jobId } = payload;
    let etapa: RenderStatus = "queued";

    try {
      etapa = "preparing";
      await setStatus(this.env, jobId, {
        status: etapa,
        progress: PROGRESS.preparing,
        stage: "montando a composição",
        projectId: payload.projectId,
        templateId: payload.templateId,
        width: payload.width,
        height: payload.height,
        fps: payload.fps,
      });

      etapa = "rendering";
      await setStatus(this.env, jobId, { status: etapa, progress: PROGRESS.rendering, stage: "renderizando" });

      const resposta = await this.fetchComPrazo(
        new Request("http://container/render", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            jobId,
            html: payload.html,
            files: payload.files,
            binaryFiles: payload.binaryFiles,
            fps: payload.fps,
            width: payload.width,
            height: payload.height,
            quality: payload.quality,
            progressCallbackUrl: payload.selfOrigin ? `${payload.selfOrigin}/jobs/${jobId}/progress` : undefined,
            progressCallbackSecret: this.env.HYPERFRAMES_SECRET,
          }),
        }),
      );

      if (!resposta.ok) {
        const corpo = await resposta.text().catch(() => "");
        throw new Error(`O renderer respondeu ${resposta.status}: ${corpo.slice(0, 600)}`);
      }

      etapa = "uploading";
      await setStatus(this.env, jobId, { status: etapa, progress: PROGRESS.uploading, stage: "salvando o vídeo" });

      // Hierarquia do plano (Fase 7), sem o nível de usuário: este aplicativo
      // tem um dono, não inquilinos. Ver docs/hyperframes-auditoria.md.
      const chave = `hyperframes/projects/${payload.projectId || "avulso"}/renders/${jobId}/output.mp4`;

      if (!resposta.body) throw new Error("O renderer respondeu sem corpo — o vídeo não chegou.");

      // O R2 recusa stream sem tamanho conhecido, e o proxy do binding de
      // Container perde essa marca ao repassar a resposta. Ver declaredLength
      // em types.ts: é o mesmo tropeço que o editor de vídeo já tinha
      // resolvido, e que voltou inteiro aqui por eu ter copiado o formato do
      // VideoJob sem trazer esta lição junto.
      const tamanho = declaredLength(resposta.headers.get("content-length"));
      const corpo = tamanho ? resposta.body.pipeThrough(new FixedLengthStream(tamanho)) : resposta.body;
      const outputProbe = renderProbeFromHeaders(resposta.headers);

      await this.env.PMIA_MEDIA.put(chave, corpo, {
        httpMetadata: { contentType: "video/mp4" },
      });

      await setStatus(this.env, jobId, {
        status: "completed",
        progress: PROGRESS.completed,
        stage: "concluído",
        outputKey: chave,
        outputUrl: `/media/${chave}`,
        quality: payload.quality,
        renderProfile: resposta.headers.get("x-render-profile") === "draft" ? "draft" : "final",
        crf: Number(resposta.headers.get("x-render-crf")) || undefined,
        preset: resposta.headers.get("x-render-preset") || undefined,
        outputProbe,
        width: outputProbe?.width ?? payload.width,
        height: outputProbe?.height ?? payload.height,
        fps: outputProbe?.fps ?? payload.fps,
      });
    } catch (e) {
      // failedStage guarda ONDE quebrou. Sem isso, "failed" sozinho manda a
      // pessoa procurar em todo lugar.
      await setStatus(this.env, jobId, {
        status: "failed",
        failedStage: etapa,
        stage: "falhou",
        errorMessage: e instanceof Error ? e.message : "Erro desconhecido",
      });
    }
  }

  /** super.fetch com prazo: um Container mudo não pode prender o job para sempre. */
  private async fetchComPrazo(request: Request, prazoMs = CONTAINER_TIMEOUT_MS): Promise<Response> {
    const controle = new AbortController();
    const alarme = setTimeout(() => controle.abort(), prazoMs);
    try {
      return await super.fetch(new Request(request, { signal: controle.signal }));
    } finally {
      clearTimeout(alarme);
    }
  }
}
