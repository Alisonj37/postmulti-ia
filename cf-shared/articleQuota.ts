// Teto de gasto na geração de artigo.
//
// POR QUE ISTO EXISTE:
//
// Gerar artigo custa dinheiro por chamada, e o custo é invisível até a fatura
// chegar. Um artigo "completo" faz 9 chamadas, e cada uma pode consumir todo o
// orçamento de saída — num modelo de raciocínio, a maior parte disso são
// tokens de raciocínio que ninguém vê, cobrados como saída. Sem teto, um dia
// de testes vira uma conta que só aparece depois.
//
// São DOIS limites, porque protegem de coisas diferentes:
//
// • Artigos por dia — protege do uso repetido (gerar dez vezes para "ver como
//   fica"). É o que impede a surpresa no fim do mês.
// • Tokens por artigo — protege do artigo individual descontrolado, que é o
//   caso do modelo de raciocínio gastando o orçamento inteiro em raciocínio.
//
// O teto é do DIA em UTC, não uma janela deslizante: é o mesmo recorte que o
// painel de faturamento usa, então o número aqui bate com o de lá.

export interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

/** Artigos por dia, quando o dono não configurou nada. */
export const DEFAULT_DAILY_ARTICLES = 10;

/**
 * Teto de tokens de SAÍDA por artigo.
 *
 * Dimensionado para o "completo" (9 chamadas): com o orçamento por chamada já
 * ajustado ao tamanho da seção, um artigo inteiro fica bem abaixo disto — o
 * teto existe para o caso patológico, não para o normal.
 */
export const DEFAULT_MAX_TOKENS_PER_ARTICLE = 24000;

export interface QuotaState {
  /** Artigos gerados hoje. */
  articles: number;
  /** Tokens de saída estimados, gastos hoje. */
  tokens: number;
}

export function quotaKeyFor(date = new Date()): string {
  return `article_quota:${date.toISOString().slice(0, 10)}`;
}

/** Segundos até a virada do dia em UTC — é quando o teto zera. */
export function secondsUntilReset(date = new Date()): number {
  const amanha = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
  return Math.max(60, Math.ceil((amanha - date.getTime()) / 1000));
}

export async function readQuota(kv: KVNamespace | undefined, date = new Date()): Promise<QuotaState> {
  if (!kv) return { articles: 0, tokens: 0 };
  const raw = await kv.get(quotaKeyFor(date)).catch(() => null);
  if (!raw) return { articles: 0, tokens: 0 };
  try {
    const p = JSON.parse(raw) as Partial<QuotaState>;
    return { articles: Number(p.articles) || 0, tokens: Number(p.tokens) || 0 };
  } catch {
    return { articles: 0, tokens: 0 };
  }
}

export interface QuotaCheck {
  allowed: boolean;
  used: number;
  limit: number;
  /** Mensagem pronta, dizendo quanto falta para zerar. */
  message?: string;
}

/**
 * O artigo pode ser gerado agora?
 *
 * Sem KV configurado, libera: travar a geração porque o armazenamento não está
 * ligado seria pior do que o gasto que o teto evita — e é o mesmo critério de
 * "falha aberta" que o resto da autenticação já usa.
 */
export function checkDailyQuota(state: QuotaState, limit: number, date = new Date()): QuotaCheck {
  if (limit <= 0) return { allowed: true, used: state.articles, limit };
  if (state.articles < limit) return { allowed: true, used: state.articles, limit };

  const horas = Math.round(secondsUntilReset(date) / 3600);
  return {
    allowed: false,
    used: state.articles,
    limit,
    message:
      `Limite diário de ${limit} artigo(s) atingido (${state.articles} hoje). ` +
      `O teto zera em ~${horas}h (meia-noite UTC). ` +
      `Para mudar, ajuste "Artigos por dia" em Configurações — ou use length="curto", que gasta 1 chamada em vez de 5.`,
  };
}

export async function recordArticle(
  kv: KVNamespace | undefined,
  outputTokens: number,
  date = new Date(),
): Promise<QuotaState> {
  const atual = await readQuota(kv, date);
  const proximo: QuotaState = {
    articles: atual.articles + 1,
    tokens: atual.tokens + Math.max(0, Math.round(outputTokens)),
  };
  if (kv) {
    // O registro expira sozinho na virada do dia: sem isso o KV acumularia uma
    // chave por dia para sempre.
    await kv
      .put(quotaKeyFor(date), JSON.stringify(proximo), { expirationTtl: secondsUntilReset(date) })
      .catch(() => {});
  }
  return proximo;
}

/**
 * Orçamento da pauta.
 *
 * A pauta é curta em texto, mas é a chamada que mais exige raciocínio (decidir
 * as seções sem repetir), então não segue a conta por palavras.
 */
export const OUTLINE_MAX_TOKENS = 2500;

/**
 * Orçamento de saída de UMA chamada, dimensionado ao texto pedido.
 *
 * O valor fixo de 4.000 por chamada era o desperdício central: uma seção de
 * 375 palavras precisa de ~800 tokens, e a folga restante não fica sobrando —
 * num modelo de raciocínio ela é consumida como raciocínio invisível e cobrada
 * como saída. Aqui o teto acompanha o pedido, com margem para o HTML e para o
 * raciocínio que a tarefa realmente exige.
 *
 * O piso existe porque abaixo dele o modelo devolve resposta cortada; o teto,
 * porque nenhuma seção legítima passa disso.
 */
export function maxTokensForWords(words: number, floor = 1200, ceiling = 4000): number {
  // ~1,6 token por palavra em português com HTML, e o triplo de margem para o
  // raciocínio — abaixo disso o modelo de raciocínio devolve conteúdo vazio.
  const estimado = Math.ceil(words * 1.6 * 3);
  return Math.min(ceiling, Math.max(floor, estimado));
}
