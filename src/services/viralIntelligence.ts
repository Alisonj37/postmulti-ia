// Cliente da Inteligência Viral.
//
// Usa `apiFetch`, que leva o token da sessão. Antes era `fetch` puro: o
// servidor só reconhece o login pelo token, então TODA chamada voltava 401 e
// a página não funcionava para ninguém.
import { apiFetch } from "@/lib/apiClient";
import type { OpportunitySignal } from "../../cf-shared/viralIntelligence";
import type { IdiomaDoRoteiro, RoteiroViral, ViralOpportunityRecord } from "../../cf-shared/viralServico";

export type ViralSignals = OpportunitySignal;
export type ViralScriptBrief = RoteiroViral;
export type { ViralOpportunityRecord, IdiomaDoRoteiro };

export interface PedidoViral {
  topic: string;
  niche: string;
  country: string;
  platform: string;
  idioma: IdiomaDoRoteiro;
  sourceUrls: string[];
  signals?: ViralSignals;
}

async function ler<T>(res: Response, reserva: string): Promise<T> {
  const dados = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(String(dados.error || reserva));
  return dados;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

/** A IA pesquisa o tema na web e sugere as notas, com fontes. */
export async function pesquisarOportunidade(pedido: PedidoViral): Promise<ViralOpportunityRecord> {
  const res = await apiFetch("/api/viral-intelligence-pesquisa", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(pedido) });
  return (await ler<{ record: ViralOpportunityRecord }>(res, "Não foi possível pesquisar a oportunidade.")).record;
}

/** Avalia só com as notas da pessoa — sem IA, sem gasto. */
export async function avaliarManual(pedido: PedidoViral): Promise<ViralOpportunityRecord> {
  const res = await apiFetch("/api/viral-intelligence", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(pedido) });
  return (await ler<{ record: ViralOpportunityRecord }>(res, "Não foi possível analisar a oportunidade.")).record;
}

export async function recalcularOportunidade(id: string, signals: ViralSignals): Promise<ViralOpportunityRecord> {
  const res = await apiFetch("/api/viral-intelligence", { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ id, signals }) });
  return (await ler<{ record: ViralOpportunityRecord }>(res, "Não foi possível recalcular.")).record;
}

export async function listViralOpportunities(): Promise<ViralOpportunityRecord[]> {
  const res = await apiFetch("/api/viral-intelligence");
  const dados = await ler<{ opportunities?: ViralOpportunityRecord[] }>(res, "Não foi possível carregar o histórico.");
  return Array.isArray(dados.opportunities) ? dados.opportunities : [];
}

export async function generateViralScript(opportunityId: string): Promise<{ opportunityId: string; brief: ViralScriptBrief }> {
  const res = await apiFetch("/api/viral-intelligence-script", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ opportunityId }) });
  return ler(res, "Não foi possível gerar o briefing e roteiro.");
}
