import { apiFetch } from "@/lib/apiClient";
import { stripMarkdown, PLAIN_TEXT_RULE } from "../../cf-shared/plainText";
import { CHAVE_DO_IDIOMA } from "@/lib/i18n";
import {
  buildDynamicSystemPrompt,
  getActiveAppLanguage,
  normalizeAppLanguage,
  type PromptTaskDomain,
} from "./promptManager";

export type Provider = "openai" | "openrouter" | "gemini";

export interface ProviderQuotaAlertPayload {
  id: string;
  provider: Provider;
  providerLabel: string;
  code: string;
  message: string;
  taskKind?: string;
  retryAfterSeconds?: number;
  timestamp: number;
}

type QuotaAlertListener = (alert: ProviderQuotaAlertPayload | null) => void;
const quotaAlertListeners = new Set<QuotaAlertListener>();
let latestQuotaAlert: ProviderQuotaAlertPayload | null = null;

export function getProviderDisplayLabel(provider: Provider | string): string {
  if (provider === "gemini") return "Google Gemini";
  if (provider === "openrouter") return "OpenRouter";
  return "OpenAI (ChatGPT)";
}

export function emitProviderQuotaAlert(
  partial: Omit<ProviderQuotaAlertPayload, "id" | "timestamp" | "providerLabel"> & {
    providerLabel?: string;
  },
): ProviderQuotaAlertPayload {
  const alert: ProviderQuotaAlertPayload = {
    id: `qa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    provider: partial.provider,
    providerLabel: partial.providerLabel || getProviderDisplayLabel(partial.provider),
    code: partial.code,
    message: partial.message,
    taskKind: partial.taskKind,
    retryAfterSeconds: partial.retryAfterSeconds,
    timestamp: Date.now(),
  };
  latestQuotaAlert = alert;
  quotaAlertListeners.forEach((listener) => {
    try {
      listener(alert);
    } catch {
      // ignore listener errors
    }
  });
  return alert;
}

export function clearProviderQuotaAlert(): void {
  latestQuotaAlert = null;
  quotaAlertListeners.forEach((listener) => {
    try {
      listener(null);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribeProviderQuotaAlert(listener: QuotaAlertListener): () => void {
  quotaAlertListeners.add(listener);
  if (latestQuotaAlert) {
    listener(latestQuotaAlert);
  }
  return () => {
    quotaAlertListeners.delete(listener);
  };
}

/**
 * Inspeciona respostas ou mensagens de erro de rotas de IA e dispara o alerta visual
 * quando a cota/rate-limit ou chave do provedor selecionado tiver se esgotado.
 */
export function notifyProviderErrorIfQuotaRelated(
  errorOrMessage: unknown,
  fallbackProvider: Provider = "gemini",
  status?: number,
  extra?: { code?: string; taskKind?: string; retryAfterSeconds?: number },
): void {
  const msg =
    typeof errorOrMessage === "string"
      ? errorOrMessage
      : errorOrMessage instanceof Error
        ? errorOrMessage.message
        : "";
  if (!msg) return;

  const detectedProvider: Provider =
    /gemini/i.test(msg)
      ? "gemini"
      : /openrouter/i.test(msg)
        ? "openrouter"
        : /openai|chatgpt/i.test(msg)
          ? "openai"
          : fallbackProvider;

  const isQuotaOrLimit =
    status === 429 ||
    status === 402 ||
    status === 400 ||
    extra?.code === "PROVIDER_QUOTA_EXCEEDED" ||
    extra?.code === "PROVIDER_KEY_MISSING" ||
    extra?.code === "RATE_LIMIT_EXCEEDED" ||
    extra?.code === "TASK_TOKEN_QUOTA" ||
    extra?.code === "TASK_RATE_LIMIT" ||
    extra?.code === "USER_TOKEN_QUOTA" ||
    extra?.code === "USER_RATE_LIMIT" ||
    /cota|crédito|credito|quota|rate limit|limite de proteção|nenhum outro provedor foi|chave.*não configurada/i.test(
      msg,
    );

  if (isQuotaOrLimit) {
    emitProviderQuotaAlert({
      provider: detectedProvider,
      code:
        extra?.code ||
        (status === 429 ? "RATE_LIMIT_EXCEEDED" : status === 402 ? "PROVIDER_QUOTA_EXCEEDED" : "PROVIDER_ALERT"),
      message: msg,
      taskKind: extra?.taskKind,
      retryAfterSeconds: extra?.retryAfterSeconds,
    });
  }
}

export type GeminiKeySlot = "1" | "2";

const GEMINI_SLOT_STORAGE_KEY = "pmia_gemini_active_slot";
const geminiSlotListeners = new Set<(slot: GeminiKeySlot) => void>();

export function getActiveGeminiSlot(): GeminiKeySlot {
  try {
    const saved = localStorage.getItem(GEMINI_SLOT_STORAGE_KEY);
    if (saved === "2") return "2";
  } catch {
    // ignore storage errors
  }
  return "1";
}

export async function setActiveGeminiSlot(slot: GeminiKeySlot): Promise<void> {
  const normalized: GeminiKeySlot = slot === "2" ? "2" : "1";
  try {
    localStorage.setItem(GEMINI_SLOT_STORAGE_KEY, normalized);
  } catch {
    // ignore storage errors
  }
  geminiSlotListeners.forEach((listener) => {
    try {
      listener(normalized);
    } catch {
      // ignore listener errors
    }
  });
  try {
    await apiFetch("/api/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "gemini_active_slot", value: normalized }),
    });
  } catch {
    // offline or unauthenticated
  }
}

export function subscribeGeminiSlotChange(listener: (slot: GeminiKeySlot) => void): () => void {
  geminiSlotListeners.add(listener);
  return () => {
    geminiSlotListeners.delete(listener);
  };
}

export interface ModelDef {
  id: string;
  provider: Provider;
  label: string;
  free: boolean;
}

export const AI_MODELS: ModelDef[] = [
  // 1. Google Gemini Direto (usa Chave Gemini 1 ou Gemini 2 da Central de APIs)
  { id: "gemini-3.8-flash", provider: "gemini", label: "Gemini 3.8 Flash — Rápido e Inteligente (Padrão)", free: false },
  { id: "gemini-3.1-flash-lite", provider: "gemini", label: "Gemini 3.1 Flash Lite — Ultra Econômico", free: false },
  { id: "gemini-4-argon", provider: "gemini", label: "Gemini 4 Pro (Argon) — Raciocínio Avançado e Artigos", free: false },
  // 2. OpenAI Direto (usa Chave OpenAI da Central de APIs)
  { id: "gpt-5.6-luna", provider: "openai", label: "GPT-5.6 Luna — Rápido e Econômico (OpenAI)", free: false },
  { id: "gpt-5.6-terra", provider: "openai", label: "GPT-5.6 Terra — Equilibrado (OpenAI)", free: false },
  { id: "gpt-5.6-sol", provider: "openai", label: "GPT-5.6 Sol — Raciocínio Avançado (OpenAI)", free: false },
  // 3. OpenRouter Direto (usa Chave OpenRouter da Central de APIs)
  { id: "openrouter/free", provider: "openrouter", label: "OpenRouter Grátis — Sem Custo", free: true },
  { id: "anthropic/claude-sonnet-5", provider: "openrouter", label: "Claude Sonnet 5 (OpenRouter)", free: false },
  { id: "deepseek/deepseek-v4-pro", provider: "openrouter", label: "DeepSeek V4 Pro (OpenRouter)", free: false },
];

export type PostLanguageCode = "pt-BR" | "fr" | "es" | "ht" | "en" | "it" | "de";

export interface PostLanguageOption {
  code: PostLanguageCode;
  label: string;
  shortLabel: string;
  flag: string;
  promptName: string;
  culturalHint: string;
}

export const POST_LANGUAGES: PostLanguageOption[] = [
  {
    code: "pt-BR",
    label: "Português (Brasil)",
    shortLabel: "PT-BR",
    flag: "🇧🇷",
    promptName: "Português do Brasil (pt-BR)",
    culturalHint: "Escreva em Português do Brasil fluente, natural e envolvente.",
  },
  {
    code: "fr",
    label: "Français (Francês)",
    shortLabel: "FR",
    flag: "🇫🇷",
    promptName: "Français (French)",
    culturalHint: "Écrivez intégralement en français naturel, fluide et engageant, avec des hashtags en français.",
  },
  {
    code: "es",
    label: "Español (Espanhol)",
    shortLabel: "ES",
    flag: "🇪🇸",
    promptName: "Español (Spanish)",
    culturalHint: "Escribe íntegramente en español natural, fluido y persuasivo, con hashtags en español.",
  },
  {
    code: "ht",
    label: "Kreyòl Ayisyen (Crioulo Haitiano)",
    shortLabel: "HT",
    flag: "🇭🇹",
    promptName: "Kreyòl Ayisyen (Haitian Creole)",
    culturalHint:
      "Ekri tout tèks la nan Kreyòl Ayisyen natirèl, klè, otantik e respekte òtograf ofisyèl Kreyòl Ayisyen an (pa melanje ak franse oswa anglè). Mete hashtags an Kreyòl Ayisyen.",
  },
  {
    code: "en",
    label: "English (Inglês)",
    shortLabel: "EN",
    flag: "🇺🇸",
    promptName: "English (US)",
    culturalHint: "Write entirely in natural, idiomatic, high-converting English, including English hashtags.",
  },
  {
    code: "it",
    label: "Italiano",
    shortLabel: "IT",
    flag: "🇮🇹",
    promptName: "Italiano (Italian)",
    culturalHint: "Scrivi interamente in italiano naturale, fluido e coinvolgente, con hashtag in italiano.",
  },
  {
    code: "de",
    label: "Deutsch (Alemão)",
    shortLabel: "DE",
    flag: "🇩🇪",
    promptName: "Deutsch (German)",
    culturalHint: "Schreibe vollständig auf natürlichem, flüssigem Deutsch, inklusive deutscher Hashtags.",
  },
];

const POST_LANG_STORAGE_KEY = "pmia_post_language";

export function getStoredPostLanguage(): PostLanguageCode {
  return getActiveAppLanguage();
}

export function setStoredPostLanguage(lang: PostLanguageCode): void {
  const normalized = normalizeAppLanguage(lang);
  try {
    localStorage.setItem(POST_LANG_STORAGE_KEY, normalized);
    localStorage.setItem(CHAVE_DO_IDIOMA, normalized);
  } catch {
    // ignore storage errors
  }
}

export function getPostLanguageOption(lang?: string): PostLanguageOption {
  const normalized = normalizeAppLanguage(lang);
  return POST_LANGUAGES.find((l) => l.code === normalized) ?? POST_LANGUAGES[0];
}

function buildLanguageRule(lang?: PostLanguageCode): string {
  const opt = getPostLanguageOption(lang);
  return `IDIOMA OBRIGATÓRIO DE SAÍDA: ${opt.promptName}. ${opt.culturalHint} Todo o post, chamadas para ação (CTA) e hashtags DEVEM estar 100% em ${opt.promptName}, mesmo que o pedido ou palavra-chave original esteja em outro idioma.`;
}

const DEFAULT_MAX_TOKENS = 900;

const PLATFORM_HINTS: Record<string, string> = {
  instagram: "Use emojis, hashtags, short punchy sentences. Max ~2200 chars.",
  facebook: "Conversational tone, can be longer. Use emojis moderately.",
  tiktok: "Young, casual language; very short and catchy.",
  linkedin: "Professional tone, insightful, use bullet points.",
  youtube: "Engaging description with keywords and a clear call to action.",
  x: "Concise, max 280 chars. Punchy and shareable.",
  pinterest: "Descriptive, keyword-rich, inspirational tone.",
};

export interface GenerateRawOptions {
  cacheKey?: string;
  cacheTtlSeconds?: number;
  bypassCache?: boolean;
  language?: PostLanguageCode | string;
  systemPrompt?: string;
  taskDomain?: PromptTaskDomain;
  studioMeta?: {
    stage: "outline" | "section" | "article" | "social";
    mode: "article" | "review" | "comparativo";
    topic: string;
    intent: "high" | "low";
    seoAeoApplied: boolean;
    requestedModel: string;
    modelTier: "free" | "economy" | "standard" | "premium";
    fullPromptLengthEstimate?: number;
  };
}

export interface GenerateRawResult {
  content: string;
  model_used: string;
  model_id: string;
  fromCache: boolean;
  latencyMs: number;
}

export function resolveModelDef(modelId: string): ModelDef {
  const clean = (modelId || "").trim();
  const exact = AI_MODELS.find((m) => m.id === clean);
  if (exact) return exact;
  if (/^gemini/i.test(clean)) {
    return {
      id: clean,
      provider: "gemini",
      label: `${clean} (Google Gemini)`,
      free: false,
    };
  }
  if (clean.includes("/")) {
    return {
      id: clean,
      provider: "openrouter",
      label: `${clean} (OpenRouter)`,
      free: clean.endsWith("/free"),
    };
  }
  return AI_MODELS.find((m) => m.provider === "openai" && m.id === clean) ?? AI_MODELS[0];
}

async function callModel(
  modelId: string,
  provider: Provider,
  prompt: string,
  maxTokens: number,
  options?: GenerateRawOptions,
): Promise<{ content: string; fromCache: boolean; latencyMs: number }> {
  const startedAt = Date.now();
  const activeLanguage = normalizeAppLanguage(options?.language || getActiveAppLanguage());
  const taskDomain: PromptTaskDomain =
    options?.taskDomain ||
    (options?.studioMeta?.stage === "social"
      ? "social_post"
      : options?.studioMeta?.stage
        ? "article"
        : "social_post");

  const dynamicSystemPrompt = buildDynamicSystemPrompt({
    task: taskDomain,
    language: activeLanguage,
    baseSystemPrompt: options?.systemPrompt,
  });

  const res = await apiFetch("/api/ai-generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider,
      model: modelId,
      prompt,
      maxTokens,
      temperature: 0.75,
      language: activeLanguage,
      taskDomain,
      systemPrompt: dynamicSystemPrompt,
      ...(provider === "gemini" ? { geminiSlot: getActiveGeminiSlot() } : {}),
      ...(options?.cacheKey ? { cacheKey: options.cacheKey } : {}),
      ...(options?.cacheTtlSeconds ? { cacheTtlSeconds: options.cacheTtlSeconds } : {}),
      ...(options?.bypassCache ? { bypassCache: true } : {}),
      ...(options?.studioMeta ? { studioMeta: options.studioMeta } : {}),
    }),
  });

  const dados = (await res.json().catch(() => ({}))) as {
    content?: string;
    error?: string;
    code?: string;
    provider?: Provider;
    taskKind?: string;
    retryAfterSeconds?: number;
    fromCache?: boolean;
    latencyMs?: number;
  };
  if (!res.ok) {
    const errorMessage = dados.error || `[${provider}/${modelId}] HTTP ${res.status}`;
    notifyProviderErrorIfQuotaRelated(errorMessage, dados.provider || provider, res.status, {
      code: dados.code,
      taskKind: dados.taskKind,
      retryAfterSeconds: dados.retryAfterSeconds,
    });
    throw new Error(errorMessage);
  }
  const fromCache =
    dados.fromCache === true || res.headers.get("X-PMIA-Cache") === "HIT";
  const latencyMs =
    typeof dados.latencyMs === "number" && dados.latencyMs > 0
      ? dados.latencyMs
      : Math.max(5, Date.now() - startedAt);
  return {
    content: (dados.content || "").trim(),
    fromCache,
    latencyMs,
  };
}

async function generateFromPrompt(
  fullPrompt: string,
  modelId: string,
  transform: (text: string) => string = stripMarkdown,
  maxTokens: number = DEFAULT_MAX_TOKENS,
  options?: GenerateRawOptions,
): Promise<GenerateRawResult> {
  const model = resolveModelDef(modelId);

  // ISOLAMENTO ESTRITO DE PROVEDOR:
  // Usa EXCLUSIVAMENTE o provedor escolhido pelo usuário (Gemini, OpenAI ou OpenRouter).
  // NUNCA faz fallback para outro provedor pago se acabar o crédito ou der erro!
  const res = await callModel(model.id, model.provider, fullPrompt, maxTokens, options);
  return {
    content: transform(res.content),
    model_used: model.label,
    model_id: model.id,
    fromCache: res.fromCache,
    latencyMs: res.latencyMs,
  };
}

export async function generateContent(
  prompt: string,
  platform: string,
  modelId: string,
  language?: PostLanguageCode,
): Promise<{ content: string; model_used: string }> {
  const activeLanguage = normalizeAppLanguage(language || getActiveAppLanguage());
  const platformHint = PLATFORM_HINTS[platform.toLowerCase()] ?? "";
  const langRule = buildLanguageRule(activeLanguage);
  const fullPrompt = platformHint
    ? `Criador de post para ${platform}. ${platformHint}\n${langRule}\n${PLAIN_TEXT_RULE}\nPedido: ${prompt.slice(0, 1500)}`
    : `${langRule}\n${PLAIN_TEXT_RULE}\n${prompt.slice(0, 1500)}`;
  return generateFromPrompt(fullPrompt, modelId, stripMarkdown, 850, {
    language: activeLanguage,
    taskDomain: "social_post",
    studioMeta: {
      stage: "social",
      mode: "article",
      topic: prompt.slice(0, 80),
      intent: "low",
      seoAeoApplied: false,
      requestedModel: modelId,
      modelTier: "economy",
    },
  });
}

/**
 * Traduz um post já existente no editor para qualquer idioma suportado
 * preservando o tom, emojis, formatação da plataforma e chamadas para ação.
 */
export async function translatePostContent(
  content: string,
  targetLanguage: PostLanguageCode,
  platform: string,
  modelId: string,
): Promise<{ content: string; model_used: string }> {
  const activeLanguage = normalizeAppLanguage(targetLanguage);
  const opt = getPostLanguageOption(activeLanguage);
  const platformHint = PLATFORM_HINTS[platform.toLowerCase()] ?? "";
  const fullPrompt = [
    `Traduza e adapte este post de ${platform} para ${opt.promptName}.`,
    opt.culturalHint,
    platformHint ? `Formato (${platform}): ${platformHint}` : "",
    "- Mantenha parágrafos, emojis e persuasão; traduza as hashtags.",
    "- Devolva APENAS o post traduzido.",
    PLAIN_TEXT_RULE,
    "",
    content.trim().slice(0, 3000),
  ]
    .filter(Boolean)
    .join("\n");
  return generateFromPrompt(fullPrompt, modelId, stripMarkdown, 850, {
    language: activeLanguage,
    taskDomain: "social_post",
  });
}

/**
 * Geração sem as regras de post de rede social.
 */
export async function generateRaw(
  prompt: string,
  modelId: string,
  /** Orçamento de saída. O Content Studio passa o tamanho da seção que pediu. */
  maxTokens?: number,
  options?: GenerateRawOptions,
): Promise<GenerateRawResult> {
  return generateFromPrompt(prompt, modelId, (t) => t.trim(), maxTokens, options);
}

const GEO_SEO_INSTRUCTIONS = `Escreva um post de rede social otimizado para SEO e mecanismos de resposta (GEO):
- Gancho forte na primeira linha, 3 a 5 pontos objetivos e conclusão com chamada para ação.
- Inclua a palavra-chave com naturalidade e finalize com 3 a 6 hashtags no idioma do post.
- Devolva apenas o post pronto, sem comentários extras.
${PLAIN_TEXT_RULE}`;

/** Generate a full, GEO/SEO-optimized post/article from a keyword or title. */
export async function generateArticlePost(
  keywordOrTitle: string,
  platform: string,
  modelId: string,
  language?: PostLanguageCode,
): Promise<{ content: string; model_used: string }> {
  const activeLanguage = normalizeAppLanguage(language || getActiveAppLanguage());
  const platformHint = PLATFORM_HINTS[platform.toLowerCase()] ?? "";
  const langRule = buildLanguageRule(activeLanguage);
  const fullPrompt = `${GEO_SEO_INSTRUCTIONS}\n\n${langRule}\n\nPlataforma: ${platform}. ${platformHint}\nTema: "${keywordOrTitle.slice(0, 300)}"`;
  return generateFromPrompt(fullPrompt, modelId, stripMarkdown, 900, {
    language: activeLanguage,
    taskDomain: "social_post",
  });
}

const SOURCE_MAX_CHARS = 4000;

export async function generatePostFromSource(
  sourceContent: string,
  platforms: string[],
  modelId: string,
  language?: PostLanguageCode,
): Promise<{ content: string; model_used: string }> {
  const activeLanguage = normalizeAppLanguage(language || getActiveAppLanguage());
  const list = platforms.length > 0 ? platforms : ["Instagram"];
  const platformSection = list
    .map((p) => `${p}${PLATFORM_HINTS[p.toLowerCase()] ? ` — ${PLATFORM_HINTS[p.toLowerCase()]}` : ""}`)
    .join("\n");
  const multiNote =
    list.length > 1
      ? `Este post será publicado em várias redes ao mesmo tempo (${list.join(", ")}). Escreva um único texto que funcione bem em todas elas — se os limites de tamanho divergirem, respeite o mais curto entre as redes escolhidas.`
      : `Plataforma: ${list[0]}.`;
  const trimmed =
    sourceContent.length > SOURCE_MAX_CHARS
      ? `${sourceContent.slice(0, SOURCE_MAX_CHARS)}\n[...conteúdo truncado...]`
      : sourceContent;
  const langRule = buildLanguageRule(activeLanguage);
  const fullPrompt = `${GEO_SEO_INSTRUCTIONS}\n\n${langRule}\n\n${multiNote}\n${platformSection}\n\nVocê recebeu abaixo um material de pesquisa (extraído de uma página ou de uma busca na web). Use-o como base factual, mas reescreva tudo com suas próprias palavras — não copie frases literais, links, menus de navegação ou anúncios que possam ter vindo junto. Produza um post original e completo para a(s) plataforma(s) indicada(s).\n\n--- MATERIAL DE PESQUISA ---\n${trimmed}\n--- FIM DO MATERIAL ---\n\nEscreva o post completo agora.`;
  return generateFromPrompt(fullPrompt, modelId, stripMarkdown, DEFAULT_MAX_TOKENS, {
    language: activeLanguage,
    taskDomain: "social_post",
  });
}
