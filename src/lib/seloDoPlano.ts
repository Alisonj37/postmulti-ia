// O selo do topo: em que plano a conta está, e o quanto já gastou.
//
// POR QUE ISTO EXISTE:
//
// O selo era o texto fixo "Pro · 450 posts", escrito direto no layout. Todo
// cliente via a mesma coisa — inclusive quem estava no gratuito, que lia "Pro"
// e um número de publicações que nunca teve. Um selo que mente é pior que selo
// nenhum: ele faz a pessoa confiar num número inventado até esbarrar na trava.
//
// POR QUE O NÚMERO É DE UMA REDE SÓ:
//
// O teto é POR DESTINO — quinze no Instagram, quinze no Facebook, e assim por
// diante. Somar tudo num número daria "45 de 60", que não corresponde a nenhum
// limite que exista de verdade e esconderia justamente a rede que está para
// estourar.
//
// Então o selo mostra a rede MAIS PRÓXIMA do teto, que é a única informação
// acionável: é ela que vai barrar a próxima publicação.

import type { Rede, UsoDoMes, LimitesDaFaixa } from "../../cf-shared/limitesDoPlano";

export interface SeloDoPlano {
  /** O nome da faixa, já pronto para a tela. */
  faixa: string;
  /** "12/15 no Instagram", ou vazio quando não há teto nem gasto. */
  detalhe: string;
  /** A rede mais próxima do teto chegou nele. */
  estourado: boolean;
}

const NOME_DA_FAIXA: Record<string, string> = {
  free: "Gratuito",
  pro: "Pro",
  agency: "Agency",
};

const NOME_DA_REDE: Record<Rede, string> = {
  instagram: "no Instagram",
  facebook: "no Facebook",
  youtube: "no YouTube",
  tiktok: "no TikTok",
  linkedin: "no LinkedIn",
  wordpress: "no site",
};

/**
 * Monta o selo, ou devolve `null` quando não há o que mostrar.
 *
 * `null` para o dono e para a instalação sem contas: nenhum dos dois tem plano,
 * e inventar um selo para eles seria repetir o defeito que isto veio corrigir.
 */
export function montarSelo(
  limites: LimitesDaFaixa | undefined,
  uso: UsoDoMes | undefined,
  dono: boolean,
): SeloDoPlano | null {
  if (dono || !limites) return null;

  const faixa = NOME_DA_FAIXA[limites.faixa] ?? limites.faixa;
  const teto = limites.posts;
  if (teto === null) return { faixa, detalhe: "", estourado: false };

  // A rede mais próxima do teto. Empate fica com a primeira encontrada — nesse
  // caso as duas dizem a mesma coisa, e qualquer uma serve.
  let pior: { rede: Rede; usado: number } | null = null;
  for (const [rede, usado] of Object.entries(uso?.posts ?? {})) {
    const n = Number(usado) || 0;
    if (n > 0 && (!pior || n > pior.usado)) pior = { rede: rede as Rede, usado: n };
  }

  if (!pior) return { faixa, detalhe: "", estourado: false };
  return {
    faixa,
    detalhe: `${pior.usado}/${teto} ${NOME_DA_REDE[pior.rede] ?? ""}`.trim(),
    estourado: pior.usado >= teto,
  };
}
