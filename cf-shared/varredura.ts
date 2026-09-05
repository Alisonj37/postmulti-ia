// Trabalho que roda SEM SESSÃO, conta por conta.
//
// O PROBLEMA QUE ISTO RESOLVE:
//
// Quase toda rota descobre de quem é o dado pela sessão de quem pediu. Três não
// têm sessão nenhuma: o webhook do Instagram chega da Meta, e a fila de DMs e o
// vigia de comentários são disparados por um agendador de fora. Não há de quem
// herdar o escopo — e foram justamente estas que ficaram para o fim, porque
// isolá-las não era troca mecânica, era decidir POR QUAL CONTA cada evento
// entra.
//
// A decisão foi a mais simples que funciona: passar por TODAS as contas
// liberadas, uma de cada vez, com o KV de cada uma. Quem tiver regra para
// aquele evento age; quem não tiver, não faz nada. Não existe índice para
// manter em dia, e índice desatualizado é automação que silenciosamente para de
// responder — pior que uma volta a mais.
//
// ===================== SUSPENDER TAMBÉM PARA AS AUTOMAÇÕES =====================
//
// Só contas liberadas entram na varredura. Isso não é otimização: se o cliente
// suspenso continuasse respondendo comentário sozinho, o bloqueio seria só da
// tela — e a automação é justamente a parte que trabalha sem ninguém olhando.
//
// ============================ E FORA DO REGIME DE CONTAS ============================
//
// Devolve uma passada só, com o KV inteiro: é exatamente o que estas rotas
// sempre fizeram, e continuam fazendo na instalação de dono único.

import { avaliarConta, lerConta, listarContas } from "./contas";
import { contasHabilitadas, type AcessoEnv, type KVDoAcesso } from "./acesso";
import { kvDaConta } from "./kvDaConta";

export interface PassadaDaConta {
  /** `null` na instalação de dono único — não há conta, e o KV é o inteiro. */
  contaId: string | null;
  nome?: string;
  kv: KVDoAcesso | undefined;
}

/**
 * As passadas que um trabalho sem sessão precisa fazer.
 *
 * Uma por conta liberada; ou uma só, com o KV inteiro, fora do regime de contas.
 */
export async function passadasPorConta(env: AcessoEnv): Promise<PassadaDaConta[]> {
  if (!contasHabilitadas(env)) return [{ contaId: null, kv: env.PMIA_KV }];

  const contas = await listarContas(env.PMIA_KV);
  const passadas: PassadaDaConta[] = [];
  for (const publica of contas) {
    // A conta é relida porque `avaliarConta` decide por data, e o que a
    // listagem devolve é o retrato de um instante atrás.
    const conta = await lerConta(env.PMIA_KV, publica.id);
    if (!conta || !avaliarConta(conta).liberado) continue;
    passadas.push({ contaId: conta.id, nome: conta.nome, kv: kvDaConta(env.PMIA_KV, conta.id) });
  }
  return passadas;
}

/**
 * Roda o mesmo trabalho em cada conta e junta o que voltou.
 *
 * Um erro numa conta NÃO derruba as outras: são clientes diferentes, e a fila
 * de um não pode ficar parada porque a de outro tem um dado torto.
 */
export async function emCadaConta<T>(
  env: AcessoEnv,
  trabalho: (kv: KVDoAcesso | undefined, passada: PassadaDaConta) => Promise<T>,
): Promise<{ resultados: T[]; erros: { contaId: string | null; erro: string }[] }> {
  const resultados: T[] = [];
  const erros: { contaId: string | null; erro: string }[] = [];

  for (const passada of await passadasPorConta(env)) {
    try {
      resultados.push(await trabalho(passada.kv, passada));
    } catch (e) {
      erros.push({ contaId: passada.contaId, erro: e instanceof Error ? e.message : "erro desconhecido" });
    }
  }
  return { resultados, erros };
}
