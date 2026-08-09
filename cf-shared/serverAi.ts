// Geração de texto no servidor, para os caminhos que não passam pelo navegador.
//
// O aiService do frontend já faz isso com uma lista de fallback, mas ele vive
// no bundle do React e lê as chaves do localStorage — nada disso existe dentro
// de uma ferramenta MCP, que roda no Worker sem sessão de navegador. Este
// módulo é a versão mínima equivalente: pega a chave do KV, tenta o OpenRouter
// e cai para a OpenAI, com a forma de requisição já resolvida pelo
// chatCompletionBody (que sabe das exigências de cada fornecedor).

import { chatCompletionBody, type ChatVendor } from "./openaiChat";

export interface ServerAiKeys {
  openrouter?: string | null;
  openai?: string | null;
}

interface Attempt {
  vendor: ChatVendor;
  url: string;
  key: string;
  model: string;
}

/**
 * Ordem de tentativa: OpenRouter primeiro por ser roteador (não quebra quando
 * um modelo específico é descontinuado), OpenAI como reserva.
 */
function attemptsFor(keys: ServerAiKeys): Attempt[] {
  const list: Attempt[] = [];
  if (keys.openrouter) {
    list.push({
      vendor: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      key: keys.openrouter,
      model: "openrouter/auto",
    });
  }
  if (keys.openai) {
    list.push({
      vendor: "openai",
      url: "https://api.openai.com/v1/chat/completions",
      key: keys.openai,
      model: "gpt-5.5",
    });
  }
  return list;
}

export async function generateServerText(
  keys: ServerAiKeys,
  prompt: string,
  maxTokens = 4000,
): Promise<string> {
  const attempts = attemptsFor(keys);
  if (attempts.length === 0) {
    throw new Error("Nenhuma chave de IA configurada. Adicione a chave do OpenRouter ou da OpenAI em Configurações.");
  }

  // Cada falha é guardada: "todos os modelos falharam" sem os motivos obriga a
  // pessoa a adivinhar entre chave errada, sem crédito e modelo inexistente.
  const failures: string[] = [];

  for (const attempt of attempts) {
    try {
      const res = await fetch(attempt.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${attempt.key}`, "Content-Type": "application/json" },
        body: JSON.stringify(
          chatCompletionBody(attempt.vendor, {
            model: attempt.model,
            messages: [{ role: "user", content: prompt }],
            maxTokens,
          }),
        ),
      });
      if (!res.ok) {
        failures.push(`${attempt.vendor} [${res.status}]: ${(await res.text().catch(() => "")).slice(0, 200)}`);
        continue;
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (content) return content;
      failures.push(`${attempt.vendor}: resposta vazia`);
    } catch (e) {
      failures.push(`${attempt.vendor}: ${e instanceof Error ? e.message : "erro de rede"}`);
    }
  }

  throw new Error(`Não consegui gerar o texto:\n${failures.map((f) => `• ${f}`).join("\n")}`);
}
