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
import {
  avaliarLimiteDeIa,
  avaliarLimiteDePosts,
  consumoDaRota,
  lerUso,
  somarIa,
  somarPost,
  type Recurso,
  type Rede,
  type VeredictoDeLimite,
} from "./limitesDoPlano";
import { type KVNamespace as KVDeUso } from "./kvStore";
import { planoEfetivo, podeUsar, recadoDeRecursoTrancado, recursoDaRota, type RecursoDoPlano } from "./recursosDoPlano";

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

  // O plano é lido UMA vez, e `planoEfetivo` é quem sabe do dono. Antes cada
  // trecho daqui decidia sozinho, e a contagem de IA abaixo tinha esquecido —
  // o dono era barrado por um teto que não era dele.
  const plano = planoEfetivo(identidade);

  if (trancavel && !podeUsar(plano, trancavel)) {
    return respostaDeRecursoTrancado(trancavel);
  }
  if (!recurso) return seguir();

  const kv = kvDoPedido(env, identidade);
  // Só a IA é contada AQUI. Publicação é contada pela própria rota, porque só
  // ela sabe o destino: uma chamada de `meta-publish` pode ir para o Instagram,
  // para o Facebook ou para os dois, e o meio-de-caminho teria que ler o corpo
  // da requisição para adivinhar.
  if (recurso !== "ia") return seguir();

  const veredicto = avaliarLimiteDeIa(plano, await lerUso(kv));
  if (!veredicto.permitido) return respostaDeLimite(recurso, veredicto);

  const resposta = await seguir();
  const veioDoCache = resposta.headers.get("X-PMIA-Cache") === "HIT";
  if (resposta.ok && !veioDoCache) await somarIa(kv);
  return resposta;
}

// ─────────────────── O teto de publicação, nas rotas que publicam ───────────────────
//
// Estas duas moram aqui e não no meio-de-caminho porque só a ROTA sabe para
// onde a peça foi: uma chamada de `meta-publish` pode ir para o Instagram, para
// o Facebook ou para os dois, e o meio-de-caminho teria que ler o corpo da
// requisição para adivinhar.
//
// São duas e não uma porque os momentos são diferentes: conferir ANTES de
// publicar, cobrar DEPOIS de dar certo. Cobrar antes cobraria pela tentativa
// que a rede recusou.

/** Cabe publicar nestes destinos? Devolve a recusa pronta, ou `null`. */
export async function recusaDePublicacao(
  kv: KVDeUso | undefined,
  identidade: { conta?: { plano?: string } | null; dono?: boolean } | null,
  redes: Rede[],
): Promise<Response | null> {
  // O dono não tem plano, e sem conta a rota já recusou antes de chegar aqui.
  if (!identidade?.conta || redes.length === 0) return null;

  const plano = planoEfetivo(identidade);
  const uso = await lerUso(kv);
  for (const rede of redes) {
    const veredicto = avaliarLimiteDePosts(plano, uso, rede);
    // A peça que vai para duas redes precisa caber nas DUAS antes de sair:
    // publicar numa e barrar na outra deixaria a publicação pela metade.
    if (!veredicto.permitido) return respostaDeLimite("posts", veredicto);
  }
  return null;
}

/** Cobra os destinos que de fato receberam a peça. */
export async function contarPublicacao(
  kv: KVDeUso | undefined,
  identidade: { conta?: { plano?: string } | null; dono?: boolean } | null,
  redes: Rede[],
): Promise<void> {
  // O dono não gasta cota: `planoEfetivo` devolve "agency" para ele, e a
  // contagem de um plano sem teto não serve para nada.
  if (!identidade?.conta || identidade.dono) return;
  for (const rede of redes) await somarPost(kv, rede);
}
