// Estados de uma renderização.
//
// O plano é explícito ao recusar o trio "processing/done/error": quando um
// render falha, saber APENAS que falhou não ajuda ninguém. Precisamos saber se
// morreu montando a composição, subindo o Chrome, capturando quadros ou
// gravando no R2 — são causas e consertos diferentes.
export type RenderStatus =
  | "draft"
  | "queued"
  | "preparing"
  | "rendering"
  | "uploading"
  | "completed"
  | "failed"
  | "cancelled";

/**
 * Faixas de progresso por etapa (Fase 18 do plano).
 *
 * Progresso honesto: cada número corresponde a trabalho que realmente
 * aconteceu. Nada de barra que anda sozinha enquanto o processo está parado —
 * é isso que faz o usuário esperar dez minutos por algo que já morreu.
 */
export const PROGRESS: Record<Exclude<RenderStatus, "draft" | "failed" | "cancelled">, number> = {
  queued: 0,
  preparing: 10,
  rendering: 20,
  uploading: 95,
  completed: 100,
};

/**
 * A versão deste servidor, gravada em cada render.
 *
 * O Estúdio compara com a versão que ele espera (cf-shared/hyperframes.ts,
 * VERSAO_DO_SERVIDOR_DE_RENDER) e avisa quando o servidor publicado está
 * atrasado. Foi o que aconteceu em 2026-09: a tela nova foi ao ar sozinha e o
 * servidor ficou duas semanas sem publicar, fazendo os renders morrerem em 92%.
 * Troque o número aqui E lá sempre que a tela passar a depender de algo novo
 * do servidor — um teste confere que os dois são iguais.
 */
export const VERSAO_DO_SERVIDOR_DE_RENDER = "2026-09-27";

export interface RenderJobRecord {
  /** Qual servidor processou (ver VERSAO_DO_SERVIDOR_DE_RENDER). */
  workerVersion?: string;
  jobId: string;
  tenantId?: string;
  projectId?: string;
  status: RenderStatus;
  progress: number;
  /** Texto curto do que está acontecendo agora, para a tela mostrar. */
  stage?: string;
  /** Em que etapa estava quando falhou — o dado que o plano exige guardar. */
  failedStage?: RenderStatus;
  errorMessage?: string;
  /** Título/tema que identifica o vídeo em downloads, capas e biblioteca. */
  title?: string;
  /** Chave no R2 do MP4 pronto. */
  outputKey?: string;
  /** URL pública servida pelo aplicativo, quando concluído. */
  outputUrl?: string;
  /** Nome sugerido para baixar o MP4 com o tema, em vez de output.mp4. */
  downloadName?: string;
  /** URL de download com Content-Disposition correto. */
  downloadUrl?: string;
  /** Capa SVG do tema, criada junto do MP4 no mesmo render. */
  coverKey?: string;
  coverUrl?: string;
  templateId?: string;
  width?: number;
  height?: number;
  fps?: number;
  quality?: "draft" | "standard" | "high";
  renderProfile?: "draft" | "final";
  crf?: number;
  preset?: string;
  outputProbe?: RenderProbe;
  warnings?: string[];
  retryCount: number;
  /**
   * Já entrou na biblioteca de mídia.
   *
   * Escrito pela Pages Function, não pelo Worker: a biblioteca é do
   * aplicativo, e duplicar a lógica dela aqui criaria duas verdades sobre o
   * mesmo acervo. A marca existe para o registro acontecer UMA vez.
   */
  libraryRegistered?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface RenderProbe {
  duration: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  videoCodec: string | null;
  pixelFormat: string | null;
  videoBitrate: number | null;
  audioCodec: string | null;
  audioBitrate: number | null;
  audioSampleRate: number | null;
  fileSize: number | null;
  hasAudio: boolean;
}

const headerNumber = (headers: Headers, name: string): number | null => {
  const value = headers.get(name);
  if (!value) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

/** Reads the ffprobe metadata emitted by the container without buffering the MP4. */
export function renderProbeFromHeaders(headers: Headers): RenderProbe | undefined {
  const videoCodec = headers.get("x-render-videocodec");
  if (!videoCodec) return undefined;
  return {
    duration: headerNumber(headers, "x-render-duration"),
    width: headerNumber(headers, "x-render-width"),
    height: headerNumber(headers, "x-render-height"),
    fps: headerNumber(headers, "x-render-fps"),
    videoCodec,
    pixelFormat: headers.get("x-render-pixelformat"),
    videoBitrate: headerNumber(headers, "x-render-videobitrate"),
    audioCodec: headers.get("x-render-audiocodec") || null,
    audioBitrate: headerNumber(headers, "x-render-audiobitrate"),
    audioSampleRate: headerNumber(headers, "x-render-audiosamplerate"),
    fileSize: headerNumber(headers, "x-render-filesize"),
    hasAudio: headers.get("x-render-hasaudio") === "true",
  };
}

export const jobKey = (jobId: string) => `hf_job:${jobId}`;
export const scopedKey = (tenantId: string | undefined, key: string) => tenantId ? `c:${tenantId}:${key}` : key;
export const scopedJobKey = (tenantId: string | undefined, jobId: string) => scopedKey(tenantId, jobKey(jobId));

/**
 * O tamanho declarado por uma resposta, ou null quando não dá para confiar.
 *
 * POR QUE ISTO EXISTE, e por que está DUPLICADO em relação ao editor de vídeo:
 *
 * O R2 recusa stream de tamanho desconhecido:
 *
 *   "Provided readable stream must have a known length
 *    (request/response body or readable half of FixedLengthStream)"
 *
 * O container manda `content-length` — ele faz stat() do arquivo antes de
 * responder. Mas o proxy do binding de Container PERDE a marca de "tamanho
 * fixo" ao repassar a resposta, e aí o R2 não aceita. A saída é reembrulhar em
 * FixedLengthStream, que devolve a garantia sem carregar o vídeo inteiro na
 * memória — e memória já foi causa de OOM neste projeto.
 *
 * O workers/video-editor resolve o mesmo problema com o mesmo recurso. A
 * duplicação é deliberada e segue a convenção já registrada em
 * workers/video-editor/src/types.ts: estes Workers não compartilham grafo de
 * build com cf-shared. O que NÃO pode se perder é a explicação — foi por ela
 * ter ficado só lá que este bug voltou inteiro aqui.
 *
 * Sem número utilizável devolve null de propósito: um FixedLengthStream com
 * tamanho errado TRUNCA o vídeo em silêncio, o que é bem pior do que o R2
 * reclamar de forma clara.
 */
export function declaredLength(contentLength: string | null | undefined): number | null {
  if (!contentLength) return null;
  const n = Number(contentLength);
  return Number.isFinite(n) && Number.isInteger(n) && n > 0 ? n : null;
}
