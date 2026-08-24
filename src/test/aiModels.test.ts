import { describe, it, expect } from "vitest";
import {
  DEFAULT_SERVER_MODEL,
  isPremiumModel,
  openRouterIdFor,
  resolveServerModel,
} from "../../cf-shared/aiModels";

describe("resolveServerModel", () => {
  it("sem configuração, usa o modelo BARATO — o servidor não escolhe caro sozinho", () => {
    // Quem paga a conta é o dono, não quem escreveu o código nem a IA que
    // chamou a ferramenta.
    const r = resolveServerModel(undefined);
    expect(r.model).toBe(DEFAULT_SERVER_MODEL);
    expect(r.premium).toBe(false);
    expect(r.notice).toBeUndefined();
  });

  it("campo vazio ou só espaços também cai no barato", () => {
    expect(resolveServerModel("").model).toBe(DEFAULT_SERVER_MODEL);
    expect(resolveServerModel("   ").model).toBe(DEFAULT_SERVER_MODEL);
  });

  it("modelo caro só entra quando o dono escreveu o nome — e vem com aviso", () => {
    const r = resolveServerModel("gpt-5.6-terra");
    expect(r.model).toBe("gpt-5.6-terra");
    expect(r.premium).toBe(true);
    expect(r.notice).toMatch(/10x/);
  });

  it("Sol também é tratado como caro", () => {
    expect(resolveServerModel("gpt-5.6-sol").premium).toBe(true);
  });

  it("nome com erro de digitação NÃO vira modelo caro por acidente", () => {
    // Um typo virando "usa o mais caro" seria exatamente o acidente que este
    // módulo existe para evitar.
    const r = resolveServerModel("gpt-5.6-terraa");
    expect(r.premium).toBe(false);
    expect(r.notice).toBeUndefined();
  });
});

describe("isPremiumModel", () => {
  it("reconhece o caro mesmo com o prefixo do OpenRouter", () => {
    expect(isPremiumModel("openai/gpt-5.6-terra")).toBe(true);
    expect(isPremiumModel("GPT-5.6-Terra")).toBe(true);
  });

  it("o padrão barato não é premium", () => {
    expect(isPremiumModel(DEFAULT_SERVER_MODEL)).toBe(false);
  });
});

describe("openRouterIdFor", () => {
  it("prefixa com o fornecedor quando falta", () => {
    expect(openRouterIdFor("gpt-5.6-luna")).toBe("openai/gpt-5.6-luna");
  });

  it("respeita um id que já veio completo", () => {
    expect(openRouterIdFor("anthropic/claude-x")).toBe("anthropic/claude-x");
  });

  it("nunca devolve openrouter/auto — roteamento automático pode escolher um modelo caro", () => {
    // O dono não consegue prever no extrato o que o "auto" escolheu.
    expect(openRouterIdFor(DEFAULT_SERVER_MODEL)).not.toContain("auto");
  });
});
