// As chaves de serviço, resolvidas por conta.
//
// O QUE DEU ERRADO, E POR QUE NÃO BASTAVA ISOLAR O KV:
//
// O isolamento resolveu o dado GUARDADO — cada conta escreve e lê no pedaço
// dela. Mas há um segundo caminho para o dado de fora: as chaves de serviço que
// moram em VARIÁVEL DE AMBIENTE do Cloudflare. Elas são únicas por instalação,
// e o KV escopado não as alcança.
//
// Na prática: ZERNIO_API_KEY é a chave do DONO. Qualquer cliente que abrisse o
// aplicativo listava as contas conectadas do dono e via os números dele no
// painel — não porque leu o KV de alguém, mas porque a chamada saiu com a
// chave do dono.
//
// Aqui a chave passa a ser resolvida por quem está pedindo:
//
//   fora do regime de contas .... a variável de ambiente, como sempre foi
//   dono ........................ a chave que ele cadastrou; se não houver,
//                                 a variável de ambiente (que é dele)
//   cliente ..................... SÓ a que ele cadastrou. Sem ela, nada —
//                                 e a tela diz que falta cadastrar.
//
// A ausência de reserva para o cliente é o ponto todo: uma reserva "só para não
// quebrar" devolveria exatamente o vazamento que este arquivo existe para
// fechar.

import { contasHabilitadas, identificar, kvDoPedido, type AcessoEnv, type Identidade } from "./acesso";
import { type KVNamespace } from "./kvStore";

/** Onde a Central de APIs guarda tudo: um objeto só, nome → valor. */
const CHAVE_DAS_CHAVES = "api_keys";

/** Lê uma chave cadastrada na Central de APIs, no KV JÁ ESCOPADO da conta. */
export async function chaveGuardada(kv: KVNamespace | undefined, nome: string): Promise<string> {
  if (!kv) return "";
  try {
    const blob = await kv.get(CHAVE_DAS_CHAVES);
    if (!blob) return "";
    const mapa = JSON.parse(blob) as Record<string, string>;
    return typeof mapa[nome] === "string" ? mapa[nome] : "";
  } catch {
    return "";
  }
}

/**
 * A chave da OpenAI para esta requisição.
 *
 * A tela deixou de mandar as chaves no corpo (elas ficam só no servidor, na
 * Central de APIs). Rotas que liam APENAS do corpo passaram a dizer "OpenAI não
 * configurado" para quem tinha a chave cadastrada e crédito sobrando. Aqui o
 * corpo ainda vale (compatibilidade), mas a fonte de verdade é a chave guardada
 * da conta de quem pede.
 */
export async function chaveOpenaiDoPedido(request: Request, env: AcessoEnv, doCorpo?: unknown): Promise<string> {
  const enviada = typeof doCorpo === "string" ? doCorpo.trim() : "";
  if (enviada) return enviada;
  const identidade = await identificar(request, env);
  return (await chaveGuardada(kvDoPedido(env, identidade), "openai")).trim();
}

/**
 * Esta requisição pode cair na variável de ambiente quando a conta não tem a
 * chave cadastrada?
 *
 * Só o dono — e a instalação de dono único, que não tem conta nenhuma. Para o
 * cliente a resposta é NÃO, e não é preciosismo: a variável de ambiente é a
 * chave paga do dono. Um cliente caindo nela gera vídeo, imagem e busca com o
 * crédito de outra pessoa, e a fatura só aparece no fim do mês.
 */
export function podeHerdarChaveDoDono(env: AcessoEnv, identidade: Identidade | null): boolean {
  if (!contasHabilitadas(env)) return true;
  return !identidade || identidade.dono;
}

export interface ZernioEnv extends AcessoEnv {
  ZERNIO_API_KEY?: string;
}

/**
 * A chave do Zernio desta requisição.
 *
 * Devolve string vazia quando o cliente não cadastrou a dele — quem chama
 * decide o que dizer, e a mensagem certa é "cadastre a sua", não "não
 * configurada no Cloudflare", que manda o cliente procurar num painel que não é
 * dele.
 */
export async function chaveZernio(
  env: ZernioEnv,
  kvDaConta: KVNamespace | undefined,
  identidade: Identidade | null,
): Promise<string> {
  if (!contasHabilitadas(env)) return env.ZERNIO_API_KEY || "";

  const guardada = await chaveGuardada(kvDaConta, "zernio");
  if (guardada) return guardada;

  // A variável de ambiente é do dono: só ele a herda.
  const ehDono = !identidade || identidade.dono;
  return ehDono ? env.ZERNIO_API_KEY || "" : "";
}

/**
 * A chave do Zernio numa varredura sem sessão (webhook, agendador).
 *
 * Ali não há de quem herdar identidade: ou é a passada única da instalação de
 * dono único — e vale a variável de ambiente —, ou é a passada de uma conta, e
 * então só vale a chave que ela cadastrou.
 */
export async function chaveZernioDaConta(
  env: ZernioEnv,
  kvDaConta: KVNamespace | undefined,
  contaId: string | null,
): Promise<string> {
  if (!contaId) return env.ZERNIO_API_KEY || "";
  return chaveGuardada(kvDaConta, "zernio");
}

/** A mesma frase em toda rota, para o cliente saber o que fazer. */
export const FALTA_ZERNIO =
  "Cadastre sua chave do Zernio em Configurações → Central de APIs para publicar e ver seus números.";
