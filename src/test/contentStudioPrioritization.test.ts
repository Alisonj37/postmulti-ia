import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CONTENT_STUDIO_POLICY,
  buildPromptCacheKey,
  calculateCallEconomics,
  classifyContentIntent,
  selectPrioritizedModel,
  summarizeContentStudioMetrics,
} from "../../cf-shared/contentStudioPrioritization";
import { buildContentPrompt } from "../../cf-shared/contentStudio";
import { buildOutlinePrompt, buildSectionPrompt, parseOutline } from "../../cf-shared/longForm";
import { onRequest as aiGenerateOnRequest } from "../../functions/api/ai-generate";
import { onRequest as metricsOnRequest } from "../../functions/api/content-studio-metrics";
import { comLimiteDoPlano } from "../../cf-shared/travaDeLimite";
import { criarConta, liberarConta } from "../../cf-shared/contas";
import { signSession } from "../../cf-shared/session";

function criarKvEmMemoria(inicial: Record<string, string> = {}) {
  const mapa = new Map<string, string>(Object.entries(inicial));
  return {
    mapa,
    get: vi.fn(async (k: string) => mapa.get(k) ?? null),
    put: vi.fn(async (k: string, v: string) => {
      mapa.set(k, v);
    }),
    delete: vi.fn(async (k: string) => {
      mapa.delete(k);
    }),
  };
}

describe("Content Studio — Cache determinístico e priorização de modelos por intenção SEO/AEO", () => {
  it("prioriza SEO/AEO apenas em conteúdos de alta intenção (reviews, comparativos e termos comerciais/decisórios)", () => {
    const reviewIntent = classifyContentIntent(
      {
        mode: "review",
        topic: "Kindle Paperwhite 12ª Geração",
      },
      "high_intent_only",
    );
    expect(reviewIntent.intent).toBe("high");
    expect(reviewIntent.seoAeoEnabled).toBe(true);

    const commercialArticleIntent = classifyContentIntent(
      {
        mode: "article",
        topic: "Melhor cadeira ergonômica custo-benefício em 2026: vale a pena comprar?",
        keyword: "melhor cadeira ergonômica custo benefício",
      },
      "high_intent_only",
    );
    expect(commercialArticleIntent.intent).toBe("high");
    expect(commercialArticleIntent.seoAeoEnabled).toBe(true);

    const lowIntentNote = classifyContentIntent(
      {
        mode: "article",
        topic: "Comunicado rápido de expediente interno no feriado",
      },
      "high_intent_only",
    );
    expect(lowIntentNote.intent).toBe("low");
    expect(lowIntentNote.seoAeoEnabled).toBe(false);
  });

  it("reduz o tamanho do prompt e omite instruções pesadas de SEO/AEO quando o conteúdo é de baixa intenção", () => {
    const fonteLonga = "Dados factuais verificados sobre o tema. ".repeat(220);
    const highBrief = {
      mode: "article" as const,
      topic: "Melhor notebook para trabalho em 2026: comparativo e guia de compra",
      keyword: "melhor notebook para trabalho",
      sourceMaterial: fonteLonga,
    };
    const lowBrief = {
      mode: "article" as const,
      topic: "Aviso curto de atualização semanal da agenda",
      sourceMaterial: fonteLonga,
    };

    const highPrompt = buildContentPrompt(highBrief, { prioritizeByIntent: true });
    const lowPrompt = buildContentPrompt(lowBrief, { prioritizeByIntent: true });

    expect(highPrompt).toContain("2. AEO (aparecer como resposta direta)");
    expect(lowPrompt).toContain("Modo editorial enxuto");
    expect(lowPrompt.length).toBeLessThan(highPrompt.length * 0.65);

    const highOutline = buildOutlinePrompt(highBrief, 1500, 4, { prioritizeByIntent: true });
    const lowOutline = buildOutlinePrompt(lowBrief, 1500, 4, { prioritizeByIntent: true });
    expect(lowOutline.length).toBeLessThan(highOutline.length);

    const plan = parseOutline(
      `TITULO: Exemplo de Pauta
META_TITLE: Exemplo
META_DESCRIPTION: Desc
PALAVRA_CHAVE: exemplo
SLUG: exemplo
TAGS: a, b
RESPOSTA_RAPIDA: Resposta direta.
PONTOS_CHAVE:
- Ponto importante número um sobre o tema
SECOES:
1. TITULO: Primeira seção | ANGULO: Explicar o básico
FAQ:
P: O que é?
R: É um teste.`,
      350,
    );

    const highSection = buildSectionPrompt(highBrief, plan, 0, { prioritizeByIntent: true });
    const lowSection = buildSectionPrompt(lowBrief, plan, 0, { prioritizeByIntent: true });
    expect(lowSection.length).toBeLessThan(highSection.length);
  });

  it("roteia chamadas de baixa intenção e seções intermediárias para modelos econômicos mantendo o modelo forte na pauta de alta intenção", () => {
    const highIntent = classifyContentIntent(
      { mode: "review", topic: "Airfryer Oven 12L Mondial" },
      "high_intent_only",
    );
    const lowIntent = classifyContentIntent(
      { mode: "article", topic: "Nota curta sobre mudança de horário" },
      "high_intent_only",
    );

    const outlineHigh = selectPrioritizedModel({
      requestedModel: "gpt-5.6-terra",
      stage: "outline",
      intent: highIntent.intent,
      baseMaxTokens: 2200,
      policy: DEFAULT_CONTENT_STUDIO_POLICY,
    });
    expect(outlineHigh.actualModel).toBe("gpt-5.6-terra");
    expect(outlineHigh.tier).toBe("premium");
    expect(outlineHigh.seoAeoEnabled).toBe(true);

    const sectionHigh = selectPrioritizedModel({
      requestedModel: "gpt-5.6-terra",
      stage: "section",
      intent: highIntent.intent,
      baseMaxTokens: 1200,
      policy: DEFAULT_CONTENT_STUDIO_POLICY,
    });
    expect(sectionHigh.actualModel).toBe("gpt-5.6-luna");
    expect(sectionHigh.tier).toBe("economy");

    const articleLow = selectPrioritizedModel({
      requestedModel: "gpt-5.6-terra",
      stage: "article",
      intent: lowIntent.intent,
      baseMaxTokens: 2000,
      policy: DEFAULT_CONTENT_STUDIO_POLICY,
    });
    expect(articleLow.actualModel).toBe("gpt-5.6-luna");
    expect(articleLow.tier).toBe("economy");
    expect(articleLow.seoAeoEnabled).toBe(false);
    expect(articleLow.maxTokens).toBeLessThan(2000);
  });

  it("gera chaves de cache determinísticas e serve HIT no /api/ai-generate sem debitar créditos mensais do plano", async () => {
    const k1 = buildPromptCacheKey({
      prompt: "Escreva um review sobre   Fone Bluetooth X ",
      model: "gpt-5.6-luna",
      cacheVersion: 1,
    });
    const k2 = buildPromptCacheKey({
      prompt: "Escreva um review sobre Fone Bluetooth X",
      model: "gpt-5.6-luna",
      cacheVersion: 1,
    });
    const k3 = buildPromptCacheKey({
      prompt: "Escreva um review sobre Fone Bluetooth X",
      model: "gpt-5.6-luna",
      cacheVersion: 2,
    });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);

    const kv = criarKvEmMemoria();
    const cadastro = await criarConta(kv, {
      email: "editor@postmulti.com",
      senha: "senha-segura-123",
      nome: "Editor",
    });
    expect(cadastro.ok).toBe(true);
    const conta = await liberarConta(kv, cadastro.conta!, { dias: 30, plano: "pro" });
    const token = await signSession("segredo-servidor", 3600, conta.id);

    // Configura chave OpenAI no KV escopado da conta (`c:<id>:api_keys`)
    kv.mapa.set(`c:${conta.id}:api_keys`, JSON.stringify({ openai: "sk-proj-testkey1234567890" }));

    const env = {
      PMIA_KV: kv,
      PMIA_CONTAS: "true",
      PMIA_DONO_EMAIL: "dono@postmulti.com",
      APP_PASSWORD: "segredo-servidor",
    };

    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Conteúdo gerado pela IA com SEO/AEO." } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const montarReq = () =>
      new Request("https://postmulti.test/api/ai-generate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          provider: "openai",
          model: "gpt-5.6-luna",
          prompt: "Planeje a pauta de um review do Kindle Paperwhite",
          maxTokens: 1200,
          cacheKey: k1,
          cacheTtlSeconds: 3600,
          studioMeta: {
            stage: "outline",
            mode: "review",
            topic: "Kindle Paperwhite",
            intent: "high",
            seoAeoApplied: true,
            requestedModel: "gpt-5.6-terra",
            modelTier: "economy",
          },
        }),
      });

    // 1ª chamada: MISS -> chama provedor e debita 1 crédito de IA
    const req1 = montarReq();
    const res1 = await comLimiteDoPlano(req1, env, "/api/ai-generate", () =>
      aiGenerateOnRequest({ request: req1, env }),
    );
    expect(res1.status).toBe(200);
    expect(res1.headers.get("X-PMIA-Cache")).toBe("MISS");
    const body1 = (await res1.json()) as { content: string; fromCache: boolean };
    expect(body1.fromCache).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2ª chamada idêntica: HIT -> responde do KV sem chamar fetch e SEM debitar novo crédito de IA
    const req2 = montarReq();
    const res2 = await comLimiteDoPlano(req2, env, "/api/ai-generate", () =>
      aiGenerateOnRequest({ request: req2, env }),
    );
    expect(res2.status).toBe(200);
    expect(res2.headers.get("X-PMIA-Cache")).toBe("HIT");
    const body2 = (await res2.json()) as { content: string; fromCache: boolean };
    expect(body2.fromCache).toBe(true);
    expect(body2.content).toBe("Conteúdo gerado pela IA com SEO/AEO.");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Consulta o endpoint /api/content-studio-metrics para validar cota e telemetria consolidada
    const metricsReq = new Request("https://postmulti.test/api/content-studio-metrics", {
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
    });
    const metricsRes = await metricsOnRequest({ request: metricsReq, env });
    expect(metricsRes.status).toBe(200);
    const metricsData = (await metricsRes.json()) as {
      quota: { usado: number; teto: number };
      summary: ReturnType<typeof summarizeContentStudioMetrics>;
    };
    expect(metricsData.quota.usado).toBe(1); // apenas o MISS foi debitado!
    expect(metricsData.summary.totalRequests).toBe(2);
    expect(metricsData.summary.cacheHits).toBe(1);
    expect(metricsData.summary.cacheMisses).toBe(1);
    expect(metricsData.summary.totalTokensSaved).toBeGreaterThan(0);

    vi.unstubAllGlobals();
  });

  it("calcula economia de tokens e USD entre modelo solicitado e modelo econômico/cache", () => {
    const econ = calculateCallEconomics({
      prompt: "Texto de entrada com tamanho moderado ".repeat(40),
      responseText: "Resposta gerada com estrutura editorial ".repeat(30),
      requestedModel: "gpt-5.6-terra",
      actualModel: "gpt-5.6-luna",
      cacheHit: false,
      seoAeoApplied: false,
      fullPromptLengthEstimate: 3600,
    });
    expect(econ.tokensSaved).toBeGreaterThan(0);
    expect(econ.savedUsd).toBeGreaterThan(0);
  });
});
