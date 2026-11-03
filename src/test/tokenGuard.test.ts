import { describe, expect, it, vi, afterEach } from "vitest";
import {
  TASK_TOKEN_BUDGETS,
  buildRateLimitHeaders,
  checkAndRecordTokenQuota,
  detectTaskKind,
  enforceTaskBudget,
  formatStrictProviderError,
  isSimpleMaxTask,
  MAX_REQUESTS_PER_MINUTE,
  MAX_TOKENS_PER_MINUTE,
} from "../../cf-shared/tokenGuard";
import { selectPrioritizedModel } from "../../cf-shared/contentStudioPrioritization";
import {
  adaptUserPromptToLanguage,
  buildDynamicSystemPrompt,
  normalizeAppLanguage,
} from "../../cf-shared/promptManager";
import { onRequest as aiGenerateOnRequest } from "../../functions/api/ai-generate";
import { callTool } from "../../functions/_middleware";
import { signSession } from "../../cf-shared/session";

function createMemoryKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

describe("Proteção de Créditos, Rate Limiter por Usuário/Tarefa, Isolamento de Provedor e Prompts Multi-Idioma", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("define orçamentos enxutos para tarefas simples e teto de 10.000 a 14.000 tokens para artigos grandes", () => {
    expect(TASK_TOKEN_BUDGETS.social_post.maxOutputTokens).toBeLessThanOrEqual(800);
    expect(TASK_TOKEN_BUDGETS.social_post.maxTotalTokens).toBeLessThanOrEqual(2200);
    expect(TASK_TOKEN_BUDGETS.simple_chat.maxOutputTokens).toBeLessThanOrEqual(700);
    expect(TASK_TOKEN_BUDGETS.long_article.maxTotalTokens).toBeGreaterThanOrEqual(10000);
    expect(TASK_TOKEN_BUDGETS.long_article.maxTotalTokens).toBeLessThanOrEqual(14000);
  });

  it("detecta corretamente o tipo de tarefa e corta prompts exagerados", () => {
    expect(detectTaskKind("Escreva uma legenda para Instagram", undefined, 800)).toBe("social_post");
    expect(detectTaskKind("Planeje a pauta SECOES: FAQ: RESPOSTA_RAPIDA:", undefined, 1600)).toBe("article_outline");
    expect(detectTaskKind("Escreva a seção 2 em HTML com <h2>", undefined, 1100)).toBe("article_section");

    const hugePrompt = "A".repeat(20000);
    const enforced = enforceTaskBudget(hugePrompt, 4000, "social_post");
    expect(enforced.prompt.length).toBeLessThanOrEqual(TASK_TOKEN_BUDGETS.social_post.maxInputChars + 100);
    expect(enforced.maxTokens).toBeLessThanOrEqual(TASK_TOKEN_BUDGETS.social_post.maxOutputTokens);
  });

  it("diferencia tarefas simples de tarefas complexas no Agente MAX", () => {
    expect(isSimpleMaxTask("Crie um post curto para o LinkedIn sobre IA")).toBe(true);
    expect(isSimpleMaxTask("Crie um vídeo de 60 segundos com 6 cenas em movimento e narração")).toBe(false);
    expect(TASK_TOKEN_BUDGETS.max_agent_simple.maxAgentSteps).toBe(2);
  });

  it("bloqueia rajadas por usuário e por tipo de tarefa com bloqueio automático na janela", async () => {
    const kv = createMemoryKv();
    for (let i = 0; i < MAX_REQUESTS_PER_MINUTE; i++) {
      const res = await checkAndRecordTokenQuota(kv, "conta-1", "openai", 1000, 1_700_000_000_000);
      expect(res.allowed).toBe(true);
    }
    const blockedByCount = await checkAndRecordTokenQuota(kv, "conta-1", "openai", 1000, 1_700_000_000_000);
    expect(blockedByCount.allowed).toBe(false);
    expect(blockedByCount.reason).toMatch(/limite de segurança atingido/i);

    // Verifica isolamento por usuário: conta-2 continua liberada enquanto conta-1 está bloqueada
    const allowedOtherUser = await checkAndRecordTokenQuota(
      kv,
      "conta-2",
      "openai",
      1000,
      "social_post",
      1_700_000_000_000,
    );
    expect(allowedOtherUser.allowed).toBe(true);

    // Verifica limite específico por tipo de tarefa (ex.: social_post tem cota de 12.000 tokens/min)
    const kvTask = createMemoryKv();
    const taskQuotaMax = TASK_TOKEN_BUDGETS.social_post.maxTokensPerMinute;
    const okTask = await checkAndRecordTokenQuota(
      kvTask,
      "user-post",
      "gemini",
      taskQuotaMax - 500,
      "social_post",
      1_700_000_000_000,
    );
    expect(okTask.allowed).toBe(true);

    const blockedTask = await checkAndRecordTokenQuota(
      kvTask,
      "user-post",
      "gemini",
      1000,
      "social_post",
      1_700_000_000_000,
    );
    expect(blockedTask.allowed).toBe(false);
    expect(blockedTask.code).toBe("TASK_TOKEN_QUOTA");
    expect(blockedTask.taskKind).toBe("social_post");

    const headers = buildRateLimitHeaders(blockedTask, "social_post");
    expect(headers["X-RateLimit-Task"]).toBe("social_post");
    expect(Number(headers["Retry-After"])).toBeGreaterThan(0);

    // Mesmo uma chamada minúscula seguinte dentro da mesma janela permanece bloqueada automaticamente
    const stillBlocked = await checkAndRecordTokenQuota(
      kvTask,
      "user-post",
      "gemini",
      50,
      "social_post",
      1_700_000_010_000,
    );
    expect(stillBlocked.allowed).toBe(false);
    expect(stillBlocked.code).toBe("TASK_TOKEN_QUOTA");
  });

  it("NUNCA faz fallback silencioso para OpenAI quando o usuário escolhe Gemini ou OpenRouter em /api/ai-generate", async () => {
    const kv = createMemoryKv();
    await kv.put("api_keys", JSON.stringify({ openai: "sk-openai-secret-key" }));
    const token = await signSession("senha-teste", 3600);

    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const req = new Request("https://postmulti.test/api/ai-generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        provider: "gemini",
        model: "gemini-2.5-flash",
        prompt: "Crie um post para Instagram",
      }),
    });

    const res = await aiGenerateOnRequest({
      request: req,
      env: { PMIA_KV: kv, APP_PASSWORD: "senha-teste" } as never,
    });

    expect(res.status).toBe(400);
    const data = (await res.json()) as { error?: string; code?: string; provider?: string };
    expect(data.error).toMatch(/Google Gemini/i);
    expect(data.error).toMatch(/Nenhum outro provedor foi usado/i);
    expect(data.code).toBe("PROVIDER_KEY_MISSING");
    expect(data.provider).toBe("gemini");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("preserva estritamente o provedor Gemini no selectPrioritizedModel (sem cair para OpenAI)", () => {
    const smartDecision = selectPrioritizedModel({
      requestedModel: "gemini-2.5-pro",
      stage: "section",
      intent: "low",
      baseMaxTokens: 1200,
      policy: { prioritizationMode: "smart" },
    });
    expect(smartDecision.provider).toBe("gemini");
    expect(smartDecision.actualModel).toBe("gemini-2.5-flash");

    const saverDecision = selectPrioritizedModel({
      requestedModel: "gemini-2.5-pro",
      stage: "article",
      intent: "high",
      baseMaxTokens: 1500,
      policy: { prioritizationMode: "max_saver" },
    });
    expect(saverDecision.provider).toBe("gemini");
    expect(saverDecision.actualModel).toBe("gemini-2.5-flash");
  });

  it("adapta dinamicamente os System Prompts para Francês, Espanhol, Crioulo Haitiano, Inglês e Português", () => {
    expect(normalizeAppLanguage("fr")).toBe("fr");
    expect(normalizeAppLanguage("es")).toBe("es");
    expect(normalizeAppLanguage("ht")).toBe("ht");
    expect(normalizeAppLanguage("kreyòl")).toBe("ht");
    expect(normalizeAppLanguage("en")).toBe("en");
    expect(normalizeAppLanguage("pt")).toBe("pt-BR");

    const frMax = buildDynamicSystemPrompt({
      task: "max_agent",
      language: "fr",
      baseSystemPrompt: "Base prompt",
    });
    expect(frMax).toContain("Français");
    expect(frMax).toContain("Agent Max");

    const esVideo = buildDynamicSystemPrompt({
      task: "video_edit",
      language: "es",
    });
    expect(esVideo).toContain("Español");
    expect(esVideo).toContain("edición de video");

    const htPost = buildDynamicSystemPrompt({
      task: "social_post",
      language: "ht",
    });
    expect(htPost).toContain("Kreyòl Ayisyen");
    expect(htPost).toContain("rezo sosyal");

    const enScript = adaptUserPromptToLanguage("Create a 30s video about AI", {
      task: "video_script",
      language: "en",
    });
    expect(enScript).toContain("MANDATORY OUTPUT LANGUAGE: English (en)");
    expect(enScript).toContain("Create a 30s video about AI");
  });

  it("bloqueia qualquer tentativa de gerar imagem pela OpenAI (DALL-E) no MCP/Agente MAX", async () => {
    const kv = createMemoryKv();
    await kv.put("api_keys", JSON.stringify({ openai: "sk-openai-secret-key" }));
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    await expect(
      callTool(
        { PMIA_KV: kv } as never,
        "generate_image",
        { prompt: "Um gato astronauta", engine: "openai" },
        "https://postmulti.test",
      ),
    ).rejects.toThrow(/proteger seus créditos/i);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("formata mensagens claras de falta de crédito sem trocar de provedor", () => {
    const msg = formatStrictProviderError("gemini", 402, "Quota exceeded");
    expect(msg).toContain("Google Gemini");
    expect(msg).toContain("NÃO usou outro provedor automaticamente");
  });
});
