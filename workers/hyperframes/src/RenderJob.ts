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
  scopedJobKey,
  scopedKey,
  renderProbeFromHeaders,
  VERSAO_DO_SERVIDOR_DE_RENDER,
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
  tenantId?: string;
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
  /** Origem pública do aplicativo, usada nas URLs persistidas da biblioteca. */
  publicOrigin?: string;
}

const JOB_TTL_SECONDS = 60 * 60 * 24 * 7;

/** Buscar a capa é um arquivo pequeno já pronto no container. */
const COVER_TIMEOUT_MS = 20_000;

/**
 * Teto do render visto pelo Worker.
 *
 * O container tem o próprio prazo (RENDER_TIMEOUT_MS, 14 min). Este aqui é
 * maior de propósito: se o container conseguir se matar sozinho, queremos a
 * mensagem DELE, que diz o que travou. Este é a rede de baixo, para o caso de
 * o próprio container não responder mais.
 */
// O container faz duas fases consecutivas: até 14 min de captura do
// HyperFrames e até 3 min de mux de áudio. Com 16 min aqui, um render que
// chegou normalmente a "adicionando narração" era abortado antes de o
// FFmpeg poder terminar. A margem adicional cobre probe e preparação.
const CONTAINER_TIMEOUT_MS = 19 * 60 * 1000;

/** Falar uma frase leva segundos; um minuto é folga com sobra. */
const TTS_TIMEOUT_MS = 60_000;

/**
 * Teto do envio ao R2, depois que o container já respondeu.
 *
 * Daqui em diante é só rede interna da Cloudflare — sempre rápido. Sem este
 * prazo, um `put()` que trava no meio do stream (container reiniciou, conexão
 * caiu) fica pendurado para sempre: sem erro, sem conclusão, parado em
 * "salvando o vídeo" com a barra quase cheia. Foi exatamente o que aconteceu.
 */
const UPLOAD_TIMEOUT_MS = 3 * 60 * 1000;

/**
 * Rede de segurança de ÚLTIMA instância — durável, ao contrário de tudo acima.
 *
 * fetchComPrazo e comPrazo usam `setTimeout`, que só dispara se ESTE isolate
 * continuar vivo. Um Durable Object pode ser despejado da memória e
 * reinstanciado (o container travou tempo demais, por exemplo) — e quando
 * isso acontece, o `setTimeout` pendente simplesmente desaparece junto com o
 * resto do estado em memória: nada mais o substitui, e o job fica preso no KV
 * para sempre, exibindo o último progresso que chegou antes do despejo. Foi
 * exatamente esse sintoma que voltou a aparecer depois do conserto do envio
 * ao R2 — só que numa etapa anterior.
 *
 * A saída é `this.schedule()`, da própria classe `Container`: ele grava a
 * tarefa no armazenamento durável do Durable Object (SQLite), não em memória.
 * Sobrevive a um despejo e a um reinício do isolate. O teto é bem maior que a
 * soma dos outros dois de propósito: só deve agir quando ELES já deveriam ter
 * agido e não puderam.
 */
const WATCHDOG_TIMEOUT_MS = CONTAINER_TIMEOUT_MS + UPLOAD_TIMEOUT_MS + 3 * 60 * 1000;
const MAX_RETRIES = 3;
const RETRY_DELAYS_SECONDS = [15, 45, 120];

function transientFailure(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return /timeout|prazo|429|5\d\d|network|fetch|connection|disconnect|r2|stream|temporar|econn|container/.test(message);
}

class RenderCancelledError extends Error {
  constructor() {
    super("A renderização foi cancelada.");
    this.name = "RenderCancelledError";
  }
}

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

async function setStatus(env: Env, tenantId: string | undefined, jobId: string, patch: Partial<RenderJobRecord>): Promise<void> {
  const key = scopedJobKey(tenantId, jobId);
  const raw = await env.PMIA_KV.get(key);
  const atual: Partial<RenderJobRecord> = raw ? JSON.parse(raw) : {};
  // Um callback ou uma etapa que chegou atrasada nunca pode ressuscitar um
  // trabalho que o usuário já cancelou.
  if (atual.status === "cancelled" && patch.status !== "cancelled") return;
  const proximo: RenderJobRecord = {
    jobId,
    tenantId,
    status: "queued",
    progress: 0,
    retryCount: 0,
    createdAt: Date.now(),
    ...atual,
    ...patch,
    workerVersion: VERSAO_DO_SERVIDOR_DE_RENDER,
    updatedAt: Date.now(),
  } as RenderJobRecord;
  await env.PMIA_KV.put(key, JSON.stringify(proximo), { expirationTtl: JOB_TTL_SECONDS });
}

export class RenderJob extends Container<Env> {
  defaultPort = 8080;
  private activeRender: { jobId: string; cancel: () => void } | null = null;
  // MAIOR que CONTAINER_TIMEOUT_MS acima — a lição já registrada no editor de
  // vídeo: com sleepAfter menor que o teto do job, o Container dormia no meio
  // de um render longo e a requisição morria sem virar erro. Na tela isso vira
  // barra girando para sempre.
  // Deve exceder o teto completo do job, inclusive a etapa de áudio.
  sleepAfter = "32m";

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/start" && request.method === "POST") {
      const payload = (await request.json()) as StartPayload;
      // Responde já e renderiza depois: quem chamou não pode ficar segurando
      // a conexão por minutos — é a regra do 202 do plano.
      this.ctx.waitUntil(this.render(payload));
      return new Response(null, { status: 202 });
    }

    // Só existir já basta: um pedido de entrada zera o relógio de despejo do
    // Durable Object. Ver o comentário no tratador de progresso (index.ts).
    if (url.pathname === "/keepalive" && request.method === "POST") {
      return new Response(null, { status: 204 });
    }

    if (url.pathname === "/cancel" && request.method === "POST") {
      this.activeRender?.cancel();
      return new Response(null, { status: 204 });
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
    const controller = new AbortController();
    this.activeRender = { jobId, cancel: () => controller.abort() };

    try {
      const beforeRaw = await this.env.PMIA_KV.get(scopedJobKey(payload.tenantId, jobId));
      const attempt = beforeRaw ? Number((JSON.parse(beforeRaw) as Partial<RenderJobRecord>).retryCount) || 0 : 0;
      // Ver WATCHDOG_TIMEOUT_MS acima. Agendado uma vez por render — cada
      // clique em "Renderizar" gera um jobId novo (e portanto um Durable
      // Object novo), então não há como um agendamento de uma tentativa
      // antiga atrapalhar esta. Dentro do try: uma falha ao agendar deve
      // reportar "failed", como qualquer outro passo do render.
      await this.schedule(Math.ceil(WATCHDOG_TIMEOUT_MS / 1000), "onRenderWatchdog", {
        jobId,
        tenantId: payload.tenantId,
        attempt,
      });

      if (await this.wasCancelled(payload.tenantId, jobId)) return;
      etapa = "preparing";
      await setStatus(this.env, payload.tenantId, jobId, {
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
      await setStatus(this.env, payload.tenantId, jobId, { status: etapa, progress: PROGRESS.rendering, stage: "renderizando" });

      // Handle próprio para esta conexão: o `fetchComPrazo` abaixo já resolve
      // quando o container manda os cabeçalhos, mas o corpo (o vídeo) ainda
      // está sendo transmitido durante o envio ao R2 mais abaixo. Guardar este
      // controller é o que permite abortar a conexão RETROATIVAMENTE, se o
      // envio travar depois que esta chamada já terminou.
      const controleDoEnvio = new AbortController();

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
            // A tentativa decide quantos navegadores capturam: a primeira de um
            // vídeo longo usa dois; uma nova tentativa volta a um só (mais
            // lento, mas não estoura a memória). Ver workersParaRender.
            attempt,
            progressCallbackUrl: payload.selfOrigin ? `${payload.selfOrigin}/jobs/${jobId}/progress${payload.tenantId ? `?tenantId=${encodeURIComponent(payload.tenantId)}` : ""}` : undefined,
            progressCallbackSecret: this.env.HYPERFRAMES_SECRET,
          }),
        }),
        CONTAINER_TIMEOUT_MS,
        controller.signal,
        controleDoEnvio,
      );

      if (await this.wasCancelled(payload.tenantId, jobId)) return;
      if (!resposta.ok) {
        const corpo = await resposta.text().catch(() => "");
        throw new Error(`O renderer respondeu ${resposta.status}: ${corpo.slice(0, 600)}`);
      }

      etapa = "uploading";
      if (await this.wasCancelled(payload.tenantId, jobId)) return;
      await setStatus(this.env, payload.tenantId, jobId, { status: etapa, progress: PROGRESS.uploading, stage: "salvando o vídeo" });

      // Hierarquia do plano (Fase 7), sem o nível de usuário: este aplicativo
      // tem um dono, não inquilinos. Ver docs/hyperframes-auditoria.md.
      const title = cleanTitle(payload.title);
      const downloadName = downloadNameFor(title);
      const baseKey = `hyperframes/tenants/${payload.tenantId || "owner"}/projects/${payload.projectId || "avulso"}/renders/${jobId}`;
      const chave = `${baseKey}/output.mp4`;

      if (!resposta.body) throw new Error("O renderer respondeu sem corpo — o vídeo não chegou.");

      // O R2 recusa stream sem tamanho conhecido, e o proxy do binding de
      // Container perde essa marca ao repassar a resposta. Ver declaredLength
      // em types.ts: é o mesmo tropeço que o editor de vídeo já tinha
      // resolvido, e que voltou inteiro aqui por eu ter copiado o formato do
      // VideoJob sem trazer esta lição junto.
      const tamanho = declaredLength(resposta.headers.get("content-length"));
      const corpo = tamanho ? resposta.body.pipeThrough(new FixedLengthStream(tamanho)) : resposta.body;
      const outputProbe = renderProbeFromHeaders(resposta.headers);

      // Com prazo: sem ele, um envio que trava fica pendurado para sempre (ver
      // UPLOAD_TIMEOUT_MS acima). Estourando, aborta a conexão do container
      // que originou `corpo` — é o único jeito confiável de errar um stream já
      // sendo lido pelo put() do R2, já que `ReadableStream.cancel()` recusa
      // um stream travado por um leitor, e o put() não aceita AbortSignal.
      await this.comPrazo(
        this.env.PMIA_MEDIA.put(chave, corpo, { httpMetadata: { contentType: "video/mp4" } }),
        UPLOAD_TIMEOUT_MS,
        controller.signal,
        () => controleDoEnvio.abort(),
      );
      const coverKey = await this.salvarCapa(jobId, baseKey, title, payload);

      const publicOrigin = (payload.publicOrigin || "").replace(/\/$/, "");
      if (publicOrigin) {
        const mediaUrl = `${publicOrigin}/media/${chave}`;
        await this.env.PMIA_KV.put(
          scopedKey(payload.tenantId, `media_journal:${jobId}`),
          JSON.stringify({
            id: jobId, url: mediaUrl, kind: "video", title, source: "hyperframes", folder: "HyperFrames",
            createdAt: new Date().toISOString(), storedKey: chave, storedUrl: mediaUrl,
            thumbnailUrl: `${publicOrigin}/media/${coverKey}`,
            width: outputProbe?.width ?? payload.width, height: outputProbe?.height ?? payload.height,
          }),
          { expirationTtl: JOB_TTL_SECONDS },
        );
      }

      await setStatus(this.env, payload.tenantId, jobId, {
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
      if (e instanceof RenderCancelledError || controller.signal.aborted || (await this.wasCancelled(payload.tenantId, jobId))) {
        await setStatus(this.env, payload.tenantId, jobId, { status: "cancelled", stage: "cancelado pelo usuário" });
        return;
      }
      const raw = await this.env.PMIA_KV.get(scopedJobKey(payload.tenantId, jobId));
      const atual = raw ? JSON.parse(raw) as Partial<RenderJobRecord> : {};
      const retryCount = Number(atual.retryCount) || 0;
      if (transientFailure(e) && retryCount < MAX_RETRIES) {
        const nextRetry = retryCount + 1;
        await setStatus(this.env, payload.tenantId, jobId, {
          status: "queued",
          progress: PROGRESS.queued,
          retryCount: nextRetry,
          stage: `nova tentativa ${nextRetry}/${MAX_RETRIES}`,
          errorMessage: e instanceof Error ? e.message : "Falha temporária",
        });
        // O retry não fica agendado em um alarme separado: o Container pode
        // hibernar entre alarmes e deixar o job órfão em "queued". Reiniciamos
        // nesta mesma execução durável, depois de persistir o estado.
        await this.render(payload);
        return;
      }
      // failedStage guarda ONDE quebrou. Sem isso, "failed" sozinho manda a
      // pessoa procurar em todo lugar.
      await setStatus(this.env, payload.tenantId, jobId, {
        status: "failed",
        failedStage: etapa,
        stage: "falhou",
        errorMessage: e instanceof Error ? e.message : "Erro desconhecido",
      });
    } finally {
      if (this.activeRender?.jobId === jobId) {
        this.activeRender = null;
        // Upload and cover have settled; release the finished job's capacity.
        try { await this.stop(); }
        catch { console.warn(JSON.stringify({ event: "render_container_stop_failed", jobId })); }
      }
    }
  }

  async retryRender(payload: { jobId: string; tenantId?: string }): Promise<void> {
    const raw = await this.env.PMIA_KV.get(scopedKey(payload.tenantId, `hf_payload:${payload.jobId}`));
    if (!raw) {
      await setStatus(this.env, payload.tenantId, payload.jobId, {
        status: "failed", stage: "falhou", errorMessage: "Dados da renderização expiraram antes da nova tentativa.",
      });
      return;
    }
    await this.render(JSON.parse(raw) as StartPayload);
  }

  private async wasCancelled(tenantId: string | undefined, jobId: string): Promise<boolean> {
    const raw = await this.env.PMIA_KV.get(scopedJobKey(tenantId, jobId));
    if (!raw) return false;
    return (JSON.parse(raw) as Partial<RenderJobRecord>).status === "cancelled";
  }

  /**
   * Chamado pelo `this.schedule()` em `render()`, através do alarme durável
   * da classe `Container` — ver WATCHDOG_TIMEOUT_MS. Precisa ser público:
   * quem invoca é a própria base, por nome (`this[callback]`).
   *
   * Inofensivo no caminho normal: se o job já terminou por qualquer via
   * (concluído, falhou, foi cancelado), não faz nada. Só age quando ainda
   * está "vivo" depois do teto — o sinal de que o resto do mecanismo não
   * conseguiu agir, porque o isolate que o hospedava não existe mais.
   */
  async onRenderWatchdog(payload: { jobId: string; tenantId?: string; attempt?: number }): Promise<void> {
    const raw = await this.env.PMIA_KV.get(scopedJobKey(payload.tenantId, payload.jobId));
    if (!raw) return;
    const atual = JSON.parse(raw) as Partial<RenderJobRecord>;
    if (atual.status && ["completed", "failed", "cancelled"].includes(atual.status)) return;
    // Um watchdog de uma tentativa anterior não pode matar a seguinte. Como o
    // jobId é o mesmo em todas, o contador é a identidade da tentativa.
    if ((Number(atual.retryCount) || 0) !== (Number(payload.attempt) || 0)) return;

    this.activeRender?.cancel();
    const retryCount = Number(atual.retryCount) || 0;
    if (retryCount < MAX_RETRIES) {
      const nextRetry = retryCount + 1;
      await setStatus(this.env, payload.tenantId, payload.jobId, {
        status: "queued",
        progress: PROGRESS.queued,
        retryCount: nextRetry,
        stage: `nova tentativa ${nextRetry}/${MAX_RETRIES} após timeout`,
        errorMessage: "A tentativa anterior excedeu o prazo máximo.",
      });
      // O alarme atual já está em execução; agendar outro aqui pode deixar
      // uma nova tentativa presa em "queued" quando o Container hiberna.
      // Ler o payload do KV e executar agora mantém a transição atômica e
      // garante que o retry realmente comece.
      await this.retryRender({ jobId: payload.jobId, tenantId: payload.tenantId });
      return;
    }
    await setStatus(this.env, payload.tenantId, payload.jobId, {
      status: "failed", failedStage: atual.status, stage: "falhou",
      errorMessage: "A renderização excedeu o prazo máximo em todas as tentativas.",
    });
  }

  /**
   * Um AbortSignal sozinho não é confiável no proxy de Container: ele pode
   * ignorar o sinal e deixar a Promise pendurada. A corrida garante que timeout
   * e cancelamento sempre encerram o job, inclusive em “finalizando codec”.
   */
  /**
   * A capa do vídeo: um quadro do próprio vídeo, tirado pelo container logo
   * depois do render (GET /cover/<jobId>). Cada vídeo sai com a cara do seu
   * assunto — a imagem e o título daquela composição — em vez do mesmo SVG
   * azul para todos.
   *
   * Melhor-esforço: se o quadro não vier (container antigo, falha do FFmpeg),
   * o SVG com o título continua como reserva, e o vídeo não falha por causa
   * da capa.
   */
  private async salvarCapa(jobId: string, baseKey: string, title: string, payload: StartPayload): Promise<string> {
    try {
      const resposta = await this.fetchComPrazo(
        new Request(`http://container/cover/${encodeURIComponent(jobId)}`, { method: "GET" }),
        COVER_TIMEOUT_MS,
      );
      const tipo = resposta.headers.get("content-type") || "";
      if (resposta.ok && tipo.startsWith("image/jpeg")) {
        const bytes = await resposta.arrayBuffer();
        if (bytes.byteLength > 0) {
          const chave = `${baseKey}/cover.jpg`;
          await this.env.PMIA_MEDIA.put(chave, bytes, { httpMetadata: { contentType: "image/jpeg" } });
          return chave;
        }
      } else {
        await resposta.body?.cancel().catch(() => {});
      }
    } catch (e) {
      console.warn(JSON.stringify({ event: "cover_fallback", jobId, message: e instanceof Error ? e.message : String(e) }));
    }
    const chave = `${baseKey}/cover.svg`;
    await this.env.PMIA_MEDIA.put(chave, coverSvg(title, payload.width, payload.height), {
      httpMetadata: { contentType: "image/svg+xml; charset=utf-8" },
    });
    return chave;
  }

  private async fetchComPrazo(
    request: Request,
    prazoMs = CONTAINER_TIMEOUT_MS,
    cancelSignal?: AbortSignal,
    controleExterno?: AbortController,
  ): Promise<Response> {
    // Aceita um controller de fora para quem chama poder abortar esta mesma
    // conexão MAIS TARDE, depois que esta função já retornou — é o que
    // `render()` faz para conseguir encerrar o container se o envio ao R2
    // travar durante a leitura do corpo da resposta.
    const controle = controleExterno ?? new AbortController();
    const cancelar = () => controle.abort();
    if (cancelSignal?.aborted) cancelar();
    else cancelSignal?.addEventListener("abort", cancelar, { once: true });

    let alarme: ReturnType<typeof setTimeout> | undefined;
    let encerrarCancelamento: (() => void) | undefined;
    const prazo = new Promise<never>((_, reject) => {
      alarme = setTimeout(() => {
        controle.abort();
        reject(new Error(`O Container não respondeu em ${Math.round(prazoMs / 1000)}s. A renderização foi encerrada para não ficar travada.`));
      }, prazoMs);
    });
    const cancelado = new Promise<never>((_, reject) => {
      const parar = () => {
        controle.abort();
        reject(new RenderCancelledError());
      };
      encerrarCancelamento = () => cancelSignal?.removeEventListener("abort", parar);
      if (cancelSignal?.aborted) parar();
      else cancelSignal?.addEventListener("abort", parar, { once: true });
    });

    try {
      return await Promise.race([
        super.fetch(new Request(request, { signal: controle.signal })),
        prazo,
        cancelado,
      ]);
    } finally {
      if (alarme) clearTimeout(alarme);
      encerrarCancelamento?.();
      cancelSignal?.removeEventListener("abort", cancelar);
    }
  }

  /**
   * A mesma corrida do `fetchComPrazo`, mas para uma promessa qualquer — usada
   * no envio ao R2, que não é um fetch e não recebe AbortSignal nenhum.
   *
   * `aoEstourar` é como isto força a promessa a desistir: não há como cancelar
   * um `put()` do R2 diretamente, então quem chama passa aqui um jeito de
   * abortar a CONEXÃO DE ORIGEM do stream (o fetch do container). Abortar ali
   * erra o stream na fonte, e o erro se propaga para o `put()` mesmo que ele já
   * tenha travado o stream como leitor — que é justamente o caso em que
   * `ReadableStream.cancel()` não serviria: a especificação recusa cancelar um
   * stream que já tem leitor.
   */
  private async comPrazo<T>(
    promessa: Promise<T>,
    prazoMs: number,
    cancelSignal: AbortSignal | undefined,
    aoEstourar: () => void,
  ): Promise<T> {
    let alarme: ReturnType<typeof setTimeout> | undefined;
    let encerrarCancelamento: (() => void) | undefined;
    const prazo = new Promise<never>((_, reject) => {
      alarme = setTimeout(() => {
        aoEstourar();
        reject(new Error(`O envio não terminou em ${Math.round(prazoMs / 1000)}s. A renderização foi encerrada para não ficar travada.`));
      }, prazoMs);
    });
    const cancelado = new Promise<never>((_, reject) => {
      const parar = () => {
        aoEstourar();
        reject(new RenderCancelledError());
      };
      encerrarCancelamento = () => cancelSignal?.removeEventListener("abort", parar);
      if (cancelSignal?.aborted) parar();
      else cancelSignal?.addEventListener("abort", parar, { once: true });
    });

    try {
      return await Promise.race([promessa, prazo, cancelado]);
    } finally {
      if (alarme) clearTimeout(alarme);
      encerrarCancelamento?.();
    }
  }
}
