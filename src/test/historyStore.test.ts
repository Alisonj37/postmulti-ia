import { describe, it, expect } from "vitest";
import { isFailedEntry } from "../../cf-shared/historyStore";

describe("isFailedEntry", () => {
  it("é falha quando nenhum destino publicou", () => {
    expect(isFailedEntry({ success: { facebook: false, instagram: false } })).toBe(true);
  });

  it("publicação parcial NÃO é falha", () => {
    // O registro é a prova de que o post existe no Instagram; apagá-lo
    // esconderia uma publicação real.
    expect(isFailedEntry({ success: { facebook: false, instagram: true } })).toBe(false);
  });

  it("tudo certo não é falha", () => {
    expect(isFailedEntry({ success: { facebook: true } })).toBe(false);
  });

  it("sem mapa de sucesso, decide pelos erros", () => {
    expect(isFailedEntry({ errors: { facebook: "token inválido" } })).toBe(true);
    expect(isFailedEntry({})).toBe(false);
  });
});
