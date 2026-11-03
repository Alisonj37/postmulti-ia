// Guardião Central de Tokens, Rate Limit por Usuário e por Tipo de Tarefa, e Isolamento Estrito de Provedores.
//
// GARANTIAS DESTE MÓDULO:
// 1. Isolamento estrito de provedor: se o usuário escolheu Gemini, NUNCA cai
//    em fallback silencioso para OpenAI (e vice-versa). Se acabar o crédito ou
//    bater limite, avisa claramente qual provedor parou.
// 2. Orçamento e Cotas de Tokens por Usuário e por Tipo de Tarefa:
//    - Tarefa simples / Chat curto: máx. 700 tokens de saída (~1.800 tokens totais)
//    - Post para redes sociais / Tradução: máx. 800 tokens de saída (~2.200 tokens totais)
//    - Roteiro de vídeo: máx. 900 tokens de saída (~2.600 tokens totais)
//    - Agente MAX (tarefa simples): máx. 800 tokens de saída, máx. 2 passos
//    - Agente MAX (tarefa complexa): máx. 1.400 tokens de saída, máx. 4 passos
//    - Artigo Grande / Completo SEO: orçamento total travado entre 10.000 e 14.000 tokens
// 3. Rate Limiter no Nível de API/Backend:
//    - Monitora e limita o consumo de chamadas e tokens TANTO por usuário (global)
//      QUANTO por tipo de tarefa (por usuário + taskKind), com bloqueio automático
//      após atingir a cota definida antes de tocar na API paga.

import type { KVNamespace } from "./kvStore";

export type TaskComplexityKind =
  | "simple_chat"
  | "social_post"
  | "video_script"
  | "article_outline"
  | "article_section"
  | "long_article"
  | "max_agent_simple"
  | "max_agent_complex";

export interface TaskTokenBudget {
  kind: TaskComplexityKind;
  label: string;
  maxInputChars: number;
  maxSystemChars: number;
  maxOutputTokens: number;
  maxTotalTokens: number;
  maxAgentSteps?: number;
  /** Cota máxima de chamadas por minuto permitida para ESTE tipo de tarefa por usuário. */
  maxCallsPerMinute: number;
  /** Cota máxima de tokens por minuto permitida para ESTE tipo de tarefa por usuário. */
  maxTokensPerMinute: number;
}

export const TASK_TOKEN_BUDGETS: Record<TaskComplexityKind, TaskTokenBudget> = {
  simple_chat: {
    kind: "simple_chat",
    label: "Chat Rápido / Tarefa Simples",
    maxInputChars: 4_000,
    maxSystemChars: 1_800,
    maxOutputTokens: 700,
    maxTotalTokens: 1_800,
    maxCallsPerMinute: 10,
    maxTokensPerMinute: 12_000,
  },
  social_post: {
    kind: "social_post",
    label: "Post para Redes Sociais",
    maxInputChars: 5_000,
    maxSystemChars: 1_600,
    maxOutputTokens: 800,
    maxTotalTokens: 2_200,
    maxCallsPerMinute: 8,
    maxTokensPerMinute: 14_000,
  },
  video_script: {
    kind: "video_script",
    label: "Roteiro de Vídeo",
    maxInputChars: 6_000,
    maxSystemChars: 1_800,
    maxOutputTokens: 900,
    maxTotalTokens: 2_600,
    maxCallsPerMinute: 6,
    maxTokensPerMinute: 14_000,
  },
  article_outline: {
    kind: "article_outline",
    label: "Pauta de Artigo SEO",
    maxInputChars: 12_000,
    maxSystemChars: 2_200,
    maxOutputTokens: 1_400,
    maxTotalTokens: 4_800,
    maxCallsPerMinute: 4,
    maxTokensPerMinute: 14_000,
  },
  article_section: {
    kind: "article_section",
    label: "Seção de Artigo SEO",
    maxInputChars: 6_000,
    maxSystemChars: 1_600,
    maxOutputTokens: 1_050,
    maxTotalTokens: 2_600,
    maxCallsPerMinute: 10,
    maxTokensPerMinute: 22_000,
  },
  long_article: {
    kind: "long_article",
    label: "Artigo Grande / Completo (10k–14k tokens)",
    maxInputChars: 24_000,
    maxSystemChars: 2_400,
    maxOutputTokens: 4_000,
    maxTotalTokens: 13_500,
    maxCallsPerMinute: 2,
    maxTokensPerMinute: 14_000,
  },
  max_agent_simple: {
    kind: "max_agent_simple",
    label: "Agente MAX — Tarefa Simples",
    maxInputChars: 8_000,
    maxSystemChars: 2_000,
    maxOutputTokens: 800,
    maxTotalTokens: 3_000,
    maxAgentSteps: 2,
    maxCallsPerMinute: 8,
    maxTokensPerMinute: 16_000,
  },
  max_agent_complex: {
    kind: "max_agent_complex",
    label: "Agente MAX — Tarefa Completa",
    maxInputChars: 18_000,
    maxSystemChars: 4_200,
    maxOutputTokens: 1_400,
    maxTotalTokens: 6_500,
    maxAgentSteps: 4,
    maxCallsPerMinute: 5,
    maxTokensPerMinute: 24_000,
  },
};

/** Estima tokens a partir do número de caracteres (~4 caracteres por token). */
export function estimateTokensFromChars(chars: number): number {
  return Math.max(1, Math.ceil(chars / 4));
}

/** Detecta automaticamente o tipo de tarefa para aplicar o teto de tokens correto. */
export function detectTaskKind(
  paramsOrPrompt:
    | {
        stage?: string;
        promptLength: number;
        requestedMaxTokens?: number;
        promptText?: string;
        systemPrompt?: string;
      }
    | string,
  systemPrompt?: string,
  requestedMaxTokens?: number,
): TaskComplexityKind {
  if (typeof paramsOrPrompt === "string") {
    const combined = `${paramsOrPrompt} ${systemPrompt || ""}`;
    if (/SECOES:|RESPOSTA_RAPIDA:|IMAGEM_PROMPT:/i.test(combined)) return "article_outline";
    if (/<h2>|se[çc][ãa]o\s+\d+/i.test(combined) && (requestedMaxTokens || 0) >= 900) return "article_section";
    if ((requestedMaxTokens || 0) >= 2400) return "long_article";
    if (/roteiro|narra[çc][ãa]o|locu[çc][ãa]o|script|sc[eè]nario|guion|senaryo/i.test(combined)) return "video_script";
    if (/instagram|linkedin|tiktok|facebook|post|legenda|hashtag|pòs|publicaci[óo]n/i.test(combined)) return "social_post";
    return "simple_chat";
  }

  const params = paramsOrPrompt;
  if (params.stage === "outline") return "article_outline";
  if (params.stage === "section") return "article_section";
  if (params.stage === "article") return "long_article";
  if (params.stage === "social") return "social_post";
  if (params.promptText) {
    const detectedFromText = detectTaskKind(params.promptText, params.systemPrompt, params.requestedMaxTokens);
    if (detectedFromText !== "simple_chat") return detectedFromText;
  }
  if ((params.requestedMaxTokens || 0) >= 2400) return "long_article";
  if (params.promptLength <= 1800 && (params.requestedMaxTokens || 0) <= 800) return "simple_chat";
  return "social_post";
}

/** Corta o prompt de entrada e o maxTokens de saída para nunca ultrapassar o orçamento da tarefa. */
export function enforceTaskBudget(
  prompt: string,
  requestedMaxTokens: number | undefined,
  kind: TaskComplexityKind,
): { prompt: string; maxTokens: number; budget: TaskTokenBudget; estimatedInputTokens: number } {
  const budget = TASK_TOKEN_BUDGETS[kind];
  const trimmedPrompt =
    prompt.length > budget.maxInputChars
      ? `${prompt.slice(0, budget.maxInputChars)}\n[...texto truncado pelo guardião de economia de tokens...]`
      : prompt;
  const estimatedInputTokens = estimateTokensFromChars(trimmedPrompt.length);
  const remainingForOutput = Math.max(256, budget.maxTotalTokens - estimatedInputTokens);
  const effectiveMaxTokens = Math.min(
    Math.max(128, Number(requestedMaxTokens) || budget.maxOutputTokens),
    budget.maxOutputTokens,
    remainingForOutput,
  );
  return {
    prompt: trimmedPrompt,
    maxTokens: effectiveMaxTokens,
    budget,
    estimatedInputTokens,
  };
}

/** Classifica se o pedido no Agente MAX é uma tarefa simples (1-2 passos, prompt enxuto) ou complexa. */
export function isSimpleMaxTask(userMessage: string): boolean {
  const text = (userMessage || "").trim().toLowerCase();
  if (text.length > 380) return false;
  // Tarefas que exigem múltiplos passos (vídeo completo, artigo longo, análise completa de múltiplos sites, carrossel)
  if (
    /\b(v[ií]deo|videyo|60s|30s|15s|hyperframes|motion|seedream|carrossel|carousel|artigo|article|art[ií]culo|atik|review completo|analis[ea]r?\s+(meus\s+)?sites|todos\s+os\s+sites|v[aá]rias\s+imagens)\b/i.test(
      text,
    )
  ) {
    return false;
  }
  return true;
}

export const RATE_WINDOW_MS = 60_000; // 1 minuto
export const MAX_CALLS_PER_MINUTE = 12;
export const MAX_REQUESTS_PER_MINUTE = MAX_CALLS_PER_MINUTE;
export const MAX_TOKENS_PER_MINUTE = 28_000;

export interface MinuteQuotaState {
  windowStart: number;
  calls: number;
  tokens: number;
  blockedUntil?: number;
}

export interface TokenQuotaCheckResult {
  allowed: boolean;
  reason?: string;
  code?: "USER_RATE_LIMIT" | "USER_TOKEN_QUOTA" | "TASK_RATE_LIMIT" | "TASK_TOKEN_QUOTA";
  userId: string;
  vendor?: string;
  taskKind?: TaskComplexityKind;
  retryAfterSeconds?: number;
  usedCalls?: number;
  maxCalls?: number;
  usedTokens?: number;
  maxTokens?: number;
  remainingTokens?: number;
}

function isTaskKind(val: unknown): val is TaskComplexityKind {
  return typeof val === "string" && val in TASK_TOKEN_BUDGETS;
}

/**
 * Rate Limiter de Backend por Usuário e por Tipo de Tarefa.
 *
 * Monitora e limita o consumo de chamadas e tokens em duas camadas simultâneas:
 * 1. Cota Global do Usuário + Provedor (`MAX_CALLS_PER_MINUTE` / `MAX_TOKENS_PER_MINUTE`)
 * 2. Cota Específica do Tipo de Tarefa (`budget.maxCallsPerMinute` / `budget.maxTokensPerMinute`)
 *
 * Quando qualquer limite é atingido, aplica bloqueio automático (`blockedUntil`)
 * até o fim da janela de 60 segundos e retorna detalhes estruturados do bloqueio.
 */
export async function checkAndRecordTokenQuota(
  kv: KVNamespace | undefined,
  scopeOrUserId: string,
  tokensOrVendor: number | string,
  maybeTokens?: number,
  nowOrTaskKind?: number | TaskComplexityKind,
  maybeNowMs?: number,
): Promise<TokenQuotaCheckResult> {
  const userId = (scopeOrUserId || "default").trim() || "default";
  const vendor = typeof tokensOrVendor === "string" ? tokensOrVendor.trim() : undefined;
  const estimatedTokens = Math.max(
    100,
    typeof tokensOrVendor === "number" ? tokensOrVendor : Number(maybeTokens) || 1000,
  );
  const taskKind: TaskComplexityKind | undefined = isTaskKind(nowOrTaskKind) ? nowOrTaskKind : undefined;
  const now =
    typeof nowOrTaskKind === "number"
      ? nowOrTaskKind
      : typeof maybeNowMs === "number"
        ? maybeNowMs
        : Date.now();

  if (!kv) {
    return {
      allowed: true,
      userId,
      vendor,
      taskKind,
      remainingTokens: MAX_TOKENS_PER_MINUTE,
    };
  }

  const vendorSuffix = vendor ? `:${vendor}` : "";
  const userKey = `pmia_token_guard_v1:${userId}${vendorSuffix}`;
  const taskKey = taskKind ? `pmia_task_guard_v1:${userId}:${taskKind}` : null;

  try {
    // 1. Lê estado da cota global do usuário
    const rawUser = await kv.get(userKey);
    let userState: MinuteQuotaState = { windowStart: now, calls: 0, tokens: 0 };
    if (rawUser) {
      const parsed = JSON.parse(rawUser) as MinuteQuotaState;
      if (parsed && typeof parsed.windowStart === "number" && now - parsed.windowStart < RATE_WINDOW_MS) {
        userState = parsed;
      }
    }

    if (userState.blockedUntil && now < userState.blockedUntil) {
      const waitSec = Math.max(5, Math.ceil((userState.blockedUntil - now) / 1000));
      return {
        allowed: false,
        code: "USER_TOKEN_QUOTA",
        userId,
        vendor,
        taskKind,
        retryAfterSeconds: waitSec,
        usedCalls: userState.calls,
        maxCalls: MAX_CALLS_PER_MINUTE,
        usedTokens: userState.tokens,
        maxTokens: MAX_TOKENS_PER_MINUTE,
        remainingTokens: Math.max(0, MAX_TOKENS_PER_MINUTE - userState.tokens),
        reason: `Bloqueio Automático de Segurança: limite da conta atingido (${userState.calls}/${MAX_CALLS_PER_MINUTE} chamadas ou ${userState.tokens.toLocaleString("pt-BR")}/${MAX_TOKENS_PER_MINUTE.toLocaleString("pt-BR")} tokens/min). Aguarde ${waitSec}s.`,
      };
    }

    if (userState.calls + 1 > MAX_CALLS_PER_MINUTE) {
      const blockedUntil = userState.windowStart + RATE_WINDOW_MS;
      userState.blockedUntil = blockedUntil;
      await kv.put(userKey, JSON.stringify(userState), { expirationTtl: 120 });
      const waitSec = Math.max(5, Math.ceil((blockedUntil - now) / 1000));
      return {
        allowed: false,
        code: "USER_RATE_LIMIT",
        userId,
        vendor,
        taskKind,
        retryAfterSeconds: waitSec,
        usedCalls: userState.calls,
        maxCalls: MAX_CALLS_PER_MINUTE,
        usedTokens: userState.tokens,
        maxTokens: MAX_TOKENS_PER_MINUTE,
        remainingTokens: Math.max(0, MAX_TOKENS_PER_MINUTE - userState.tokens),
        reason: `Proteção de Créditos Ativada: limite de segurança atingido (${MAX_CALLS_PER_MINUTE} chamadas por minuto). Aguarde ${waitSec}s antes de enviar nova tarefa.`,
      };
    }

    if (userState.tokens + estimatedTokens > MAX_TOKENS_PER_MINUTE) {
      const blockedUntil = userState.windowStart + RATE_WINDOW_MS;
      userState.blockedUntil = blockedUntil;
      await kv.put(userKey, JSON.stringify(userState), { expirationTtl: 120 });
      const waitSec = Math.max(5, Math.ceil((blockedUntil - now) / 1000));
      return {
        allowed: false,
        code: "USER_TOKEN_QUOTA",
        userId,
        vendor,
        taskKind,
        retryAfterSeconds: waitSec,
        usedCalls: userState.calls,
        maxCalls: MAX_CALLS_PER_MINUTE,
        usedTokens: userState.tokens,
        maxTokens: MAX_TOKENS_PER_MINUTE,
        remainingTokens: Math.max(0, MAX_TOKENS_PER_MINUTE - userState.tokens),
        reason: `Proteção de Quota de Tokens Ativada: orçamento de segurança de ${MAX_TOKENS_PER_MINUTE.toLocaleString("pt-BR")} tokens por minuto atingido para proteger seu saldo. Aguarde ${waitSec}s.`,
      };
    }

    // 2. Verifica e limita o consumo por TIPO DE TAREFA (taskKind) do usuário
    let taskState: MinuteQuotaState = { windowStart: now, calls: 0, tokens: 0 };
    if (taskKind && taskKey) {
      const taskBudget = TASK_TOKEN_BUDGETS[taskKind];
      const rawTask = await kv.get(taskKey);
      if (rawTask) {
        const parsedTask = JSON.parse(rawTask) as MinuteQuotaState;
        if (
          parsedTask &&
          typeof parsedTask.windowStart === "number" &&
          now - parsedTask.windowStart < RATE_WINDOW_MS
        ) {
          taskState = parsedTask;
        }
      }

      if (taskState.blockedUntil && now < taskState.blockedUntil) {
        const waitSec = Math.max(5, Math.ceil((taskState.blockedUntil - now) / 1000));
        return {
          allowed: false,
          code: "TASK_TOKEN_QUOTA",
          userId,
          vendor,
          taskKind,
          retryAfterSeconds: waitSec,
          usedCalls: taskState.calls,
          maxCalls: taskBudget.maxCallsPerMinute,
          usedTokens: taskState.tokens,
          maxTokens: taskBudget.maxTokensPerMinute,
          remainingTokens: Math.max(0, taskBudget.maxTokensPerMinute - taskState.tokens),
          reason: `Cota da tarefa "${taskBudget.label}" atingida neste minuto (${taskState.tokens.toLocaleString("pt-BR")}/${taskBudget.maxTokensPerMinute.toLocaleString("pt-BR")} tokens). Bloqueio automático ativo por ${waitSec}s para proteger seus créditos.`,
        };
      }

      if (taskState.calls + 1 > taskBudget.maxCallsPerMinute) {
        const blockedUntil = taskState.windowStart + RATE_WINDOW_MS;
        taskState.blockedUntil = blockedUntil;
        await kv.put(taskKey, JSON.stringify(taskState), { expirationTtl: 120 });
        const waitSec = Math.max(5, Math.ceil((blockedUntil - now) / 1000));
        return {
          allowed: false,
          code: "TASK_RATE_LIMIT",
          userId,
          vendor,
          taskKind,
          retryAfterSeconds: waitSec,
          usedCalls: taskState.calls,
          maxCalls: taskBudget.maxCallsPerMinute,
          usedTokens: taskState.tokens,
          maxTokens: taskBudget.maxTokensPerMinute,
          remainingTokens: Math.max(0, taskBudget.maxTokensPerMinute - taskState.tokens),
          reason: `Limite de segurança para "${taskBudget.label}" atingido (${taskBudget.maxCallsPerMinute} execuções/minuto). Aguarde ${waitSec}s.`,
        };
      }

      if (taskState.tokens + estimatedTokens > taskBudget.maxTokensPerMinute) {
        const blockedUntil = taskState.windowStart + RATE_WINDOW_MS;
        taskState.blockedUntil = blockedUntil;
        await kv.put(taskKey, JSON.stringify(taskState), { expirationTtl: 120 });
        const waitSec = Math.max(5, Math.ceil((blockedUntil - now) / 1000));
        return {
          allowed: false,
          code: "TASK_TOKEN_QUOTA",
          userId,
          vendor,
          taskKind,
          retryAfterSeconds: waitSec,
          usedCalls: taskState.calls,
          maxCalls: taskBudget.maxCallsPerMinute,
          usedTokens: taskState.tokens,
          maxTokens: taskBudget.maxTokensPerMinute,
          remainingTokens: Math.max(0, taskBudget.maxTokensPerMinute - taskState.tokens),
          reason: `Orçamento de tokens da tarefa "${taskBudget.label}" atingido (${taskBudget.maxTokensPerMinute.toLocaleString("pt-BR")} tokens/min). Bloqueio automático ativado por ${waitSec}s para proteger seus créditos.`,
        };
      }

      taskState.calls += 1;
      taskState.tokens += estimatedTokens;
      await kv.put(taskKey, JSON.stringify(taskState), { expirationTtl: 120 });
    }

    // 3. Registra consumo na cota global do usuário
    userState.calls += 1;
    userState.tokens += estimatedTokens;
    await kv.put(userKey, JSON.stringify(userState), { expirationTtl: 120 });

    return {
      allowed: true,
      userId,
      vendor,
      taskKind,
      usedCalls: userState.calls,
      maxCalls: MAX_CALLS_PER_MINUTE,
      usedTokens: userState.tokens,
      maxTokens: MAX_TOKENS_PER_MINUTE,
      remainingTokens: Math.max(0, MAX_TOKENS_PER_MINUTE - userState.tokens),
    };
  } catch {
    return {
      allowed: true,
      userId,
      vendor,
      taskKind,
    };
  }
}

/** Constrói cabeçalhos HTTP de telemetria de Rate Limit para respostas da API. */
export function buildRateLimitHeaders(quota: TokenQuotaCheckResult, taskKind?: TaskComplexityKind): Record<string, string> {
  const headers: Record<string, string> = {};
  if (taskKind || quota.taskKind) {
    headers["X-RateLimit-Task"] = String(taskKind || quota.taskKind);
  }
  if (typeof quota.maxTokens === "number") {
    headers["X-RateLimit-Limit-Tokens"] = String(quota.maxTokens);
  }
  if (typeof quota.remainingTokens === "number") {
    headers["X-RateLimit-Remaining-Tokens"] = String(quota.remainingTokens);
  }
  if (!quota.allowed && typeof quota.retryAfterSeconds === "number") {
    headers["Retry-After"] = String(quota.retryAfterSeconds);
  }
  return headers;
}

/** Formata mensagem clara quando o provedor escolhido pelo usuário fica sem créditos ou bate limite, SEM trocar de provedor escondido. */
export function formatStrictProviderError(
  vendor: "openai" | "gemini" | "openrouter",
  status: number,
  rawBody: string,
): string {
  const label =
    vendor === "gemini"
      ? "Google Gemini"
      : vendor === "openrouter"
        ? "OpenRouter"
        : "ChatGPT (OpenAI)";

  if (status === 401 || status === 403) {
    return `A chave do provedor escolhido (${label}) é inválida ou foi recusada (HTTP ${status}). Verifique sua chave em Configurações → Central de APIs. Nenhum outro provedor foi acionado para proteger seus créditos.`;
  }
  if (status === 402 || /insufficient_quota|billing|credit|quota|resource_exhausted/i.test(rawBody)) {
    return `Os créditos ou a cota do provedor escolhido (${label}) acabaram. Recarregue seu saldo no ${label} ou troque manualmente de provedor no seletor. O aplicativo NÃO usou outro provedor automaticamente para proteger seus créditos.`;
  }
  if (status === 429) {
    return `O provedor escolhido (${label}) atingiu o limite de requisições/tokens por minuto (Rate Limit 429). Aguarde alguns segundos e tente novamente, ou mude manualmente de provedor. O aplicativo NÃO usou outro provedor automaticamente.`;
  }
  return `O provedor escolhido (${label}) retornou erro HTTP ${status}: ${rawBody.slice(0, 200)}. Nenhum fallback automático foi executado para não consumir créditos de outra conta.`;
}
