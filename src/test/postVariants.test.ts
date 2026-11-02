import { describe, it, expect } from "vitest";
import {
  buildAdaptPrompt,
  cleanVariantText,
  groupAccountsByChannel,
  platformToChannel,
  splitPublishBatches,
} from "../../cf-shared/postVariants";
import { CHANNEL_CTA, checkChannelRules, trimToChannel } from "../../cf-shared/socialPost";

describe("platformToChannel", () => {
  it("traduz os nomes do Zernio para os canais das regras", () => {
    expect(platformToChannel("instagram")).toBe("instagram");
    expect(platformToChannel("linkedin")).toBe("linkedin");
  });

  it("twitter do Zernio é o canal x — o detalhe que quebraria em silêncio", () => {
    expect(platformToChannel("twitter")).toBe("x");
    expect(platformToChannel("x")).toBe("x");
  });

  it("aceita variação de caixa e espaço", () => {
    expect(platformToChannel(" Instagram ")).toBe("instagram");
  });

  it("plataforma desconhecida devolve null em vez de adivinhar", () => {
    expect(platformToChannel("threads")).toBeNull();
    expect(platformToChannel(undefined)).toBeNull();
  });
});

const CONTAS = [
  { _id: "a1", platform: "instagram" },
  { _id: "a2", platform: "instagram" },
  { _id: "a3", platform: "linkedin" },
  { _id: "a4", platform: "twitter" },
  { _id: "a5", platform: "threads" },
];

describe("groupAccountsByChannel", () => {
  it("junta contas da mesma rede num grupo só", () => {
    // Dois Instagram recebem o mesmo texto — o que muda é o destino, não a rede.
    const groups = groupAccountsByChannel(CONTAS, ["a1", "a2", "a3"]);
    const ig = groups.find((g) => g.channel === "instagram");
    expect(ig?.accountIds).toEqual(["a1", "a2"]);
    expect(groups).toHaveLength(2);
  });

  it("deixa de fora a plataforma que não tem regra", () => {
    // Um grupo "outros" receberia um texto adaptado para nada.
    expect(groupAccountsByChannel(CONTAS, ["a5"])).toEqual([]);
  });

  it("ignora id que não existe na lista de contas", () => {
    expect(groupAccountsByChannel(CONTAS, ["fantasma"])).toEqual([]);
  });

  it("sem seleção, sem grupos", () => {
    expect(groupAccountsByChannel(CONTAS, [])).toEqual([]);
  });
});

describe("splitPublishBatches", () => {
  it("sem variação, é uma publicação só — nada muda para quem não usa o recurso", () => {
    const b = splitPublishBatches(CONTAS, ["a1", "a3"], {});
    expect(b).toEqual([{ channel: null, accountIds: ["a1", "a3"] }]);
  });

  it("uma publicação por rede quando há variação", () => {
    const b = splitPublishBatches(CONTAS, ["a1", "a2", "a3"], {
      instagram: "Legenda do IG",
      linkedin: "Texto do LinkedIn",
    });
    expect(b).toEqual([
      { channel: "instagram", accountIds: ["a1", "a2"] },
      { channel: "linkedin", accountIds: ["a3"] },
    ]);
  });

  it("conta sem versão continua publicando com o texto base — não pode sumir em silêncio", () => {
    // a4 (X) não tem aba gerada, a5 (threads) nem canal tem: os dois entram
    // no lote do texto original em vez de deixarem de publicar.
    const b = splitPublishBatches(CONTAS, ["a1", "a4", "a5"], { instagram: "Legenda do IG" });
    expect(b).toEqual([
      { channel: "instagram", accountIds: ["a1"] },
      { channel: null, accountIds: ["a4", "a5"] },
    ]);
  });

  it("aba em branco não conta como versão", () => {
    // Apagar o texto da aba é o mesmo que não ter adaptado aquela rede.
    const b = splitPublishBatches(CONTAS, ["a1", "a3"], { instagram: "   ", linkedin: "Texto" });
    expect(b).toEqual([
      { channel: "linkedin", accountIds: ["a3"] },
      { channel: null, accountIds: ["a1"] },
    ]);
  });

  it("variação de rede que ninguém selecionou não vira publicação", () => {
    const b = splitPublishBatches(CONTAS, ["a3"], { instagram: "Sobra", linkedin: "Texto" });
    expect(b).toEqual([{ channel: "linkedin", accountIds: ["a3"] }]);
  });

  it("nenhum perfil selecionado, nenhuma publicação", () => {
    expect(splitPublishBatches(CONTAS, [], { instagram: "x" })).toEqual([]);
  });

  it("todo perfil selecionado aparece em exatamente um lote", () => {
    const selecionados = ["a1", "a2", "a3", "a4", "a5"];
    const b = splitPublishBatches(CONTAS, selecionados, { instagram: "IG", x: "X" });
    const todos = b.flatMap((batch) => batch.accountIds);
    expect([...todos].sort()).toEqual([...selecionados].sort());
    expect(new Set(todos).size).toBe(todos.length);
  });
});

describe("buildAdaptPrompt", () => {
  const base = "Lançamos o novo fone com 30 horas de bateria.";

  it("adapta o texto existente em vez de pedir um novo — a decisão editorial é da pessoa", () => {
    const p = buildAdaptPrompt({ baseText: base, channel: "linkedin" });
    expect(p).toContain("Adapte o texto");
    expect(p).toContain(base);
  });

  it("Instagram: proíbe URL e manda para o link da bio", () => {
    const p = buildAdaptPrompt({ baseText: base, channel: "instagram", linkUrl: "https://loja/x" });
    expect(p).toContain("Não inclua nenhuma URL");
    expect(p).not.toContain("https://loja/x");
    expect(p).toContain("link da bio");
  });

  it("Facebook: passa o link para ser usado", () => {
    const p = buildAdaptPrompt({ baseText: base, channel: "facebook", linkUrl: "https://loja/x" });
    expect(p).toContain("https://loja/x");
  });

  it("leva o limite do canal", () => {
    expect(buildAdaptPrompt({ baseText: base, channel: "x" })).toContain(String(CHANNEL_CTA.x.maxChars));
  });

  it("proíbe inventar dado que não está no original", () => {
    expect(buildAdaptPrompt({ baseText: base, channel: "facebook" })).toMatch(/não invente/i);
  });

  it("respeita o idioma escolhido quando languagePromptName é informado", () => {
    const promptHt = buildAdaptPrompt({
      baseText: base,
      channel: "instagram",
      languagePromptName: "Kreyòl Ayisyen (Haitian Creole)",
    });
    expect(promptHt).toContain("em Kreyòl Ayisyen (Haitian Creole)");
  });
});

describe("cleanVariantText", () => {
  it("tira o anúncio que o modelo põe antes do post", () => {
    expect(cleanVariantText("Aqui está o post adaptado:\nTexto de verdade.")).toBe("Texto de verdade.");
    expect(cleanVariantText("Claro, segue a versão:\nOutro texto.")).toBe("Outro texto.");
  });

  it("tira aspas que envolvem o texto inteiro", () => {
    expect(cleanVariantText('"Texto entre aspas"')).toBe("Texto entre aspas");
    expect(cleanVariantText("“Aspas curvas”")).toBe("Aspas curvas");
  });

  it("não estraga texto que só tem dois-pontos no meio", () => {
    const t = "Novidade: o fone chegou.";
    expect(cleanVariantText(t)).toBe(t);
  });

  it("não come aspas que fazem parte do conteúdo", () => {
    const t = 'Ele disse "incrível" sobre o som.';
    expect(cleanVariantText(t)).toBe(t);
  });
});

describe("variação pronta para publicar", () => {
  it("passa pelas regras do canal depois de cortada no limite", () => {
    const longo = `${"palavra ".repeat(80)}fim`;
    const pronto = trimToChannel(cleanVariantText(longo), "x");
    expect(checkChannelRules(pronto, "x")).toEqual([]);
  });

  it("URL numa legenda de Instagram é acusada", () => {
    expect(checkChannelRules("Confira https://loja/x", "instagram").length).toBe(1);
  });
});
