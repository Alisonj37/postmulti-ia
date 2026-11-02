import { apiFetch } from "@/lib/apiClient";
import { stripMarkdown, PLAIN_TEXT_RULE } from "../../cf-shared/plainText";

/**
 * Os provedores, SEM endereço e SEM nome de chave.
 *
 * Os dois moravam aqui quando o navegador chamava o provedor direto. Saíram
 * junto com a migração para `/api/ai-generate`: endereço e chave são assunto do
 * servidor agora, e deixá-los aqui convidaria a próxima pessoa a chamar direto
 * de novo — que é exatamente o defeito que isto corrigiu.
 */
export type Provider = "openai" | "openrouter" | "gemini";

export interface ModelDef {
  id: string;
  provider: Provider;
  label: string;
  free: boolean;
}

export const AI_MODELS: ModelDef[] = [
  // OpenRouter's own meta-routers — picks the best (or a free) underlying
  // model per request. Kept as default/fallback because these two ids are
  // guaranteed not to be deprecated/renamed as OpenRouter's catalog (300+
  // models, changing weekly) churns — see openrouter.ai/openrouter.
  { id: "openrouter/auto", provider: "openrouter", label: "OpenRouter Auto (escolhe o melhor modelo)", free: false },
  { id: "openrouter/free", provider: "openrouter", label: "OpenRouter Grátis (roteador automático)", free: true },
  { id: "anthropic/claude-sonnet-5", provider: "openrouter", label: "Claude Sonnet 5 (OpenRouter)", free: false },
  { id: "meta-llama/llama-4-maverick", provider: "openrouter", label: "Llama 4 Maverick (OpenRouter)", free: false },
  { id: "deepseek/deepseek-v4-pro", provider: "openrouter", label: "DeepSeek V4 Pro (OpenRouter)", free: false },
  { id: "google/gemini-3.6-flash", provider: "openrouter", label: "Gemini 3.6 Flash (OpenRouter)", free: false },
  // Direct Google Gemini models (uses GEMINI_API_KEY / Central de APIs -> gemini)
  { id: "gemini-2.5-flash", provider: "gemini", label: "Gemini 2.5 Flash — Rápido e Inteligente (Google)", free: false },
  { id: "gemini-2.5-pro", provider: "gemini", label: "Gemini 2.5 Pro — Raciocínio Avançado (Google)", free: false },
  { id: "gemini-3.8-flash", provider: "gemini", label: "Gemini 3.8 Flash — Nova Geração (Google)", free: false },
  // Direct OpenAI models (uses OPENAI_API_KEY / Central de APIs -> openai)
  { id: "gpt-5.6-sol", provider: "openai", label: "GPT-5.6 Sol (OpenAI)", free: false },
  { id: "gpt-5.6-terra", provider: "openai", label: "GPT-5.6 Terra (OpenAI)", free: false },
  { id: "gpt-5.6-luna", provider: "openai", label: "GPT-5.6 Luna (OpenAI)", free: false },
  { id: "gpt-5.5", provider: "openai", label: "GPT-5.5 (OpenAI)", free: false },
  { id: "gpt-5.5-pro", provider: "openai", label: "GPT-5.5 Pro (OpenAI)", free: false },
  { id: "gpt-5.4", provider: "openai", label: "GPT-5.4 (OpenAI)", free: false },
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
  try {
    const saved = localStorage.getItem(POST_LANG_STORAGE_KEY) as PostLanguageCode | null;
    if (saved && POST_LANGUAGES.some((l) => l.code === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return "pt-BR";
}

export function setStoredPostLanguage(lang: PostLanguageCode): void {
  try {
    localStorage.setItem(POST_LANG_STORAGE_KEY, lang);
  } catch {
    // ignore storage errors
  }
}

export function getPostLanguageOption(lang?: string): PostLanguageOption {
  return POST_LANGUAGES.find((l) => l.code === lang) ?? POST_LANGUAGES[0];
}

function buildLanguageRule(lang?: PostLanguageCode): string {
  const opt = getPostLanguageOption(lang);
  return `IDIOMA OBRIGATÓRIO DE SAÍDA: ${opt.promptName}. ${opt.culturalHint} Todo o post, chamadas para ação (CTA) e hashtags DEVEM estar 100% em ${opt.promptName}, mesmo que o pedido ou palavra-chave original esteja em outro idioma.`;
}

/**
 * Para onde cair quando o modelo escolhido falha.
 *
 * Só opções BARATAS, e nesta ordem de propósito: inclui OpenRouter Grátis,
 * Gemini 2.5 Flash e GPT-5.6 Luna para garantir que funcione com qualquer
 * provedor configurado (Google Gemini, OpenAI ou OpenRouter).
 */
const FALLBACK_ORDER = ["openrouter/free", "gemini-2.5-flash", "gpt-5.6-luna"];

/**
 * Orçamento de saída padrão — dimensionado para um post de rede social.
 *
 * Antes eram 4.096 para TUDO, inclusive uma legenda de Instagram. Num modelo
 * de raciocínio a folga não sobra: vira raciocínio invisível, cobrado como
 * saída (que custa várias vezes o preço da entrada). Quem gera texto longo
 * passa o próprio valor.
 */
const DEFAULT_MAX_TOKENS = 1600;

const PLATFORM_HINTS: Record<string, string> = {
  instagram: "Use emojis, hashtags, short punchy sentences. Max ~2200 chars.",
  facebook: "Conversational tone, can be longer. Use emojis moderately.",
  tiktok: "Young, casual language; very short and catchy.",
  linkedin: "Professional tone, insightful, use bullet points.",
  youtube: "Engaging description with keywords and a clear call to action.",
  x: "Concise, max 280 chars. Punchy and shareable.",
  pinterest: "Descriptive, keyword-rich, inspirational tone.",
};

/**
 * Gera texto PELO SERVIDOR, nunca chamando o provedor direto do navegador.
 */
export interface GenerateRawOptions {
  cacheKey?: string;
  cacheTtlSeconds?: number;
  bypassCache?: boolean;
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

async function callModel(
  modelId: string,
  provider: Provider,
  prompt: string,
  maxTokens: number,
  options?: GenerateRawOptions,
): Promise<{ content: string; fromCache: boolean; latencyMs: number }> {
  const startedAt = Date.now();
  const res = await apiFetch("/api/ai-generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider,
      model: modelId,
      prompt,
      maxTokens,
      temperature: 0.8,
      ...(options?.cacheKey ? { cacheKey: options.cacheKey } : {}),
      ...(options?.cacheTtlSeconds ? { cacheTtlSeconds: options.cacheTtlSeconds } : {}),
      ...(options?.bypassCache ? { bypassCache: true } : {}),
      ...(options?.studioMeta ? { studioMeta: options.studioMeta } : {}),
    }),
  });

  const dados = (await res.json().catch(() => ({}))) as {
    content?: string;
    error?: string;
    fromCache?: boolean;
    latencyMs?: number;
  };
  if (!res.ok) {
    throw new Error(dados.error || `[${provider}/${modelId}] HTTP ${res.status}`);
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
  const model = AI_MODELS.find((m) => m.id === modelId) ?? AI_MODELS[0];

  const failures: string[] = [];
  const record = (id: string, err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[aiService] ${id} falhou:`, err);
    failures.push(msg);
  };

  // Try requested model first
  try {
    const res = await callModel(model.id, model.provider, fullPrompt, maxTokens, options);
    return {
      content: transform(res.content),
      model_used: model.label,
      model_id: model.id,
      fromCache: res.fromCache,
      latencyMs: res.latencyMs,
    };
  } catch (err) {
    record(model.id, err);
  }

  // Fallback through configured/free models
  for (const fallbackId of FALLBACK_ORDER) {
    if (fallbackId === model.id) continue;
    const fb = AI_MODELS.find((m) => m.id === fallbackId);
    if (!fb) continue;
    try {
      const res = await callModel(fb.id, fb.provider, fullPrompt, maxTokens, options);
      return {
        content: transform(res.content),
        model_used: `${fb.label} (fallback)`,
        model_id: fb.id,
        fromCache: res.fromCache,
        latencyMs: res.latencyMs,
      };
    } catch (err) {
      record(fb.id, err);
    }
  }

  throw new Error(
    `Todos os modelos de IA falharam:\n${failures.map((f) => `• ${f}`).join("\n")}`
  );
}

export async function generateContent(
  prompt: string,
  platform: string,
  modelId: string,
  language: PostLanguageCode = "pt-BR",
): Promise<{ content: string; model_used: string }> {
  const platformHint = PLATFORM_HINTS[platform.toLowerCase()] ?? "";
  const langRule = buildLanguageRule(language);
  const fullPrompt = platformHint
    ? `You are a social media content creator. Platform: ${platform}. ${platformHint}\n\n${langRule}\n\n${PLAIN_TEXT_RULE}\n\nUser request: ${prompt}`
    : `${langRule}\n\n${PLAIN_TEXT_RULE}\n\n${prompt}`;
  return generateFromPrompt(fullPrompt, modelId);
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
  const opt = getPostLanguageOption(targetLanguage);
  const platformHint = PLATFORM_HINTS[platform.toLowerCase()] ?? "";
  const fullPrompt = [
    `Você é um tradutor nativo e especialista em copywriting para redes sociais (${platform}).`,
    `Traduza e adapte culturalmente o post abaixo para ${opt.promptName}.`,
    opt.culturalHint,
    platformHint ? `Diretriz da plataforma (${platform}): ${platformHint}` : "",
    "Regras obrigatórias:",
    "- Mantenha a estrutura de parágrafos, os emojis, a energia e o poder de persuasão do texto original.",
    "- Traduza também as hashtags no final para termos equivalentes e relevantes no idioma de destino.",
    "- Não adicione explicações, introduções nem aspas em volta. Devolva APENAS o post traduzido pronto para publicar.",
    PLAIN_TEXT_RULE,
    "",
    "TEXTO ORIGINAL:",
    content.trim(),
  ]
    .filter(Boolean)
    .join("\n");
  return generateFromPrompt(fullPrompt, modelId);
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

const GEO_SEO_INSTRUCTIONS = `You are an expert content strategist who writes social media posts optimized simultaneously for:
- Traditional SEO (discoverable by search engines when the post is indexed/shared).
- GEO — Generative Engine Optimization (structured and factual enough to be cited/summarized correctly by AI answer engines like ChatGPT, Gemini and Perplexity).

Rules:
- Structure: a strong hook/headline, a short intro explaining what and why it matters, 3-6 well-organized points (short paragraphs or bullets) that genuinely answer the topic in depth, and a natural closing.
- Naturally weave in the main keyword plus 2-4 closely related semantic terms — never keyword-stuff.
- Prefer clear, factual, scannable writing (short paragraphs, concrete points) — this is what gets extracted and quoted by AI answer engines.
- Match the tone, length and formatting conventions of the target platform below.
- Always end the post with 3 to 8 relevant hashtags (in the same language as the post), regardless of platform.
- Do not add generic disclaimers, meta-commentary about the post, or markdown code fences. Output only the finished post.
${PLAIN_TEXT_RULE}`;

/** Generate a full, GEO/SEO-optimized post/article from a keyword or title. */
export async function generateArticlePost(
  keywordOrTitle: string,
  platform: string,
  modelId: string,
  language: PostLanguageCode = "pt-BR",
): Promise<{ content: string; model_used: string }> {
  const platformHint = PLATFORM_HINTS[platform.toLowerCase()] ?? "";
  const langRule = buildLanguageRule(language);
  const fullPrompt = `${GEO_SEO_INSTRUCTIONS}\n\n${langRule}\n\nPlataforma: ${platform}. ${platformHint}\n\nPalavra-chave ou título: "${keywordOrTitle}"\n\nEscreva o post completo agora.`;
  return generateFromPrompt(fullPrompt, modelId);
}

// Keep the prompt affordable — a full scraped article/page can be huge.
const SOURCE_MAX_CHARS = 9000;

/** Generate a platform-ready post using scraped/researched content (from the Central de Scraping) as source material — rewritten, not copied verbatim. Accepts one or several target platforms at once. */
export async function generatePostFromSource(
  sourceContent: string,
  platforms: string[],
  modelId: string,
  language: PostLanguageCode = "pt-BR",
): Promise<{ content: string; model_used: string }> {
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
  const langRule = buildLanguageRule(language);
  const fullPrompt = `${GEO_SEO_INSTRUCTIONS}\n\n${langRule}\n\n${multiNote}\n${platformSection}\n\nVocê recebeu abaixo um material de pesquisa (extraído de uma página ou de uma busca na web). Use-o como base factual, mas reescreva tudo com suas próprias palavras — não copie frases literais, links, menus de navegação ou anúncios que possam ter vindo junto. Produza um post original e completo para a(s) plataforma(s) indicada(s).\n\n--- MATERIAL DE PESQUISA ---\n${trimmed}\n--- FIM DO MATERIAL ---\n\nEscreva o post completo agora.`;
  return generateFromPrompt(fullPrompt, modelId);
}
