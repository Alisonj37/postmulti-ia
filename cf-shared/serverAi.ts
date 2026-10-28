// Geração de texto no servidor, para os caminhos que não passam pelo navegador.
//
// O aiService do frontend já faz isso com uma lista de fallback, mas ele vive
// no bundle do React e lê as chaves do localStorage — nada disso existe dentro
// de uma ferramenta MCP, que roda no Worker sem sessão de navegador. Este
// módulo é a versão mínima equivalente: pega a chave do KV, tenta o OpenRouter
// e cai para a OpenAI, com a forma de requisição já resolvida pelo
// chatCompletionBody (que sabe das exigências de cada fornecedor).

import { chatCompletionBody, type ChatVendor } from "./openaiChat";
import { DEFAULT_SERVER_MODEL, openRouterIdFor } from "./aiModels";

export interface ServerAiKeys {
  openrouter?: string | null;
  openai?: string | null;
  gemini?: string | null;
  /**
   * Modelo escolhido pelo dono. Vazio = o padrão barato.
   *
   * Vem de fora, e não de uma constante aqui, porque quem paga a conta é ele:
   * o servidor não escolhe modelo caro por conta própria (ver aiModels.ts).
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

/**
 * Ordem de tentativa: OpenRouter primeiro por ser roteador (não quebra quando
 * um modelo específico é descontinuado), OpenAI como reserva, e Gemini quando
 * configurado.
 */
function isLikelyGoogleKey(key: string | null | undefined): boolean {
  if (!key) return false;
  const trimmed = key.trim();
  return trimmed.startsWith("AIza") || trimmed.startsWith("AQ.");
}

function attemptsFor(keys: ServerAiKeys, preferredVendor: ServerAiVendor = "auto"): Attempt[] {
  const list: Attempt[] = [];
  // O MESMO modelo nos dois fornecedores. Antes o OpenRouter ia com
  // "openrouter/auto", que escolhe o modelo sozinho e pode escolher um caro —
  // e a OpenAI ia fixa no Terra, 10x o preço do padrão. Nos dois casos o dono
  // pagava por uma escolha que não fez.
  const model = (keys.model || "").trim() || DEFAULT_SERVER_MODEL;
  const openaiKey = keys.openai?.trim() || "";
  const geminiKey = keys.gemini?.trim() || (isLikelyGoogleKey(openaiKey) ? openaiKey : "");
  const validOpenaiKey = isLikelyGoogleKey(openaiKey) && preferredVendor === "auto" ? "" : openaiKey;

  if (keys.openrouter && (preferredVendor === "auto" || preferredVendor === "openrouter")) {
    list.push({
      vendor: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      key: keys.openrouter,
      model: openRouterIdFor(model),
    });
  }
  if (validOpenaiKey && (preferredVendor === "auto" || preferredVendor === "openai")) {
    list.push({
      vendor: "openai",
      url: "https://api.openai.com/v1/chat/completions",
      key: validOpenaiKey,
      model,
    });
  }
  if (geminiKey && (preferredVendor === "auto" || preferredVendor === "gemini")) {
    const geminiModel =
      model.startsWith("gemini") && model !== "gemini-2.5-flash"
        ? model
        : "gemini-3.8-flash";
    list.push({
      vendor: "gemini",
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      key: geminiKey,
      model: geminiModel,
    });
  }
  return list;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Espera entre retentativas dentro do MESMO fornecedor. "resposta vazia" e
// erro 429/5xx costumam ser falha passageira (sobrecarga momentânea do
// provedor) — insistir 2-3 vezes em segundos resolve a maioria dos casos
// sem precisar de um segundo fornecedor configurado. Erro 401/403/400 é
// definitivo (chave errada, sem crédito, modelo inexistente): insistir não
// muda o resultado, então passa direto pro próximo fornecedor.
const RETRY_DELAYS_MS = [400, 1200];

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

/** O parâmetro que a OpenAI recusa quando o modelo não suporta raciocínio ajustável. */
function rejectsReasoningEffort(status: number, body: string): boolean {
  return status === 400 && /reasoning_effort/i.test(body);
}

export async function generateServerText(
  keys: ServerAiKeys,
  prompt: string,
  maxTokens = 4000,
  /**
   * Padrão "low": o raciocínio invisível é cobrado como saída, e saída custa
   * várias vezes mais que entrada. Escrever uma seção de blog não precisa de
   * raciocínio profundo — deixar no padrão do modelo era o que fazia um artigo
   * custar mais do que deveria.
   */
  reasoningEffort: "minimal" | "low" | "medium" | "high" | undefined = "low",
  preferredVendor: ServerAiVendor = "auto",
  signal?: AbortSignal,
): Promise<string> {
  const attempts = attemptsFor(keys, preferredVendor);
  if (attempts.length === 0) {
    if (preferredVendor === "auto") {
      throw new Error("Nenhuma chave de IA configurada. Adicione a chave do OpenRouter, da OpenAI ou do Google Gemini em Configurações.");
    }
    const label = preferredVendor === "openrouter" ? "OpenRouter" : preferredVendor === "gemini" ? "Google Gemini" : "OpenAI";
    throw new Error(`Nenhuma chave do ${label} configurada. Adicione a chave em Configurações.`);
  }

  // Cada falha é guardada: "todos os modelos falharam" sem os motivos obriga a
  // pessoa a adivinhar entre chave errada, sem crédito e modelo inexistente.
  const failures: string[] = [];

  for (const attempt of attempts) {
    // Desligado só para ESTE fornecedor quando ele recusa o parâmetro — assim
    // um modelo sem raciocínio ajustável não derruba a geração inteira.
    let esforco: "minimal" | "low" | "medium" | "high" | undefined = reasoningEffort;
    let activeModel = attempt.model;
    let triedGeminiFallbackModel = false;
    for (let tryIndex = 0; tryIndex <= RETRY_DELAYS_MS.length; tryIndex++) {
      const isLastTry = tryIndex === RETRY_DELAYS_MS.length;
      try {
        const res = await fetch(attempt.url, {
          ...(signal ? { signal } : {}),
          method: "POST",
          headers: { Authorization: `Bearer ${attempt.key}`, "Content-Type": "application/json" },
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
          // Modelo que não aceita reasoning_effort: tenta de novo sem ele, em
          // vez de contar como falha do fornecedor.
          if (esforco && rejectsReasoningEffort(res.status, corpo)) {
            esforco = undefined;
            // Não consome tentativa: o pedido foi recusado pela FORMA, não por
            // falha do fornecedor, e o modelo nem chegou a processá-lo.
            tryIndex--;
            continue;
          }
          if (attempt.vendor === "gemini" && res.status === 404 && !triedGeminiFallbackModel) {
            triedGeminiFallbackModel = true;
            activeModel = activeModel === "gemini-3.8-flash" ? "gemini-flash-latest" : "gemini-3.8-flash";
            tryIndex--;
            continue;
          }
          const detail = `${attempt.vendor} [${res.status}]: ${corpo.slice(0, 200)}`;
          if (isRetryableStatus(res.status) && !isLastTry) {
            await sleep(RETRY_DELAYS_MS[tryIndex]);
            continue;
          }
          failures.push(detail);
          break;
        }
        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const content = data.choices?.[0]?.message?.content?.trim();
        if (content) return content;
        if (!isLastTry) {
          await sleep(RETRY_DELAYS_MS[tryIndex]);
          continue;
        }
        failures.push(`${attempt.vendor}: resposta vazia (após ${RETRY_DELAYS_MS.length + 1} tentativas)`);
      } catch (e) {
        if (signal?.aborted) throw new Error("A geração atingiu o limite de tempo. Tente um briefing mais curto ou outro modelo.");
        const detail = `${attempt.vendor}: ${e instanceof Error ? e.message : "erro de rede"}`;
        if (!isLastTry) {
          await sleep(RETRY_DELAYS_MS[tryIndex]);
          continue;
        }
        failures.push(detail);
      }
    }
  }

  throw new Error(`Não consegui gerar o texto:\n${failures.map((f) => `• ${f}`).join("\n")}`);
}
