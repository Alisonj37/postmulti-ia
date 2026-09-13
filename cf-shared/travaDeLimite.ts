// A trava do limite de plano na porta da web.
//
// ──────────── POR QUE CONTA DEPOIS, E NÃO ANTES ────────────
//
// O limite é conferido ANTES da rota rodar e só é DEBITADO depois que ela deu
// certo. Debitar antes seria cobrar pela tentativa: a publicação que o
// Instagram recusou, o modelo que devolveu erro, a chave de API vencida —
// tudo isso consumiria cota sem entregar nada, e o cliente veria o contador
// subir sem nenhuma peça publicada.
//
// Isso só é possível AQUI. A rota sozinha não sabe se vai dar certo quando
// começa, e o meio-de-caminho é o único lugar que vê a resposta pronta antes
// de devolvê-la.
//
// ──────────── POR QUE O ERRO É 429, E NÃO 403 ────────────
//
// O 403 da trava de acesso quer dizer "esta conta não pode usar o produto".
// Este aqui quer dizer "pode, e já usou o que cabia no mês" — coisa diferente,
// que a tela precisa distinguir para mostrar "mude de plano" em vez de
// "renove". O 429 já tem esse significado e os clientes HTTP o entendem.

import { contasHabilitadas, identificar, kvDoPedido, type AcessoEnv } from "./acesso";
import { avaliarLimite, consumoDaRota, lerUso, somarUso, type Recurso, type VeredictoDeLimite } from "./limitesDoPlano";
import { podeUsar, recadoDeRecursoTrancado, recursoDaRota, type RecursoDoPlano } from "./recursosDoPlano";

export interface RespostaDeLimite {
  limiteAtingido: true;
  recurso: Recurso;
  faixa: string;
  usado: number;
  teto: number | null;
  texto: string;
}

export function respostaDeLimite(recurso: Recurso, veredicto: VeredictoDeLimite): Response {
  const corpo: RespostaDeLimite = {
    limiteAtingido: true,
    recurso,
    faixa: veredicto.faixa,
    usado: veredicto.usado,
    teto: veredicto.teto,
    texto: veredicto.texto || "Limite do plano atingido.",
  };
  return new Response(JSON.stringify({ error: corpo.texto, ...corpo }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/**
 * Roda a rota respeitando o limite do plano.
 *
 * Devolve a resposta da trava quando o mês já acabou para esta conta, e a
 * resposta da própria rota em todo o resto — debitando uma unidade quando ela
 * termina bem.
 */
export function respostaDeRecursoTrancado(recurso: RecursoDoPlano): Response {
  const texto = recadoDeRecursoTrancado(recurso);
  return new Response(JSON.stringify({ error: texto, recursoTrancado: recurso, texto }), {
    status: 403,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export async function comLimiteDoPlano(
  request: Request,
  env: AcessoEnv,
  caminho: string,
  seguir: () => Promise<Response>,
): Promise<Response> {
  const recurso = consumoDaRota(caminho);
  const trancavel = recursoDaRota(caminho);
  // A esmagadora maioria das rotas não gasta nem tranca nada: sai daqui sem
  // ler sessão nem tocar no KV.
  if ((!recurso && !trancavel) || !contasHabilitadas(env)) return seguir();

  const identidade = await identificar(request, env);
  // Sem sessão não há plano a respeitar — e a rota decide o que fazer, como já
  // acontece na trava de acesso.
  if (!identidade?.conta) return seguir();

  // O DONO passa por cima de tudo: ele não tem plano, e trancá-lo seria
  // trancar a pessoa que administra o produto.
  if (!identidade.dono && trancavel && !podeUsar(identidade.conta.plano, trancavel)) {
    return respostaDeRecursoTrancado(trancavel);
  }
  if (!recurso) return seguir();

  const kv = kvDoPedido(env, identidade);
  const veredicto = avaliarLimite(identidade.conta.plano, await lerUso(kv), recurso);
  if (!veredicto.permitido) return respostaDeLimite(recurso, veredicto);

  const resposta = await seguir();
  if (resposta.ok) await somarUso(kv, recurso);
  return resposta;
}
