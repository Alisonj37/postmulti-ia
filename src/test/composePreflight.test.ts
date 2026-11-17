import { describe, it, expect } from "vitest";
import {
  MAX_HASHTAGS,
  firstBlocker,
  hasBlockers,
  runComposePreflight,
  type ComposePreflightInput,
} from "../../cf-shared/composePreflight";

const AGORA = new Date("2026-08-09T12:00:00.000Z");

/** Um post que passaria: texto, um perfil, imagem anexada. */
function base(over: Partial<ComposePreflightInput> = {}): ComposePreflightInput {
  return {
    content: "Lançamos o fone novo.",
    accountCount: 1,
    channelTexts: [{ channel: "instagram", text: "Lançamos o fone novo." }],
    mediaKind: "image",
    platformNames: ["Instagram"],
    requiresVideo: false,
    isCarousel: false,
    carouselSlideCount: 0,
    hashtagCount: 3,
    intent: "now",
    now: AGORA,
    ...over,
  };
}

const mensagens = (input: ComposePreflightInput) => runComposePreflight(input).map((i) => i.message);

describe("o post pronto passa limpo", () => {
  it("nada a dizer quando está tudo certo — o painel não pode virar ruído", () => {
    expect(runComposePreflight(base())).toEqual([]);
  });
});

describe("bloqueios", () => {
  it("sem texto", () => {
    const r = runComposePreflight(base({ content: "   " }));
    expect(hasBlockers(r)).toBe(true);
    expect(firstBlocker(r)).toMatch(/sem texto/i);
  });

  it("Story (Facebook ou Instagram) aceita publicação sem texto, mas exige mídia", () => {
    const okSemTexto = runComposePreflight(
      base({ content: "   ", isStory: true, platformNames: ["Facebook"], mediaKind: "image", channelTexts: [] }),
    );
    expect(hasBlockers(okSemTexto)).toBe(false);

    const semMidia = runComposePreflight(
      base({ content: "Texto qualquer", isStory: true, platformNames: ["Facebook"], mediaKind: "none", channelTexts: [] }),
    );
    expect(hasBlockers(semMidia)).toBe(true);
    expect(firstBlocker(semMidia)).toMatch(/Story exige uma imagem ou vídeo/i);
  });

  it("sem perfil escolhido", () => {
    expect(hasBlockers(runComposePreflight(base({ accountCount: 0, channelTexts: [] })))).toBe(true);
  });

  it("Instagram sem mídia — a Meta recusa post de feed sem imagem", () => {
    const r = runComposePreflight(base({ mediaKind: "none" }));
    expect(firstBlocker(r)).toMatch(/imagem ou vídeo/i);
  });

  it("outra rede sem mídia publica normal", () => {
    const r = runComposePreflight(
      base({ mediaKind: "none", platformNames: ["LinkedIn"], channelTexts: [{ channel: "linkedin", text: "Texto." }] }),
    );
    expect(hasBlockers(r)).toBe(false);
  });

  it("formato exige vídeo e veio imagem — diz qual é o caso", () => {
    expect(firstBlocker(runComposePreflight(base({ requiresVideo: true })))).toMatch(/mídia anexada é imagem/i);
    expect(
      firstBlocker(
        runComposePreflight(
          base({ requiresVideo: true, mediaKind: "none", platformNames: ["TikTok"], channelTexts: [{ channel: "tiktok", text: "Texto." }] }),
        ),
      ),
    ).toMatch(/não há nenhum/i);
  });

  it("vídeo anexado satisfaz o formato que exige vídeo", () => {
    expect(hasBlockers(runComposePreflight(base({ requiresVideo: true, mediaKind: "video" })))).toBe(false);
  });

  it("carrossel sem os slides prontos", () => {
    const r = runComposePreflight(base({ isCarousel: true, carouselSlideCount: 1 }));
    expect(firstBlocker(r)).toMatch(/carrossel/i);
    expect(hasBlockers(runComposePreflight(base({ isCarousel: true, carouselSlideCount: 2 })))).toBe(false);
  });

  it("agendar sem data", () => {
    expect(firstBlocker(runComposePreflight(base({ intent: "schedule" })))).toMatch(/data do agendamento/i);
  });

  it("agendar para um horário que já passou — o engano de deixar a hora padrão", () => {
    const passado = new Date("2026-08-09T09:00:00.000Z");
    expect(firstBlocker(runComposePreflight(base({ intent: "schedule", scheduledAt: passado })))).toMatch(/já passou/i);
  });

  it("agendar para o futuro passa", () => {
    const futuro = new Date("2026-08-10T09:00:00.000Z");
    expect(hasBlockers(runComposePreflight(base({ intent: "schedule", scheduledAt: futuro })))).toBe(false);
  });

  it("data no futuro não bloqueia quem só quer publicar agora", () => {
    expect(hasBlockers(runComposePreflight(base({ intent: "now", scheduledAt: null })))).toBe(false);
  });

  it("não repete 'falta mídia' e 'falta vídeo' para o mesmo buraco", () => {
    // Os dois são verdade ao mesmo tempo; dizer as duas coisas encheria o
    // painel sem ajudar a consertar.
    const r = runComposePreflight(base({ requiresVideo: true, mediaKind: "none" }));
    expect(r.filter((i) => i.level === "block")).toHaveLength(1);
  });

  it("três problemas de uma vez, não um por clique", () => {
    // Era exatamente isso que os toasts soltos escondiam.
    const r = runComposePreflight(base({ content: "", accountCount: 0, mediaKind: "none", channelTexts: [] }));
    expect(r.filter((i) => i.level === "block").length).toBeGreaterThanOrEqual(3);
  });
});

describe("avisos — pioram o post, mas a decisão continua sendo de quem publica", () => {
  it("URL numa legenda de Instagram não bloqueia, avisa", () => {
    const r = runComposePreflight(
      base({ channelTexts: [{ channel: "instagram", text: "Confira https://loja.com/x" }] }),
    );
    expect(hasBlockers(r)).toBe(false);
    expect(r.some((i) => i.level === "warn" && /clicável/i.test(i.message))).toBe(true);
  });

  it("cada canal é conferido com o texto DELE", () => {
    // Com variação por rede, conferir o texto base esconderia o problema.
    const r = mensagens(
      base({
        platformNames: ["Instagram", "X"],
        channelTexts: [
          { channel: "instagram", text: "Legenda limpa, link na bio." },
          { channel: "x", text: `${"palavra ".repeat(60)}fim` },
        ],
      }),
    );
    expect(r.some((m) => /limite de 270/.test(m))).toBe(true);
    expect(r.some((m) => /clicável/.test(m))).toBe(false);
  });

  it("hashtags acima do limite do Instagram", () => {
    const r = runComposePreflight(base({ hashtagCount: MAX_HASHTAGS + 1 }));
    expect(hasBlockers(r)).toBe(false);
    expect(r.some((i) => /hashtags/i.test(i.message))).toBe(true);
  });

  it("o mesmo tanto de hashtags fora do Instagram não vira aviso", () => {
    const r = runComposePreflight(
      base({ hashtagCount: MAX_HASHTAGS + 1, platformNames: ["LinkedIn"], channelTexts: [{ channel: "linkedin", text: "Texto." }] }),
    );
    expect(r).toEqual([]);
  });
});

describe("firstBlocker", () => {
  it("ignora aviso e devolve o bloqueio", () => {
    const r = runComposePreflight(
      base({ content: "", channelTexts: [{ channel: "instagram", text: "https://loja/x" }] }),
    );
    expect(firstBlocker(r)).toMatch(/sem texto/i);
  });

  it("sem bloqueio, devolve null", () => {
    expect(firstBlocker(runComposePreflight(base()))).toBeNull();
  });
});
