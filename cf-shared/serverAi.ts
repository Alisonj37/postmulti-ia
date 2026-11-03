// Geração de texto no servidor com isolamento estrito de provedor (Zero Fallback Cruzado).
//
// O servidor utiliza EXCLUSIVAMENTE o provedor selecionado pelo usuário (ou inferido
// pelo modelo escolhido) e nunca faz fallback silencioso para outro provedor pago
// (como OpenAI) quando a cota/crédito do provedor escolhido se esgota.

import { chatCompletionBody, type ChatVendor } from "./openaiChat";
import { DEFAULT_SERVER_MODEL, openRouterIdFor } from "./aiModels";
import { formatStrictProviderError } from "./tokenGuard";

export interface ServerAiKeys {
  openrouter?: string | null;
  openai?: string | null;
  gemini?: string | null;
  /**
   * Modelo escolhido pelo dono. Vazio = o padrão barato.
   */
  model?: string | null;
}

export type ServerAiVendor = "auto" | ChatVendor;

interface Attempt {
  vendor: ChatVendor;
  url: string;
  key: string;
  model: string;
}

function isLikelyGoogleKey(key: string | null | undefined): boolean {
  if (!key) return false;
  const trimmed = key.trim();
  return trimmed.startsWith("AIza") || trimmed.startsWith("AQ.");
}

/**
 * Resolve estritamente UM ÚNICO provedor para a chamada, sem lista de fallback entre provedores.
 */
function resolveSingleAttempt(keys: ServerAiKeys, preferredVendor: ServerAiVendor = "auto"): Attempt | null {
  const model = (keys.model || "").trim() || DEFAULT_SERVER_MODEL;
  const openaiKey = keys.openai?.trim() || "";
  const geminiKey = keys.gemini?.trim() || (isLikelyGoogleKey(openaiKey) ? openaiKey : "");
  const validOpenaiKey = isLikelyGoogleKey(openaiKey) ? "" : openaiKey;
  const openrouterKey = keys.openrouter?.trim() || "";

  let targetVendor: ChatVendor;
  if (preferredVendor !== "auto") {
    targetVendor = preferredVendor;
  } else if (/^gemini/i.test(model)) {
    targetVendor = "gemini";
  } else if (model.includes("/")) {
    targetVendor = "openrouter";
  } else if (openrouterKey) {
    targetVendor = "openrouter";
  } else if (geminiKey && !validOpenaiKey) {
    targetVendor = "gemini";
  } else if (validOpenaiKey) {
    targetVendor = "openai";
  } else if (geminiKey) {
    targetVendor = "gemini";
  } else {
    return null;
  }

  if (targetVendor === "gemini") {
    if (!geminiKey) return null;
    const geminiModel =
      model.startsWith("gemini") && model !== "gemini-2.5-flash"
        ? model
        : "gemini-3.8-flash";
    return {
      vendor: "gemini",
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      key: geminiKey,
      model: geminiModel,
    };
  }

  if (targetVendor === "openrouter") {
    if (!openrouterKey) return null;
    return {
      vendor: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      key: openrouterKey,
      model: openRouterIdFor(model),
    };
  }

  // targetVendor === "openai"
  if (!validOpenaiKey) return null;
  return {
    vendor: "openai",
    url: "https://api.openai.com/v1/chat/completions",
    key: validOpenaiKey,
    model,
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Apenas erros 5xx transitórios do próprio provedor escolhido são retentados uma vez.
// Erros 429/402 (cota ou rate limit) NUNCA são retentados nem caem para outro provedor.
const RETRY_DELAYS_MS = [500];

function isRetryableStatus(status: number): boolean {
  return status >= 500;
}

/** O parâmetro que a OpenAI recusa quando o modelo não suporta raciocínio ajustável. */
function rejectsReasoningEffort(status: number, body: string): boolean {
  return status === 400 && /reasoning_effort/i.test(body);
}

export async function generateServerText(
  keys: ServerAiKeys,
  prompt: string,
  maxTokens = 4000,
  reasoningEffort: "minimal" | "low" | "medium" | "high" | undefined = "low",
  preferredVendor: ServerAiVendor = "auto",
  signal?: AbortSignal,
): Promise<string> {
  const attempt = resolveSingleAttempt(keys, preferredVendor);
  if (!attempt) {
    if (preferredVendor === "auto") {
      throw new Error(
        "Nenhuma chave de IA configurada para o modelo selecionado. Adicione a chave do provedor em Configurações.",
      );
    }
    const label =
      preferredVendor === "openrouter"
        ? "OpenRouter"
        : preferredVendor === "gemini"
          ? "Google Gemini"
          : "OpenAI";
    throw new Error(
      `Provedor ${label} selecionado, mas nenhuma chave do ${label} está configurada. Nenhum outro provedor foi acionado (fallback automático desativado).`,
    );
  }

  let esforco: "minimal" | "low" | "medium" | "high" | undefined = reasoningEffort;
  let activeModel = attempt.model;
  let triedGeminiFallbackModel = false;
  const failures: string[] = [];

  for (let tryIndex = 0; tryIndex <= RETRY_DELAYS_MS.length; tryIndex++) {
    const isLastTry = tryIndex === RETRY_DELAYS_MS.length;
    try {
      const res = await fetch(attempt.url, {
        ...(signal ? { signal } : {}),
        method: "POST",
        headers: {
          Authorization: `Bearer ${attempt.key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          chatCompletionBody(attempt.vendor, {
            model: activeModel,
            messages: [{ role: "user", content: prompt }],
            maxTokens,
            reasoningEffort: esforco,
          }),
        ),
      });

      if (!res.ok) {
        const corpo = (await res.text().catch(() => "")).slice(0, 400);
        if (esforco && rejectsReasoningEffort(res.status, corpo)) {
          esforco = undefined;
          tryIndex--;
          continue;
        }
        if (attempt.vendor === "gemini" && res.status === 404 && !triedGeminiFallbackModel) {
          triedGeminiFallbackModel = true;
          activeModel = activeModel === "gemini-3.8-flash" ? "gemini-flash-latest" : "gemini-3.8-flash";
          tryIndex--;
          continue;
        }
        if (isRetryableStatus(res.status) && !isLastTry) {
          await sleep(RETRY_DELAYS_MS[tryIndex]);
          continue;
        }
        throw new Error(formatStrictProviderError(attempt.vendor, res.status, corpo));
      }

      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (content) return content;

      if (!isLastTry) {
        await sleep(RETRY_DELAYS_MS[tryIndex]);
        continue;
      }
      failures.push(`${attempt.vendor}: resposta vazia`);
    } catch (e) {
      if (signal?.aborted) {
        throw new Error("A geração atingiu o limite de tempo. Tente um briefing mais curto ou outro modelo.");
      }
      if (e instanceof Error && e.message.includes("Nenhum outro provedor foi acionado")) {
        throw e;
      }
      const detail = `${attempt.vendor}: ${e instanceof Error ? e.message : "erro de rede"}`;
      if (!isLastTry) {
        await sleep(RETRY_DELAYS_MS[tryIndex]);
        continue;
      }
      failures.push(detail);
    }
  }

  throw new Error(`Não consegui gerar o texto no provedor ${attempt.vendor}:\n${failures.map((f) => `• ${f}`).join("\n")}`);
}
