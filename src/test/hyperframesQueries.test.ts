import { describe, it, expect, vi, beforeEach } from "vitest";

const generateServerText = vi.fn();
vi.mock("../../cf-shared/serverAi", () => ({
  generateServerText: (...a: unknown[]) => generateServerText(...a),
}));

const { parseQueries, translateSceneQueries } = await import("../../cf-shared/hyperframesQueries");

const CENAS = ["O novo celular chegou. A câmera melhorou muito.", "O preço assustou.", "Vale a pena trocar?"];

beforeEach(() => vi.clearAllMocks());

describe("parseQueries", () => {
  it("lê o array mesmo com texto ou cerca de código em volta", () => {
    // Pedir "responda só o JSON" não garante que venha só o JSON.
    const respostas = [
      '["woman using phone","price tag closeup","hand holding smartphone"]',
      '```json\n["woman using phone","price tag closeup","hand holding smartphone"]\n```',
      'Claro! Aqui estão:\n["woman using phone","price tag closeup","hand holding smartphone"]\nEspero ter ajudado.',
    ];
    for (const r of respostas) expect(parseQueries(r, 3), r.slice(0, 20)).toHaveLength(3);
  });

  it("RECUSA BUSCA REPETIDA — era isso que deixava cena sem imagem", () => {
    // Duas cenas pedindo a mesma foto: a de-duplicação da busca entrega a
    // primeira e deixa a segunda vazia. Melhor recusar e usar a reserva.
    expect(parseQueries('["city street","city street","office desk"]', 3)).toBeNull();
    expect(parseQueries('["City Street","city street","office desk"]', 3)).toBeNull();
  });

  it("recusa quando vieram menos buscas que cenas", () => {
    // Aceitar a lista curta deixaria a última cena sem imagem por causa do
    // próprio conserto.
    expect(parseQueries('["city street","office desk"]', 3)).toBeNull();
  });

  it("resposta ilegível não vira exceção, vira null", () => {
    for (const r of ["", "não consegui", "{}", "[", "[1,2,"]) expect(parseQueries(r, 2), r).toBeNull();
  });

  it("sobra de itens é cortada no número de cenas", () => {
    expect(parseQueries('["a b","c d","e f","g h"]', 2)).toEqual(["a b", "c d"]);
  });
});

describe("translateSceneQueries", () => {
  it("devolve uma busca em inglês por cena", async () => {
    generateServerText.mockResolvedValue('["hand holding smartphone","price tag closeup","person thinking choice"]');
    const r = await translateSceneQueries({ openai: "sk-x" }, "celular novo", CENAS);
    expect(r).toEqual(["hand holding smartphone", "price tag closeup", "person thinking choice"]);
  });

  it("SEMPRE NO MODELO BARATO, mesmo com um caro configurado", async () => {
    // Traduzir cinco frases não fica melhor num modelo dez vezes mais caro —
    // e quem paga a conta é o dono do aplicativo.
    generateServerText.mockResolvedValue('["a b","c d","e f"]');
    await translateSceneQueries({ openai: "sk-x" }, "tema", CENAS);
    expect(generateServerText.mock.calls[0][0].model).toBe("gpt-5.6-luna");
  });

  it("sem chave de IA, nem tenta — e não estoura", async () => {
    expect(await translateSceneQueries({}, "tema", CENAS)).toBeNull();
    expect(generateServerText).not.toHaveBeenCalled();
  });

  it("PROVEDOR FORA DO AR NÃO DERRUBA A MONTAGEM DAS CENAS", async () => {
    // Falhar aqui só significa cair no caminho determinístico: pior busca,
    // mas o usuário continua conseguindo montar o vídeo.
    generateServerText.mockRejectedValue(new Error("502 do provedor"));
    await expect(translateSceneQueries({ openai: "sk-x" }, "tema", CENAS)).resolves.toBeNull();
  });

  it("o pedido diz ao modelo que a busca é em inglês e sem marca", async () => {
    // São as duas causas de busca vazia num acervo CC0: idioma errado e nome
    // de produto que banco de imagem gratuito não tem.
    generateServerText.mockResolvedValue('["a b","c d","e f"]');
    await translateSceneQueries({ openai: "sk-x" }, "iPhone 17", CENAS);
    const prompt = generateServerText.mock.calls[0][1] as string;
    expect(prompt).toMatch(/EM INGLÊS/);
    expect(prompt).toMatch(/NADA de marca/);
  });
});
