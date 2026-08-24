import { getApiKey } from "./apiKeyService";
import { chatCompletionBody } from "../../cf-shared/openaiChat";
import { stripMarkdown, PLAIN_TEXT_RULE } from "../../cf-shared/plainText";

const PROVIDERS = {
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1/chat/completions",
    keyName: "openrouter",
    envVar: "VITE_OPENROUTER_API_KEY",
  },
  openai: {
    baseUrl: "https://api.openai.com/v1/chat/completions",
    keyName: "openai",
    envVar: "VITE_OPENAI_API_KEY",
  },
} as const;

type Provider = keyof typeof PROVIDERS;

interface ModelDef {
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
  { id: "gpt-5.6-sol", provider: "openai", label: "GPT-5.6 Sol", free: false },
  { id: "gpt-5.6-terra", provider: "openai", label: "GPT-5.6 Terra", free: false },
  { id: "gpt-5.6-luna", provider: "openai", label: "GPT-5.6 Luna", free: false },
  { id: "gpt-5.5", provider: "openai", label: "GPT-5.5", free: false },
  { id: "gpt-5.5-pro", provider: "openai", label: "GPT-5.5 Pro", free: false },
  { id: "gpt-5.4", provider: "openai", label: "GPT-5.4", free: false },
];

/**
 * Para onde cair quando o modelo escolhido falha.
 *
 * Só opções BARATAS, e nesta ordem de propósito. Antes a lista terminava em
 * "gpt-5.6-terra" (10x o preço do luna) e passava por "openrouter/auto", que
 * escolhe o modelo sozinho e pode escolher um caro — as duas coisas gastavam
 * dinheiro numa escolha que o dono não fez, justamente no momento em que ele
 * já está lidando com um erro. Fallback existe para salvar a geração, não
 * para trocar a fatura.
 */
const FALLBACK_ORDER = ["openrouter/free", "gpt-5.6-luna"];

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
  tiktok: "Gen-Z language, trending references, very short and catchy.",
  linkedin: "Professional tone, insightful, use bullet points.",
  youtube: "Engaging description with keywords, CTAs, and timestamps.",
  x: "Concise, max 280 chars. Punchy and shareable.",
  pinterest: "Descriptive, keyword-rich, inspirational tone.",
};

async function callModel(modelId: string, provider: Provider, prompt: string, maxTokens: number): Promise<string> {
  const cfg = PROVIDERS[provider];
  const apiKey = await getApiKey(cfg.keyName, cfg.envVar);

  if (!apiKey) {
    throw new Error(`API key não configurada para ${provider}. Vá em Configurações para cadastrar.`);
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  // OpenRouter uses these to attribute usage to the app on openrouter.ai/rankings — optional, but recommended.
  if (provider === "openrouter") {
    headers["HTTP-Referer"] = "https://multipost-ai-suite.pages.dev";
    headers["X-Title"] = "PostMulti IA";
  }

  const res = await fetch(cfg.baseUrl, {
    method: "POST",
    headers,
    body: JSON.stringify(
      chatCompletionBody(provider, {
        model: modelId,
        messages: [{ role: "user", content: prompt }],
        // Dimensionado por quem chama, com o mesmo teto do servidor. O 4096
        // fixo para TUDO era o desperdício: num modelo de raciocínio a folga
        // não sobra, vira raciocínio invisível cobrado como saída — e por
        // aqui passa a geração pela tela, que é a mais usada.
        maxTokens,
        temperature: 0.8,
        // "low" pelo mesmo motivo do servidor: escrever post ou seção de blog
        // não precisa de raciocínio profundo, e raciocínio custa preço de
        // saída, várias vezes o de entrada.
        reasoningEffort: "low",
      })
    ),
  });

  if (!res.ok) {
    // The provider's own body is the only thing that says *why* — an unknown
    // model id, an expired key and no credit all arrive as a plain non-2xx.
    // Trimmed because these bodies can be a full HTML error page.
    const text = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`[${provider}/${modelId}] HTTP ${res.status}: ${text || "sem detalhes"}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

async function generateFromPrompt(
  fullPrompt: string,
  modelId: string,
  // O artigo do Content Studio sai em HTML: passar essa saída por
  // stripMarkdown não estragaria as tags, mas transformaria "- item" dentro de
  // um <li> em "• item" e comeria asteriscos legítimos. Quem gera HTML pede
  // para receber o texto como veio.
  transform: (text: string) => string = stripMarkdown,
  /** Orçamento de saída. Padrão dimensionado para um post; artigo pede o seu. */
  maxTokens: number = DEFAULT_MAX_TOKENS,
): Promise<{ content: string; model_used: string }> {
  const model = AI_MODELS.find((m) => m.id === modelId) ?? AI_MODELS[0];

  // Every attempt's reason is kept. "Verifique suas API Keys" used to be the
  // only thing the user saw, which is a guess: the same generic message came
  // out for a missing key, a model id the provider doesn't know, and an
  // account with no credit. Those need completely different fixes, so the
  // real reasons are reported instead of hidden in the console.
  const failures: string[] = [];
  const record = (id: string, err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[aiService] ${id} falhou:`, err);
    failures.push(msg);
  };

  // Try requested model first
  try {
    const content = await callModel(model.id, model.provider, fullPrompt, maxTokens);
    return { content: transform(content), model_used: model.label };
  } catch (err) {
    record(model.id, err);
  }

  // Fallback through free models
  for (const fallbackId of FALLBACK_ORDER) {
    if (fallbackId === model.id) continue;
    const fb = AI_MODELS.find((m) => m.id === fallbackId);
    if (!fb) continue;
    try {
      const content = await callModel(fb.id, fb.provider, fullPrompt, maxTokens);
      return { content: transform(content), model_used: `${fb.label} (fallback)` };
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
  modelId: string
): Promise<{ content: string; model_used: string }> {
  const platformHint = PLATFORM_HINTS[platform.toLowerCase()] ?? "";
  const fullPrompt = platformHint
    ? `You are a social media content creator. Platform: ${platform}. ${platformHint}\n\n${PLAIN_TEXT_RULE}\n\nUser request: ${prompt}`
    : `${PLAIN_TEXT_RULE}\n\n${prompt}`;
  return generateFromPrompt(fullPrompt, modelId);
}

/**
 * Geração sem as regras de post de rede social.
 *
 * generateContent antepõe PLAIN_TEXT_RULE ("não use Markdown, escreva como
 * aparece na rede") e limpa a resposta — o que é certo para uma legenda e
 * errado para um artigo, que sai em HTML e num formato rotulado. Aqui o prompt
 * vai inteiro como foi escrito e a resposta volta como veio.
 */
export async function generateRaw(
  prompt: string,
  modelId: string,
  /** Orçamento de saída. O Content Studio passa o tamanho da seção que pediu. */
  maxTokens?: number,
): Promise<{ content: string; model_used: string }> {
  return generateFromPrompt(prompt, modelId, (t) => t.trim(), maxTokens);
}

const GEO_SEO_INSTRUCTIONS = `You are an expert content strategist who writes social media posts optimized simultaneously for:
- Traditional SEO (discoverable by search engines when the post is indexed/shared).
- GEO — Generative Engine Optimization (structured and factual enough to be cited/summarized correctly by AI answer engines like ChatGPT, Gemini and Perplexity).

Rules:
- Write in the same language as the keyword/title given below.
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
  modelId: string
): Promise<{ content: string; model_used: string }> {
  const platformHint = PLATFORM_HINTS[platform.toLowerCase()] ?? "";
  const fullPrompt = `${GEO_SEO_INSTRUCTIONS}\n\nPlataforma: ${platform}. ${platformHint}\n\nPalavra-chave ou título: "${keywordOrTitle}"\n\nEscreva o post completo agora.`;
  return generateFromPrompt(fullPrompt, modelId);
}

// Keep the prompt affordable — a full scraped article/page can be huge.
const SOURCE_MAX_CHARS = 9000;

/** Generate a platform-ready post using scraped/researched content (from the Central de Scraping) as source material — rewritten, not copied verbatim. Accepts one or several target platforms at once. */
export async function generatePostFromSource(
  sourceContent: string,
  platforms: string[],
  modelId: string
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
  const fullPrompt = `${GEO_SEO_INSTRUCTIONS}\n\n${multiNote}\n${platformSection}\n\nVocê recebeu abaixo um material de pesquisa (extraído de uma página ou de uma busca na web). Use-o como base factual, mas reescreva tudo com suas próprias palavras — não copie frases literais, links, menus de navegação ou anúncios que possam ter vindo junto. Produza um post original e completo para a(s) plataforma(s) indicada(s).\n\n--- MATERIAL DE PESQUISA ---\n${trimmed}\n--- FIM DO MATERIAL ---\n\nEscreva o post completo agora.`;
  return generateFromPrompt(fullPrompt, modelId);
}
