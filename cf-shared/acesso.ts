// Quem está pedindo, e se pode.
//
// Este arquivo é a junção das duas metades que já existiam separadas: a sessão
// (que prova quem é) e a conta (que diz o que essa pessoa pode). Toda rota que
// mexe em dado de cliente passa a começar por aqui.
//
// ===================== POR QUE O DONO NÃO É UMA CONTA COMUM =====================
//
// O dono entra hoje com APP_PASSWORD, e essa sessão não pertence a conta
// nenhuma. Ela continua valendo por dois motivos práticos: o token que já está
// no navegador dele não pode virar inválido por causa desta mudança, e alguém
// precisa conseguir entrar no painel ANTES de existir a primeira conta — senão
// o primeiro cliente que se cadastrasse ficaria esperando um dono que não
// consegue entrar.
//
// E o dono nunca é bloqueado por plano: ele não tem plano. Um dono trancado
// pelo próprio sistema não teria como destrancar ninguém, inclusive ele.

import { avaliarConta, ehDono, lerConta, semSegredos, type ContaPublica, type VeredictoDaConta } from "./contas";
import { kvDaConta } from "./kvDaConta";
import { type KVNamespace } from "./kvStore";
import { sessaoDaRequisicao } from "./session";

/**
 * O KV como estas rotas precisam dele: com `delete` (o limitador de tentativas
 * apaga a trava) e com `list` (o painel do dono varre as contas).
 */
export interface KVDoAcesso extends KVNamespace {
  delete(key: string): Promise<void>;
  list?(options: { prefix: string }): Promise<{ keys: { name: string }[] }>;
}

export interface AcessoEnv {
  PMIA_READ_ONLY?: string;
  APP_PASSWORD?: string;
  /** Liga o regime de contas. Ausente = aplicativo de dono único, como sempre foi. */
  PMIA_CONTAS?: string;
  PMIA_DONO_EMAIL?: string;
  PMIA_KV?: KVDoAcesso;
}

export function contasHabilitadas(env: AcessoEnv): boolean {
  return (env.PMIA_CONTAS || "").trim().toLowerCase() === "true";
}

export interface Identidade {
  /** A conta de cliente. `null` quando é a sessão do dono por APP_PASSWORD. */
  conta: ContaPublica | null;
  dono: boolean;
  veredito: VeredictoDaConta;
  /**
   * Esta instalação consegue reconhecer ALGUÉM como dono?
   *
   * É `false` quando PMIA_DONO_EMAIL não está configurada — e aí `dono` é
   * falso para todo mundo, inclusive para quem administra o produto. Ver
   * `planoEfetivo`, que é quem usa isto para não trancar ninguém nesse estado.
   */
  donoConfigurado: boolean;
}

const DONO: VeredictoDaConta = { liberado: true, motivo: "ativa", texto: "Sessão do dono." };

/**
 * Identifica a requisição. `null` quando não há sessão válida.
 *
 * A conta apagada devolve `null` de propósito: um token assinado continua
 * válido até vencer, e sem esta conferência ele seguiria abrindo portas depois
 * de a conta deixar de existir.
 */
export async function identificar(request: Request, env: AcessoEnv): Promise<Identidade | null> {
  const sessao = await sessaoDaRequisicao(request, env);
  if (!sessao) return null;

  const donoConfigurado = Boolean((env.PMIA_DONO_EMAIL || "").trim());

  if (!sessao.uid) return { conta: null, dono: true, veredito: DONO, donoConfigurado };

  const conta = await lerConta(env.PMIA_KV, sessao.uid);
  if (!conta) return null;
  // Senha redefinida depois que esta sessão nasceu: a sessão caiu. Só vale
  // para contas que usaram o "esqueci minha senha" — as outras não têm a marca.
  if (conta.senhaTrocadaEm && (!sessao.iat || sessao.iat < conta.senhaTrocadaEm)) return null;

  const dono = ehDono(conta, env);
  return {
    conta: semSegredos(conta),
    dono,
    veredito: dono ? DONO : avaliarConta(conta),
    donoConfigurado,
  };
}

/** O id da conta cujos dados esta requisição pode ler e escrever. */
export function contaDaIdentidade(identidade: Identidade | null): string | null {
  return identidade?.conta?.id ?? null;
}

/**
 * O KV que esta requisição pode enxergar.
 *
 * É a única linha que separa o dado de um cliente do dado do outro em cada
 * rota. Fora do regime de contas — e na sessão do dono por APP_PASSWORD, que
 * não pertence a conta nenhuma — devolve o KV inteiro, que é como o aplicativo
 * sempre funcionou.
 *
 * A conta do dono herda as chaves globais antigas: os dados dele não podem
 * sumir quando a conta passar a existir. Nenhuma outra conta herda nada, senão
 * um cliente novo abriria o aplicativo enxergando as chaves de API do dono.
 */
export function kvDoPedido(env: AcessoEnv, identidade: Identidade | null): KVDoAcesso | undefined {
  if (!contasHabilitadas(env) || !identidade?.conta) return env.PMIA_KV;
  return kvDaConta(env.PMIA_KV, identidade.conta.id, { herdarGlobais: identidade.dono });
}

