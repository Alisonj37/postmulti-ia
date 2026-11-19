// Quanto esta geração vai custar, em dinheiro.
//
// POR QUE ISTO EXISTE AGORA E NÃO EXISTIA ANTES:
//
// hyperframesCusto.ts já previa o TEMPO do render, por medição real. Tempo era
// o que importava enquanto o dono do aplicativo pagava a conta das APIs: o
// cliente esperava, o dono pagava. Com BYO API isso inverteu — quem paga é o
// cliente, com a chave dele, e ele decide sem ver o preço.
//
// ─────────────────────────────────────────────────────────────────────────────
//
// A PARTE DIFÍCIL NÃO É A CONTA. É NÃO MENTIR.
//
// Preço de API muda, e uma tabela fixa envelhece em silêncio. Uma estimativa
// errada é PIOR que estimativa nenhuma: sem número, a pessoa pesquisa; com um
// número errado, ela confia e leva o susto na fatura. Três decisões saem daí:
//
//   1. Cada preço carrega a DATA em que foi conferido, e a tela mostra. Um
//      número de seis meses atrás continua sendo informação — desde que se
//      saiba que ele é de seis meses atrás.
//
//   2. Preço desconhecido é DESCONHECIDO, nunca zero. Um modelo fora da tabela
//      somando R$0 diria ao cliente "isto é de graça", que é o erro mais caro
//      que uma estimativa pode cometer. Ele sai como "não sei estimar", e a
//      tela diz isso com todas as letras.
//
//   3. O valor sai em DÓLAR, que é como os provedores cobram. Converter para
//      real exigiria uma cotação, e uma cotação velha é outra mentira — só que
//      disfarçada de precisão.

/** O que uma unidade custa, e desde quando sabemos disso. */
export interface PrecoUnitario {
  /** Dólares por unidade (uma imagem, ou um segundo de vídeo). */
  usd: number;
  /** AAAA-MM da última conferência na página do provedor. */
  conferidoEm: string;
}

export type UnidadeDeCobranca = "imagem" | "segundoDeVideo" | "milCaracteres";

/**
 * A tabela.
 *
 * Números de tabela pública dos provedores, e por isso mesmo aproximados: a
 * maioria varia por resolução, por região e por volume contratado. Servem para
 * a ordem de grandeza — a diferença entre "centavos" e "alguns dólares" — que é
 * a decisão que a pessoa toma antes de clicar.
 *
 * MANTER ISTO ATUALIZADO É TRABALHO MANUAL, e o campo `conferidoEm` existe
 * justamente para essa dívida ficar visível em vez de esquecida.
 */
export const PRECOS: Record<string, { unidade: UnidadeDeCobranca; preco: PrecoUnitario }> = {
  "byteplus-seedream": { unidade: "imagem", preco: { usd: 0.03, conferidoEm: "2026-09" } },
  "byteplus-seedance": { unidade: "segundoDeVideo", preco: { usd: 0.12, conferidoEm: "2026-09" } },
  "kie-veo": { unidade: "segundoDeVideo", preco: { usd: 0.4, conferidoEm: "2026-09" } },
  "kie-imagem": { unidade: "imagem", preco: { usd: 0.02, conferidoEm: "2026-09" } },
  "openai-tts": { unidade: "milCaracteres", preco: { usd: 0.015, conferidoEm: "2026-09" } },
};

export interface ItemDeGasto {
  /** Chave da tabela PRECOS. Fora dela, o item vira "não sei estimar". */
  servico: string;
  /** Quantas unidades: 4 imagens, 30 segundos de vídeo, 2 mil caracteres. */
  quantidade: number;
  /** Como aparece na tela. */
  rotulo?: string;
}

export interface LinhaDoGasto {
  servico: string;
  rotulo?: string;
  quantidade: number;
  /** Nulo quando o serviço não está na tabela — e a tela precisa dizer isso. */
  usd: number | null;
  conferidoEm?: string;
}

export interface EstimativaDeGasto {
  linhas: LinhaDoGasto[];
  /** Soma do que dá para estimar. */
  totalUsd: number;
  /**
   * Serviços que ficaram de fora da conta por não estarem na tabela.
   *
   * Se esta lista não estiver vazia, o total é um PISO, e não uma previsão —
   * e a tela tem de dizer isso, senão o número engana justamente por parecer
   * completo.
   */
  semPreco: string[];
  /** A conferência mais antiga entre os preços usados. */
  conferidoEm?: string;
}

/**
 * A estimativa.
 *
 * Quantidade inválida (texto, negativo, NaN) conta como ZERO, e não derruba a
 * conta: um número quebrado numa entrada da tela não pode impedir a pessoa de
 * ver o preço do resto.
 */
export function estimarGasto(itens: ItemDeGasto[]): EstimativaDeGasto {
  const linhas: LinhaDoGasto[] = [];
  const semPreco: string[] = [];
  let totalUsd = 0;
  let maisAntigo: string | undefined;

  for (const item of itens) {
    const quantidade = Number.isFinite(item.quantidade) ? Math.max(0, item.quantidade) : 0;
    const tabela = PRECOS[item.servico];

    if (!tabela) {
      // Não estimado é DIFERENTE de zero. Ver o cabeçalho.
      linhas.push({ servico: item.servico, rotulo: item.rotulo, quantidade, usd: null });
      if (!semPreco.includes(item.servico)) semPreco.push(item.servico);
      continue;
    }

    const usd = tabela.preco.usd * quantidade;
    totalUsd += usd;
    linhas.push({
      servico: item.servico,
      rotulo: item.rotulo,
      quantidade,
      usd,
      conferidoEm: tabela.preco.conferidoEm,
    });
    if (!maisAntigo || tabela.preco.conferidoEm < maisAntigo) maisAntigo = tabela.preco.conferidoEm;
  }

  return {
    linhas,
    // Centavos bastam: mostrar seis casas daria ares de precisão que a tabela
    // não tem.
    totalUsd: Math.round(totalUsd * 100) / 100,
    semPreco,
    conferidoEm: maisAntigo,
  };
}

/**
 * O total é uma previsão, ou só um piso?
 *
 * Existe para a tela escolher a palavra certa. "Vai custar US$0,12" e "custa ao
 * menos US$0,12" dizem coisas diferentes, e usar a primeira quando a segunda é
 * verdade é o que faz a pessoa parar de acreditar no número.
 */
export const ehApenasPiso = (estimativa: EstimativaDeGasto): boolean => estimativa.semPreco.length > 0;

/**
 * O gasto passa do teto que a pessoa definiu?
 *
 * Teto ausente ou inválido significa SEM TETO — e não teto zero, que travaria
 * tudo. Um limite que ninguém pediu é pior do que limite nenhum.
 */
export function passaDoTeto(estimativa: EstimativaDeGasto, tetoUsd: number | undefined | null): boolean {
  if (tetoUsd === undefined || tetoUsd === null || !Number.isFinite(tetoUsd) || tetoUsd <= 0) return false;
  return estimativa.totalUsd > tetoUsd;
}

/**
 * Mapeia o ID técnico de um modelo (Kie.ai / BytePlus / OpenAI) para a chave
 * correspondente na tabela PRECOS. Modelos sem correspondência continuam
 * retornando chave desconhecida para nunca mentir US$0.
 */
export function servicoPorModelo(modelId?: string | null): string {
  const m = (modelId || "").toLowerCase();
  if (!m) return "modelo-desconhecido";
  if (m.includes("veo")) return "kie-veo";
  if (m.includes("seedance") || m.includes("kling") || m.includes("talking") || m.includes("lipsync")) {
    return "byteplus-seedance";
  }
  if (m.includes("seedream")) return "byteplus-seedream";
  if (m.includes("nano-banana") || m.includes("flux") || m.includes("gpt-image") || m.includes("ideogram") || m.includes("kie")) {
    return "kie-imagem";
  }
  if (m.includes("tts") || m.includes("openai")) return "openai-tts";
  return m;
}

/** Interpreta um teto digitado pelo usuário ("2.50" ou "2,50"). Inválido/<=0 vira null (sem teto). */
export function parseTetoUsd(raw?: string | number | null): number | null {
  if (raw === undefined || raw === null) return null;
  const num = typeof raw === "number" ? raw : Number(String(raw).trim().replace(",", "."));
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100) / 100;
}
