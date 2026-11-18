// One place that knows how to shape a chat-completions request per vendor.
//
// OpenAI's gpt-5.x family rejects two parameters that every older
// chat-completions call in this app was sending:
//
//   max_tokens        -> HTTP 400, "use 'max_completion_tokens' instead"
//   temperature != 1  -> HTTP 400, only the default is accepted
//
// Both arrive as a plain 400, and because the app falls back through a list
// of models, the symptom was "todos os modelos de IA falharam" rather than
// anything naming a parameter. Worse, the two server-side callers swallow
// their errors by design (hashtags degrade to none, image prompts degrade to
// the raw post text), so those had been failing silently.
//
// Every OpenAI-compatible call goes through here so the shape can't drift
// apart again.

export type ChatVendor = "openai" | "openrouter" | "gemini";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatBodyOptions {
  model: string;
  /**
   * Quase todo chamador manda uma conversa simples (ChatMessage). O laço do
   * agente Max manda também mensagens de ferramenta — role "tool" com
   * tool_call_id, e mensagens do assistente com tool_calls — que não cabem
   * naquela forma. A forma solta existe para esse caso; prefira ChatMessage.
   */
  messages: ChatMessage[] | Record<string, unknown>[];
  /**
   * Output budget. On reasoning models this also covers the hidden reasoning
   * tokens, so a budget sized for the visible answer alone can be consumed
   * entirely by reasoning and return empty content. Callers pass a generous
   * number for that reason.
   */
  maxTokens: number;
  /** Ignored for OpenAI, which only accepts its default. */
  temperature?: number;
  stream?: boolean;
  /**
   * How much hidden reasoning the model may spend before answering.
   *
   * This is the main cost lever on gpt-5.x: reasoning tokens are invisible but
   * billed as output, and output costs several times more than input. A blog
   * section does not need deep reasoning, so "low" cuts the bill without
   * changing the visible result. OpenAI only — OpenRouter's auto route does
   * not take this parameter.
   *
   * "none" existe por causa das ferramentas: em /v1/chat/completions a OpenAI
   * RECUSA (400) qualquer raciocínio junto de function tools, e manda usar
   * "none". Sem isso o laço do agente não chega nem a começar.
   */
  reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high";
}

export function chatCompletionBody(vendor: ChatVendor, opts: ChatBodyOptions): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
  };
  if (opts.stream) body.stream = true;

  if (vendor === "openai") {
    body.max_completion_tokens = opts.maxTokens;
    if (opts.reasoningEffort) body.reasoning_effort = opts.reasoningEffort;
    // temperature deliberately omitted — see the header comment.
    return body;
  }

  body.max_tokens = opts.maxTokens;
  const isGemini4 = vendor === "gemini" && /^gemini-4-/i.test(opts.model.trim());
  if (opts.temperature !== undefined && !isGemini4) {
    body.temperature = opts.temperature;
  }
  return body;
}
