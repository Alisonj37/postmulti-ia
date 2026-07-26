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

export type ChatVendor = "openai" | "openrouter";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatBodyOptions {
  model: string;
  messages: ChatMessage[];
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
}

export function chatCompletionBody(vendor: ChatVendor, opts: ChatBodyOptions): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
  };
  if (opts.stream) body.stream = true;

  if (vendor === "openai") {
    body.max_completion_tokens = opts.maxTokens;
    // temperature deliberately omitted — see the header comment.
    return body;
  }

  body.max_tokens = opts.maxTokens;
  if (opts.temperature !== undefined) body.temperature = opts.temperature;
  return body;
}
