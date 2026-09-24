// Conversa da tela com as rotas de conta.
//
// Uma coisa aqui não é detalhe: /api/minha-conta responde 200 mesmo com a conta
// BLOQUEADA, e é de propósito — é dessa resposta que a tela tira o que mostrar
// ("aguardando liberação", "plano venceu"). Tratar bloqueio como erro deixaria
// a pessoa olhando para uma tela vazia sem saber o que fazer.

import { apiFetch } from "./apiClient";
import type { LimitesDaFaixa, UsoDoMes } from "../../cf-shared/limitesDoPlano";

export type MotivoDaConta = "ativa" | "aguardando-liberacao" | "vencida" | "suspensa";

export interface Veredicto {
  liberado: boolean;
  motivo: MotivoDaConta;
  /** A frase do servidor, sempre em português. A tela prefere a sua própria. */
  texto: string;
  /** A nota escrita pelo dono ao suspender — mostrada como ele escreveu. */
  observacao?: string;
  diasAteVencer?: number;
}

export interface ContaPublica {
  whatsapp?: string;
  whatsappOptIn?: boolean;
  id: string;
  email: string;
  nome: string;
  criadaEm: number;
  estado: "aguardando" | "ativa" | "suspensa";
  plano?: string;
  liberadaEm?: number;
  expiraEm?: number;
  observacao?: string;
}

export interface EstadoDaMinhaConta {
  /** `false` quando a instalação é de dono único: a tela nem menciona conta. */
  contas: boolean;
  conta: ContaPublica | null;
  dono: boolean;
  veredito: Veredicto | null;
  /** Os tetos da faixa desta conta. O servidor manda junto para a tela não ter de adivinhar. */
  limites?: LimitesDaFaixa;
  /** O que já foi gasto no mês. */
  uso?: UsoDoMes;
}

const SEM_CONTAS: EstadoDaMinhaConta = { contas: false, conta: null, dono: false, veredito: null };

async function corpo<T>(res: Response): Promise<T> {
  const dados = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(dados.error || `Falha (${res.status})`);
  return dados;
}

export async function lerMinhaConta(): Promise<EstadoDaMinhaConta> {
  try {
    const res = await apiFetch("/api/minha-conta");
    // 401 aqui é "não entrou ainda", e não erro: a tela de login cuida.
    if (res.status === 401) return SEM_CONTAS;
    const dados = (await res.json()) as EstadoDaMinhaConta;
    return dados.contas ? dados : SEM_CONTAS;
  } catch {
    // Sem backend (desenvolvimento local), o aplicativo não vira um cadeado.
    return SEM_CONTAS;
  }
}

export interface RespostaDeEntrada {
  token: string;
  conta: ContaPublica;
  dono?: boolean;
  veredito: Veredicto;
}

export async function criarConta(dados: { email: string; senha: string; nome?: string; whatsapp?: string; aceitaWhatsapp?: boolean }): Promise<RespostaDeEntrada> {
  const res = await apiFetch("/api/cadastrar", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(dados),
  });
  return corpo<RespostaDeEntrada>(res);
}

export async function entrarNaConta(email: string, senha: string): Promise<RespostaDeEntrada> {
  const res = await apiFetch("/api/entrar", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, senha }),
  });
  return corpo<RespostaDeEntrada>(res);
}

/** "Esqueci minha senha": a resposta é a mesma exista a conta ou não. */
export async function pedirLinkDeSenha(email: string): Promise<string> {
  const res = await apiFetch("/api/esqueci-senha", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return (await corpo<{ mensagem: string }>(res)).mensagem;
}

/** Usa o link do e-mail. Depois disso, quem estava dentro com a senha antiga sai. */
export async function redefinirSenha(token: string, senha: string): Promise<{ email: string }> {
  const res = await apiFetch("/api/redefinir-senha", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, senha }),
  });
  return corpo<{ email: string }>(res);
}

/** WhatsApp e aceite de mensagens automáticas. Número vazio remove os dois. */
export async function salvarMeuWhatsapp(whatsapp: string, aceitaWhatsapp: boolean): Promise<ContaPublica> {
  const res = await apiFetch("/api/minha-conta", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ acao: "whatsapp", whatsapp, aceitaWhatsapp }),
  });
  return (await corpo<{ conta: ContaPublica }>(res)).conta;
}

export async function trocarMinhaSenha(senhaAtual: string, senhaNova: string): Promise<void> {
  const res = await apiFetch("/api/minha-conta", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ senhaAtual, senhaNova }),
  });
  await corpo(res);
}

export interface ContaNoPainel extends ContaPublica {
  veredito: Veredicto;
}

export async function listarClientes(): Promise<ContaNoPainel[]> {
  const res = await apiFetch("/api/admin/contas");
  const dados = await corpo<{ contas: ContaNoPainel[] }>(res);
  return dados.contas || [];
}

export type AcaoNaConta =
  | { acao: "liberar"; contaId: string; dias: number; plano?: string; observacao?: string }
  | { acao: "suspender"; contaId: string; observacao?: string }
  | { acao: "reativar"; contaId: string };

export async function agirNaConta(acao: AcaoNaConta): Promise<ContaPublica> {
  const res = await apiFetch("/api/admin/contas", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(acao),
  });
  const dados = await corpo<{ conta: ContaPublica }>(res);
  return dados.conta;
}

/**
 * Devolve o mês a zero.
 *
 * Fora de `agirNaConta` porque não devolve conta nenhuma: as outras ações
 * mexem no cadastro e respondem com ele, esta mexe no contador. Sem `contaId`
 * zera o da instalação — o contador de quem chama pelo token mestre do MCP.
 */
export async function zerarUsoDoMes(contaId?: string): Promise<{ mes: string }> {
  const res = await apiFetch("/api/admin/contas", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ acao: "zerarUso", ...(contaId ? { contaId } : {}) }),
  });
  return await corpo<{ mes: string }>(res);
}

/** "12 de março de 2026" — data que uma pessoa lê, não carimbo de tempo. */
export function emData(segundos?: number): string {
  if (!segundos) return "—";
  return new Date(segundos * 1000).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
}
