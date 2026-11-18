import { describe, it, expect } from "vitest";
import { chatCompletionBody } from "../../cf-shared/openaiChat";

const messages = [{ role: "user" as const, content: "oi" }];

describe("chatCompletionBody — OpenAI", () => {
  // The bug this guards against: gpt-5.x answers HTTP 400 to max_tokens and
  // to any temperature other than its default, and the app's fallback chain
  // turned that into "todos os modelos de IA falharam".
  it("uses max_completion_tokens, never max_tokens", () => {
    const body = chatCompletionBody("openai", { model: "gpt-5.5", messages, maxTokens: 1000 });
    expect(body.max_completion_tokens).toBe(1000);
    expect(body).not.toHaveProperty("max_tokens");
  });

  it("drops temperature even when the caller asks for one", () => {
    const body = chatCompletionBody("openai", { model: "gpt-5.5", messages, maxTokens: 10, temperature: 0.8 });
    expect(body).not.toHaveProperty("temperature");
  });

  it("keeps stream only when requested", () => {
    expect(chatCompletionBody("openai", { model: "m", messages, maxTokens: 1, stream: true }).stream).toBe(true);
    expect(chatCompletionBody("openai", { model: "m", messages, maxTokens: 1 })).not.toHaveProperty("stream");
  });

  it("passes model and messages straight through", () => {
    const body = chatCompletionBody("openai", { model: "gpt-5.6-luna", messages, maxTokens: 1 });
    expect(body.model).toBe("gpt-5.6-luna");
    expect(body.messages).toEqual(messages);
  });
});

describe("chatCompletionBody — OpenRouter", () => {
  it("keeps the classic max_tokens + temperature shape", () => {
    const body = chatCompletionBody("openrouter", {
      model: "openrouter/auto",
      messages,
      maxTokens: 512,
      temperature: 0.7,
    });
    expect(body.max_tokens).toBe(512);
    expect(body.temperature).toBe(0.7);
    expect(body).not.toHaveProperty("max_completion_tokens");
  });

  it("omits temperature when the caller didn't set one", () => {
    const body = chatCompletionBody("openrouter", { model: "m", messages, maxTokens: 1 });
    expect(body).not.toHaveProperty("temperature");
  });
});

describe("chatCompletionBody — Google Gemini", () => {
  it("drops temperature on gemini-4-* models (which reject deprecated sampling params with HTTP 400)", () => {
    const body = chatCompletionBody("gemini", {
      model: "gemini-4-argon",
      messages,
      maxTokens: 1024,
      temperature: 0.8,
    });
    expect(body.max_tokens).toBe(1024);
    expect(body).not.toHaveProperty("temperature");
  });

  it("preserves temperature on non-Gemini-4 models", () => {
    const body = chatCompletionBody("gemini", {
      model: "gemini-3.1-flash-lite",
      messages,
      maxTokens: 512,
      temperature: 0.7,
    });
    expect(body.max_tokens).toBe(512);
    expect(body.temperature).toBe(0.7);
  });
});

