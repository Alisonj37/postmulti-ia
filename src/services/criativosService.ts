// Cliente do Robô de Criativos (/api/criativos e /api/criativos-status).
import { apiFetch } from "@/lib/apiClient";
import type { ResumoDoJob } from "../../cf-shared/criativosServico";

export type { ResumoDoJob };

export interface PedidoDeCriativos {
  fotoUrl: string;
  detalhe: string;
  estilo: string;
  formato: string;
  quantidade: number;
  modeloImagem: string;
  modeloTexto: string;
  provedorTexto: "openai" | "openrouter";
  instrucao: string;
}

async function lerResposta<T>(res: Response): Promise<T> {
  const dados = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(dados.error || `Erro ${res.status}`);
  return dados;
}

export async function pedirCriativos(pedido: PedidoDeCriativos): Promise<ResumoDoJob> {
  const res = await apiFetch("/api/criativos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(pedido),
  });
  return (await lerResposta<{ job: ResumoDoJob }>(res)).job;
}

export async function consultarCriativos(jobId: string): Promise<ResumoDoJob> {
  const res = await apiFetch(`/api/criativos-status?jobId=${encodeURIComponent(jobId)}`);
  return (await lerResposta<{ job: ResumoDoJob }>(res)).job;
}

export async function historicoDeCriativos(): Promise<ResumoDoJob[]> {
  const res = await apiFetch("/api/criativos-status");
  return (await lerResposta<{ jobs?: ResumoDoJob[] }>(res)).jobs ?? [];
}
