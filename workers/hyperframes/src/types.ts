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

export interface RenderJobRecord {
  jobId: string;
  projectId?: string;
  status: RenderStatus;
  progress: number;
  /** Texto curto do que está acontecendo agora, para a tela mostrar. */
  stage?: string;
  /** Em que etapa estava quando falhou — o dado que o plano exige guardar. */
  failedStage?: RenderStatus;
  errorMessage?: string;
  /** Chave no R2 do MP4 pronto. */
  outputKey?: string;
  /** URL pública servida pelo aplicativo, quando concluído. */
  outputUrl?: string;
  templateId?: string;
  width?: number;
  height?: number;
  fps?: number;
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

export const jobKey = (jobId: string) => `hf_job:${jobId}`;
