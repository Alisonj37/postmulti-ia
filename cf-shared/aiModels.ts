// Qual modelo o servidor (MCP e automações) tem permissão de usar.
//
// POR QUE ISTO EXISTE:
//
// O custo por token varia dez vezes entre os modelos da mesma família, e quem
// paga a conta é o dono do aplicativo — não quem escreveu o código nem a IA
// que chamou a ferramenta. Um padrão caro escolhido aqui vira gasto que ele
// não autorizou e só descobre na fatura.
//
// A regra, então, é explícita: o servidor usa o modelo BARATO por padrão, e
// só usa um caro quando o dono escreveu o nome dele nas configurações. Essa
// escrita É a permissão.
//
// E, principalmente: NUNCA escalar sozinho. Se o modelo barato falhar, a
// resposta certa é reportar a falha, não tentar de novo num modelo dez vezes
// mais caro — "deu erro" custa zero, "deu erro e gastou dez vezes mais" é o
// pior resultado possível.

/** O padrão do servidor: o mais barato da família. */
export const DEFAULT_SERVER_MODEL = "gpt-5.6-luna";

/**
 * Modelos que custam significativamente mais que o padrão.
 *
 * Preço por 1M de tokens (agosto/2026): Luna $0,20 entrada / $1,20 saída;
 * Terra $2 / $12 (10x); Sol $5 / mais ainda. A lista existe para o aplicativo
 * conseguir DIZER que vai gastar mais, em vez de só gastar.
 */
export const PREMIUM_MODELS = [
  "gpt-5.6-sol",
  "gpt-5.6-terra",
  "gpt-5.5",
  "gpt-5.5-pro",
  "gpt-5.4",
] as const;

export function isPremiumModel(model: string): boolean {
  const id = model.trim().toLowerCase().replace(/^openai\//, "");
  return (PREMIUM_MODELS as readonly string[]).includes(id);
}

export interface ServerModelChoice {
  /** O modelo a usar de fato. */
  model: string;
  /** Verdadeiro quando o dono escolheu explicitamente um modelo caro. */
  premium: boolean;
  /** Texto para a resposta da ferramenta, quando há custo extra a declarar. */
  notice?: string;
}

/**
 * Resolve o modelo do servidor a partir do que o dono configurou.
 *
 * Vazio ou desconhecido cai no padrão barato — inclusive quando alguém digita
 * errado. Um nome com erro de digitação virando "usa o mais caro" seria
 * exatamente o acidente que este módulo existe para evitar.
 */
export function resolveServerModel(configured: string | null | undefined): ServerModelChoice {
  const escolhido = (configured || "").trim();
  if (!escolhido) return { model: DEFAULT_SERVER_MODEL, premium: false };

  if (isPremiumModel(escolhido)) {
    return {
      model: escolhido,
      premium: true,
      notice:
        `Este servidor está configurado para usar "${escolhido}", que custa cerca de 10x mais por token que o ` +
        `${DEFAULT_SERVER_MODEL}. Para voltar ao barato, apague o campo "Modelo da IA no servidor" em Configurações.`,
    };
  }

  // Não é premium e não é o padrão: um modelo barato qualquer que o dono
  // escolheu (outro fornecedor, versão nova). Respeita sem alarde.
  return { model: escolhido, premium: false };
}

/**
 * O id do mesmo modelo no OpenRouter.
 *
 * O OpenRouter tinha "openrouter/auto" aqui, que escolhe o modelo sozinho — e
 * pode escolher um caro. Roteamento automático é conveniência que o dono não
 * pediu e não consegue prever no extrato, então o id vai explícito.
 */
export function openRouterIdFor(model: string): string {
  const id = model.trim();
  return id.includes("/") ? id : `openai/${id}`;
}
