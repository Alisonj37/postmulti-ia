// HyperFrames Studio — modelo de projeto e de renderização.
//
// A lógica que dá para testar vive aqui, longe do Worker e do Container: o
// plano pede idempotência, máquina de estados e versionamento de composição, e
// as três são regras de negócio, não detalhes de infraestrutura.
//
// SOBRE O ARMAZENAMENTO: o plano pede tabelas SQL com migrations. Este
// aplicativo não tem banco nem ORM (ver docs/hyperframes-auditoria.md) — tem
// KV e R2. Os campos são os mesmos do plano; o que muda é onde ficam.

import type { RenderStatus } from "../workers/hyperframes/src/types";

export type { RenderStatus };

/** Estados em que uma renderização ainda está viva. */
const EM_ANDAMENTO: RenderStatus[] = ["queued", "preparing", "rendering", "uploading"];

export function emAndamento(status: RenderStatus): boolean {
  return EM_ANDAMENTO.includes(status);
}

export type AspectRatio = "9:16" | "16:9" | "1:1" | "4:5";

/**
 * Formatos aceitos, com as dimensões que cada rede espera.
 *
 * Ficam numa tabela e não espalhados pela tela porque a composição precisa das
 * MESMAS medidas que o job registra — se divergirem, o vídeo sai num tamanho e
 * o registro diz outro.
 */
export const FORMATOS: Record<AspectRatio, { width: number; height: number; rotulo: string }> = {
  "9:16": { width: 1080, height: 1920, rotulo: "Vertical — Reels, Shorts, TikTok" },
  "16:9": { width: 1920, height: 1080, rotulo: "Horizontal — YouTube" },
  "1:1": { width: 1080, height: 1080, rotulo: "Quadrado — feed" },
  "4:5": { width: 1080, height: 1350, rotulo: "Retrato — Instagram" },
};

export type RenderQuality = "draft" | "standard" | "high";

export interface HyperframesProject {
  id: string;
  title: string;
  templateId: string;
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  fps: number;
  /**
   * Sobe a cada alteração salva.
   *
   * É o que dá identidade à renderização: dois pedidos do MESMO projeto na
   * MESMA versão são o mesmo trabalho, e editar o projeto passa a ser um
   * trabalho diferente. Sem isso, ou o sistema criaria jobs repetidos a cada
   * clique, ou devolveria o vídeo velho depois de uma edição.
   */
  compositionVersion: number;
  /** A composição em si — HTML que o renderer abre. */
  html: string;
  /** Arquivos auxiliares (css, dados). Mídia grande vai por URL, não por aqui. */
  files?: Record<string, string>;
  createdAt: number;
  updatedAt: number;
}

/**
 * A versão do servidor de render que esta tela espera.
 *
 * Igual à de workers/hyperframes/src/types.ts — um teste confere. O servidor
 * grava a dele em cada render (`workerVersion`); quando falta ou é outra, o
 * estado do job fica para compatibilidade; o Estúdio compara a saúde do Worker atual.
 */
export const VERSAO_DO_SERVIDOR_DE_RENDER = "2026-10-03";

export interface RenderServerHealth {
  configured: boolean;
  available: boolean;
  version: string | null;
}

/** Historical job versions do not describe the worker that is live now. */
export function servidorAtualDeRenderPrecisaAtencao(
  health: RenderServerHealth | null | undefined,
): boolean {
  return health?.configured === true && (!health.available || health.version !== VERSAO_DO_SERVIDOR_DE_RENDER);
}

export function servidorDeRenderDesatualizado(job: { workerVersion?: unknown } | null | undefined): boolean {
  if (!job) return false;
  return job.workerVersion !== VERSAO_DO_SERVIDOR_DE_RENDER;
}

export const projectKey = (id: string) => `hf_project:${id}`;
export const PROJECTS_INDEX = "hf_projects";
export const JOBS_INDEX = "hf_jobs";
export const jobKey = (id: string) => `hf_job:${id}`;
export const idempotencyKey = (hash: string) => `hf_idem:${hash}`;

/** Resumo para a listagem — sem o HTML, que é o volume. */
export interface ProjectSummary {
  id: string;
  title: string;
  templateId: string;
  aspectRatio: AspectRatio;
  compositionVersion: number;
  updatedAt: number;
}

export function summarizeProject(p: HyperframesProject): ProjectSummary {
  return {
    id: p.id,
    title: p.title,
    templateId: p.templateId,
    aspectRatio: p.aspectRatio,
    compositionVersion: p.compositionVersion,
    updatedAt: p.updatedAt,
  };
}

/**
 * A identidade de uma renderização.
 *
 * Duas chamadas com o mesmo projeto, mesma versão e mesmos ajustes SÃO o mesmo
 * trabalho — clicar duas vezes em "Renderizar" não pode gastar duas vezes o
 * container. Mudar qualquer um dos três produz um hash diferente, porque aí é
 * outro vídeo.
 *
 * Assíncrona porque usa a WebCrypto, que é o que existe no Worker (não há
 * módulo de hash síncrono nesse ambiente).
 */
export async function renderIdentity(
  projectId: string,
  compositionVersion: number,
  settings: { quality: RenderQuality; fps: number; width: number; height: number },
): Promise<string> {
  const texto = [
    projectId,
    String(compositionVersion),
    settings.quality,
    String(settings.fps),
    `${settings.width}x${settings.height}`,
  ].join("|");
  const dados = new TextEncoder().encode(texto);
  const digest = await crypto.subtle.digest("SHA-256", dados);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

/**
 * A flag do módulo.
 *
 * Desligado é o PADRÃO, e não o contrário: um módulo novo que sobe ligado
 * transforma o primeiro erro dele em erro do aplicativo inteiro. Só "true"
 * liga — qualquer outro valor, inclusive vazio ou ausente, mantém desligado.
 */
export function hyperframesEnabled(valor: string | undefined): boolean {
  return (valor || "").trim().toLowerCase() === "true";
}

/** Cria um projeto com os padrões do formato escolhido. */
export function newProject(
  id: string,
  entrada: { title?: string; templateId?: string; aspectRatio?: AspectRatio; fps?: number; html?: string; files?: Record<string, string> },
  agora = Date.now(),
): HyperframesProject {
  const aspectRatio = entrada.aspectRatio && FORMATOS[entrada.aspectRatio] ? entrada.aspectRatio : "9:16";
  const { width, height } = FORMATOS[aspectRatio];
  return {
    id,
    title: (entrada.title || "").trim() || "Novo vídeo",
    templateId: entrada.templateId || "news-vertical-v1",
    aspectRatio,
    width,
    height,
    fps: entrada.fps && entrada.fps >= 1 && entrada.fps <= 240 ? entrada.fps : 30,
    compositionVersion: 1,
    html: entrada.html || "",
    ...(entrada.files ? { files: entrada.files } : {}),
    createdAt: agora,
    updatedAt: agora,
  };
}

/**
 * Aplica uma edição, subindo a versão SÓ quando a composição mudou de verdade.
 *
 * Renomear o projeto não invalida um render pronto — o vídeo continua o mesmo.
 * Já mexer no HTML, no formato ou no fps sim. Subir versão à toa jogaria fora
 * a idempotência e mandaria renderizar de novo por causa de um título.
 */
export function applyEdit(
  atual: HyperframesProject,
  patch: Partial<Pick<HyperframesProject, "title" | "templateId" | "aspectRatio" | "fps" | "html" | "files">>,
  agora = Date.now(),
): HyperframesProject {
  const proximo: HyperframesProject = { ...atual, updatedAt: agora };

  if (patch.title !== undefined) proximo.title = patch.title.trim() || atual.title;

  let mudouComposicao = false;

  if (patch.aspectRatio && FORMATOS[patch.aspectRatio] && patch.aspectRatio !== atual.aspectRatio) {
    proximo.aspectRatio = patch.aspectRatio;
    proximo.width = FORMATOS[patch.aspectRatio].width;
    proximo.height = FORMATOS[patch.aspectRatio].height;
    mudouComposicao = true;
  }
  if (patch.fps !== undefined && patch.fps !== atual.fps && patch.fps >= 1 && patch.fps <= 240) {
    proximo.fps = patch.fps;
    mudouComposicao = true;
  }
  if (patch.html !== undefined && patch.html !== atual.html) {
    proximo.html = patch.html;
    mudouComposicao = true;
  }
  if (patch.files !== undefined && JSON.stringify(patch.files) !== JSON.stringify(atual.files)) {
    proximo.files = patch.files;
    mudouComposicao = true;
  }
  if (patch.templateId !== undefined && patch.templateId !== atual.templateId) {
    proximo.templateId = patch.templateId;
    mudouComposicao = true;
  }

  if (mudouComposicao) proximo.compositionVersion = atual.compositionVersion + 1;
  return proximo;
}
