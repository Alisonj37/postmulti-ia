import { describe, it, expect } from "vitest";
import {
  VEO_MAX_FIRST_LAST_IMAGES,
  VEO_MAX_REFERENCE_IMAGES,
  planVeoGeneration,
} from "../../cf-shared/kieai";

const img = (n: number) => `https://cdn/foto${n}.jpg`;

describe("planVeoGeneration", () => {
  it("sem imagem, é texto para vídeo", () => {
    expect(planVeoGeneration([])).toEqual({ generationType: "TEXT_2_VIDEO", imageUrls: [] });
    expect(planVeoGeneration(undefined).generationType).toBe("TEXT_2_VIDEO");
  });

  it("com imagens, marca REFERENCE_2_VIDEO — é o que preserva o rosto", () => {
    // Sem generationType a API não trata as imagens como referência de
    // identidade, e o vídeo sai com outra pessoa. Era o bug.
    const plano = planVeoGeneration([img(1), img(2)]);
    expect(plano.generationType).toBe("REFERENCE_2_VIDEO");
    expect(plano.imageUrls).toEqual([img(1), img(2)]);
  });

  it("aceita o limite de 3 referências", () => {
    expect(planVeoGeneration([img(1), img(2), img(3)]).imageUrls).toHaveLength(VEO_MAX_REFERENCE_IMAGES);
  });

  it("mais de 3 é erro explícito, não uma lista cortada em silêncio", () => {
    // Quem mandou cinco escolheu cinco. Gerar com três sem avisar entregaria
    // um vídeo diferente do pedido sem a pessoa saber por quê.
    expect(() => planVeoGeneration([img(1), img(2), img(3), img(4), img(5)])).toThrow(/máximo 3/i);
    expect(() => planVeoGeneration([img(1), img(2), img(3), img(4), img(5)])).toThrow(/você enviou 5/i);
  });

  it("modo primeiro/último quadro aceita até 2", () => {
    const plano = planVeoGeneration([img(1), img(2)], "first_last");
    expect(plano.generationType).toBe("FIRST_AND_LAST_FRAMES_2_VIDEO");
    expect(VEO_MAX_FIRST_LAST_IMAGES).toBe(2);
  });

  it("primeiro/último com 3 imagens é erro", () => {
    expect(() => planVeoGeneration([img(1), img(2), img(3)], "first_last")).toThrow(/máximo 2/i);
  });

  it("URL vazia ou só espaço não conta como imagem", () => {
    // Um campo em branco na tela não pode fazer o pedido virar REFERENCE_2_VIDEO
    // sem imagem nenhuma — a API recusaria.
    expect(planVeoGeneration(["", "   "]).generationType).toBe("TEXT_2_VIDEO");
  });

  it("espaços em volta da URL são aparados", () => {
    expect(planVeoGeneration([`  ${img(1)}  `]).imageUrls).toEqual([img(1)]);
  });
});
