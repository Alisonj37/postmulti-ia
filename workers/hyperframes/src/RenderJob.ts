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
  /** Título/tema do projeto; acompanha o MP4, a capa e o download. */
  title?: string;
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

function cleanTitle(value: string | undefined): string {
  const title = (value || "").replace(/\s+/g, " ").trim().slice(0, 120);
  return title || "Vídeo do HyperFrames";
}

function downloadNameFor(title: string): string {
  const stem = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 70);
  return `${stem || "video-hyperframes"}.mp4`;
}

function escapeSvg(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Capa leve e durável: não depende de outro gerador nem de uma URL externa. */
function coverSvg(title: string, width = 1080, height = 1920): string {
  const words = title.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = `${current}${current ? " " : ""}${word}`;
    if (next.length > 28 && current) { lines.push(current); current = word; } else current = next;
    if (lines.length === 2) break;
  }
  if (current && lines.length < 2) lines.push(current);
  const shown = lines.length ? lines : ["Vídeo do HyperFrames"];
  const font = Math.max(42, Math.round(Math.min(width, height) * 0.07));
  const lineGap = Math.round(font * 1.2);
  const firstY = Math.round(height / 2 - ((shown.length - 1) * lineGap) / 2);
  const text = shown.map((line, index) => `<text x="8%" y="${firstY + index * lineGap}" fill="#ffffff" font-family="Arial, sans-serif" font-size="${font}" font-weight="700">${escapeSvg(line)}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#0f172a"/><stop offset=".52" stop-color="#1d4ed8"/><stop offset="1" stop-color="#7c3aed"/></linearGradient><filter id="b"><feGaussianBlur stdDeviation="60"/></filter></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${Math.round(width * .82)}" cy="${Math.round(height * .2)}" r="${Math.round(width * .28)}" fill="#22d3ee" opacity=".32" filter="url(#b)"/><circle cx="${Math.round(width * .18)}" cy="${Math.round(height * .82)}" r="${Math.round(width * .25)}" fill="#f472b6" opacity=".25" filter="url(#b)"/><rect x="8%" y="16%" width="58" height="8" rx="4" fill="#67e8f9"/><text x="8%" y="13%" fill="#bae6fd" font-family="Arial, sans-serif" font-size="${Math.max(22, Math.round(font * .32))}" font-weight="700" letter-spacing="3">POSTMULTI IA</text>${text}</svg>`;
}

export class RenderJob extends Container<Env> {
  // Uma fila por DO serializa progresso, conclusão e cancelamento. KV é só
  // espelho: callbacks atrasados não podem restaurar um estado antigo.
  private writes: Promise<void> = Promise.resolve();
  private cancelled = false;

  private async readStatus(jobId: string): Promise<RenderJobRecord | undefined> {
    const saved = await this.ctx.storage.get<RenderJobRecord>("job");
    if (saved) return saved;
    const raw = await this.env.PMIA_KV.get(jobKey(jobId));
    return raw ? JSON.parse(raw) : undefined;
  }

  private setStatus(jobId: string, patch: Partial<RenderJobRecord>): Promise<void> {
    const next = this.writes.then(async () => {
      const current = await this.readStatus(jobId);
      if (current && ["completed", "failed", "cancelled"].includes(current.status)) return;
      if (current?.status === "cancelling" && patch.status !== "cancelled" && patch.status !== "cancelling") return;
      const record = {
        jobId, status: "queued", progress: 0, retryCount: 0, createdAt: Date.now(),
        ...current, ...patch, updatedAt: Date.now(),
      } as RenderJobRecord;
      await this.ctx.storage.put("job", record);
      await this.env.PMIA_KV.put(jobKey(jobId), JSON.stringify(record), { expirationTtl: JOB_TTL_SECONDS });
    });
    this.writes = next.catch(() => {});
    return next;
  }

  private assertActive(): void {
    if (this.cancelled) throw new Error("Renderização cancelada pelo usuário.");
  }
  defaultPort = 8080;
  // MAIOR que CONTAINER_TIMEOUT_MS acima — a lição já registrada no editor de
  // vídeo: com sleepAfter menor que o teto do job, o Container dormia no meio
  // de um render longo e a requisição morria sem virar erro. Na tela isso vira
  // barra girando para sempre.
  sleepAfter = "20m";

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/status") {
      await this.writes;
      const job = await this.readStatus(url.searchParams.get("jobId") || "");
      return Response.json(job ? { job } : { error: "Renderização não encontrada" }, { status: job ? 200 : 404 });
    }

    if (url.pathname === "/progress" && request.method === "POST") {
      const { jobId, step, progress } = await request.json() as { jobId: string; step?: string; progress?: number };
      const current = await this.readStatus(jobId);
      if (current && ["preparing", "rendering"].includes(current.status)) {
        await this.setStatus(jobId, {
          stage: step || current.stage,
          progress: Number.isFinite(progress) ? Math.max(current.progress, Math.min(94, Math.round(progress!))) : current.progress,
        });
      }
      return new Response(null, { status: 204 });
    }

    if (url.pathname === "/cancel" && request.method === "POST") {
      const { jobId } = await request.json() as { jobId: string };
      const current = await this.readStatus(jobId);
      if (!current) return Response.json({ error: "Renderização não encontrada" }, { status: 404 });
      if (["completed", "failed", "cancelled"].includes(current.status)) return Response.json({ job: current });
      this.cancelled = true;
      await this.setStatus(jobId, { status: "cancelling", stage: "interrompendo a geração" });
      try {
        const response = await this.fetchComPrazo(new Request("http://container/cancel", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId }),
        }), 20_000);
        if (!response.ok) throw new Error(`Cancelamento não confirmado pelo renderer (${response.status}).`);
        await this.setStatus(jobId, { status: "cancelled", stage: "cancelado pelo usuário", errorMessage: undefined });
        return Response.json({ job: await this.readStatus(jobId) });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Falha ao confirmar cancelamento.";
        await this.setStatus(jobId, { status: "cancelling", errorMessage: message });
        return Response.json({ error: message + " Tente parar novamente." }, { status: 502 });
      }
    }

    if (url.pathname === "/start" && request.method === "POST") {
      const payload = (await request.json()) as StartPayload;
      const prior = await this.readStatus(payload.jobId);
      if (prior && ["cancelling", "cancelled", "completed", "failed"].includes(prior.status)) return new Response(null, { status: 202 });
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
      this.assertActive();
      etapa = "preparing";
      await this.setStatus(jobId, {
        status: etapa,
        progress: PROGRESS.preparing,
        stage: "montando a composição",
        projectId: payload.projectId,
        templateId: payload.templateId,
        title: cleanTitle(payload.title),
        width: payload.width,
        height: payload.height,
        fps: payload.fps,
      });

      etapa = "rendering";
      await this.setStatus(jobId, { status: etapa, progress: PROGRESS.rendering, stage: "renderizando" });
      this.assertActive();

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
      this.assertActive();

      etapa = "uploading";
      await this.setStatus(jobId, { status: etapa, progress: PROGRESS.uploading, stage: "salvando o vídeo" });

      // Hierarquia do plano (Fase 7), sem o nível de usuário: este aplicativo
      // tem um dono, não inquilinos. Ver docs/hyperframes-auditoria.md.
      const title = cleanTitle(payload.title);
      const downloadName = downloadNameFor(title);
      const baseKey = `hyperframes/projects/${payload.projectId || "avulso"}/renders/${jobId}`;
      const chave = `${baseKey}/output.mp4`;
      const coverKey = `${baseKey}/cover.svg`;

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
      await this.env.PMIA_MEDIA.put(coverKey, coverSvg(title, payload.width, payload.height), {
        httpMetadata: { contentType: "image/svg+xml; charset=utf-8" },
      });

      this.assertActive();
      await this.setStatus(jobId, {
        status: "completed",
        progress: PROGRESS.completed,
        stage: "concluído",
        title,
        outputKey: chave,
        outputUrl: `/media/${chave}`,
        downloadName,
        downloadUrl: `/media/${chave}?download=1&filename=${encodeURIComponent(downloadName)}`,
        coverKey,
        coverUrl: `/media/${coverKey}`,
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
      await this.setStatus(jobId, {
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
