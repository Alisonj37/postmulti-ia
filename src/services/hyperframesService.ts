// Cliente da API do HyperFrames Studio.
//
// Trata um caso que as outras telas não têm: o módulo pode estar DESLIGADO.
// A flag mora no servidor, então quem descobre é a própria chamada — e a tela
// precisa distinguir "desligado" de "quebrado", porque a ação do usuário é
// completamente diferente nos dois casos.

import { apiFetch } from "@/lib/apiClient";
import type { HyperframesProject, ProjectSummary, RenderQuality } from "../../cf-shared/hyperframes";

export type { HyperframesProject, ProjectSummary, RenderQuality };

/** O módulo está desligado — não é falha, é configuração. */
export class ModuloDesligado extends Error {
  constructor(public readonly comoLigar: string) {
    super("O HyperFrames Studio está desligado.");
    this.name = "ModuloDesligado";
  }
}

async function chamar<T>(caminho: string, init?: RequestInit): Promise<T> {
  const r = await apiFetch(`/api/hyperframes${caminho}`, init);
  const dados = (await r.json().catch(() => ({}))) as Record<string, unknown>;

  if (r.status === 503 && typeof dados.comoLigar === "string") {
    throw new ModuloDesligado(dados.comoLigar);
  }
  if (!r.ok) throw new Error((dados.error as string) || `Erro ${r.status}`);
  return dados as T;
}

const corpoJson = (corpo: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(corpo),
});

export const listProjects = () => chamar<{ projects: ProjectSummary[] }>("/projects");

export const getProject = (id: string) => chamar<{ project: HyperframesProject }>(`/projects/${id}`);

export const createProject = (dados: Record<string, unknown>) =>
  chamar<{ project: HyperframesProject }>("/projects", corpoJson(dados));

export const updateProject = (id: string, patch: Record<string, unknown>) =>
  chamar<{ project: HyperframesProject }>(`/projects/${id}`, {
    ...corpoJson(patch),
    method: "PATCH",
  });

export interface RenderJob {
  jobId: string;
  status: string;
  progress: number;
  stage?: string;
  failedStage?: string;
  errorMessage?: string;
  outputUrl?: string;
  renderProfile?: "draft" | "final";
  crf?: number;
  preset?: string;
  outputProbe?: {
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
  };
}

export const requestRender = (projectId: string, quality: RenderQuality) =>
  chamar<{ jobId: string; status: string; reaproveitado?: boolean }>(
    `/projects/${projectId}/render`,
    corpoJson({ quality }),
  );

export const getRenderStatus = (jobId: string) => chamar<{ job: RenderJob }>(`/render/${jobId}`);

export interface FreeSceneAsset {
  query: string;
  url: string;
  sourceUrl: string;
  sourcePage?: string;
  title?: string;
  creator?: string;
  license: string;
  licenseUrl?: string;
  width?: number;
  height?: number;
  stored: boolean;
}

/** Busca apenas fotografias CC0/domínio público; não usa Kie.ai nem créditos pagos. */
export interface FreeSceneAssetsResult {
  assets: Array<FreeSceneAsset | null>;
  /** As buscas efetivamente usadas — traduzidas, quando deu. */
  queries: string[];
  /** Verdadeiro quando o servidor converteu as buscas para inglês. */
  traduzidas: boolean;
  provider: "openverse";
  paidCreditsRequired: false;
}

/**
 * O TEXTO DAS CENAS VAI JUNTO, e não só a busca pronta: o corte feito aqui no
 * navegador sai em português quando o assunto foge do dicionário fixo, e o
 * acervo é indexado em inglês. Com o texto, o servidor converte antes de
 * buscar — foi a falta disso que fez vídeo sair sem imagem nenhuma.
 */
export async function findFreeSceneAssets(
  queries: string[],
  format: { width: number; height: number },
  contexto: { sceneTexts?: string[]; topic?: string } = {},
): Promise<FreeSceneAssetsResult> {
  const response = await apiFetch("/api/hyperframes-assets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      queries,
      sceneTexts: contexto.sceneTexts,
      topic: contexto.topic,
      width: format.width,
      height: format.height,
    }),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error((data.error as string) || `Erro ${response.status}`);
  return data as unknown as FreeSceneAssetsResult;
}
