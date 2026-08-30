import { describe, it, expect } from "vitest";
// Importa direto do Worker: types.ts não depende de nada da Cloudflare, então
// a lógica continua testável pela suíte do aplicativo mesmo o Worker tendo
// grafo de build próprio.
import { declaredLength } from "../../workers/hyperframes/src/types";

describe("declaredLength", () => {
  it("aceita o tamanho que o container declarou", () => {
    expect(declaredLength("196636")).toBe(196636);
  });

  it("sem cabeçalho utilizável, devolve null", () => {
    expect(declaredLength(null)).toBeNull();
    expect(declaredLength(undefined)).toBeNull();
    expect(declaredLength("")).toBeNull();
  });

  it("valor inutilizável NÃO vira tamanho — truncar em silêncio é pior que falhar", () => {
    // FixedLengthStream com tamanho errado corta o vídeo sem erro nenhum.
    // Devolver null faz o R2 reclamar de forma clara, que é o mal menor.
    for (const v of ["abc", "0", "-5", "12.5", "NaN", "Infinity", " "]) {
      expect(declaredLength(v), v).toBeNull();
    }
  });

  it("vídeo grande continua válido", () => {
    expect(declaredLength("524288000")).toBe(524288000);
  });
});
