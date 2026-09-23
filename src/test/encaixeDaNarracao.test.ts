import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cortarTexto,
  orcamentoDePalavras,
  palavrasQueCabem,
  passouDoTempo,
  velocidadeParaPreencher,
} from "../../cf-shared/encaixeDaNarracao";
import { onRequest } from "../../functions/api/hyperframes-tts";

// O tempo escolhido no Studio é a lei: 4 s de vídeo têm 4 s de fala e de
// legenda, 20 s têm 20 s. Estes testes protegem o encaixe da fala no tempo —
// o texto é que se ajusta, e não o vídeo que cresce.

describe("o orçamento de palavras", () => {
  it("cresce com a duração e nunca é zero", () => {
    expect(orcamentoDePalavras(4)).toBe(9);
    expect(orcamentoDePalavras(20)).toBe(49);
    expect(orcamentoDePalavras(0)).toBe(1);
  });
});

describe("cortarTexto", () => {
  const texto = "Primeira frase curta aqui. Segunda frase também curta. Terceira frase que sobra no fim.";

  it("não mexe no que já cabe", () => {
    expect(cortarTexto(texto, 50)).toBe(texto);
  });

  it("prefere terminar numa frase inteira quando ela aproveita o limite", () => {
    expect(cortarTexto(texto, 9)).toBe("Primeira frase curta aqui. Segunda frase também curta.");
  });

  it("corta na palavra e fecha com ponto quando a frase inteira desperdiçaria o tempo", () => {
    expect(cortarTexto("uma duas três quatro cinco seis sete oito nove dez, onze doze.", 10)).toBe(
      "uma duas três quatro cinco seis sete oito nove dez.",
    );
  });
});

describe("medição da fala", () => {
  const palavras = [
    { palavra: "a", inicio: 0, fim: 1 },
    { palavra: "b", inicio: 1, fim: 2 },
    { palavra: "c", inicio: 2, fim: 3.9 },
  ];

  it("conta só as palavras que terminam antes do fim menos a folga", () => {
    expect(palavrasQueCabem(palavras, 4)).toBe(2);
    expect(palavrasQueCabem(palavras, 4.3)).toBe(3);
  });

  it("passouDoTempo reconhece a fala que invade o fim", () => {
    expect(passouDoTempo(3.9, 4)).toBe(true);
    expect(passouDoTempo(3.7, 4)).toBe(false);
  });

  it("só desacelera, até 20%, e só quando falta bastante", () => {
    expect(velocidadeParaPreencher(19, 20)).toBeNull();
    expect(velocidadeParaPreencher(17, 20)).toBe("-13%");
    expect(velocidadeParaPreencher(5, 20)).toBe("-20%");
  });
});

// ── A rota, com um container de mentira que fala 2 palavras por segundo ──

const PALAVRA_S = 0.5;

function containerFalso() {
  const pedidos: Array<{ text: string; rate?: string }> = [];
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { text: string; rate?: string };
    pedidos.push(body);
    const lento = body.rate ? 1 / (1 + Number(body.rate.replace("%", "")) / 100) : 1;
    const palavras = body.text.split(" ").filter(Boolean);
    const words = palavras.map((palavra, i) => ({
      palavra,
      inicio: i * PALAVRA_S * lento,
      fim: (i + 1) * PALAVRA_S * lento,
    }));
    const seconds = words.length ? words[words.length - 1].fim + 0.05 : 0;
    return new Response(
      JSON.stringify({
        audioBase64: "AAAA",
        seconds,
        voice: "francisca",
        captions: [{ texto: body.text, inicio: 0, fim: seconds }],
        words,
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  return { pedidos, fetchMock };
}

function chamar(corpo: Record<string, unknown>) {
  const put = vi.fn(async () => ({}));
  const env = {
    MCP_ACCESS_TOKEN: "tok",
    HYPERFRAMES_ENABLED: "true",
    HYPERFRAMES_WORKER_URL: "https://renderer.test",
    HYPERFRAMES_SECRET: "seg",
    PMIA_MEDIA: { put },
  };
  const request = new Request("https://app.test/api/hyperframes-tts", {
    method: "POST",
    headers: { authorization: "Bearer tok", "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  return onRequest({ request, env: env as never });
}

const frases = (n: number) =>
  Array.from({ length: n }, (_, i) => `Frase número ${i + 1} do roteiro.`).join(" ");

describe("rota de narração com duração escolhida", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("roteiro longo para 4 s: a fala termina dentro dos 4 s e o texto usado volta", async () => {
    const { pedidos, fetchMock } = containerFalso();
    vi.stubGlobal("fetch", fetchMock);
    const r = await chamar({ text: frases(10), voice: "francisca", targetSeconds: 4 });
    const data = (await r.json()) as Record<string, unknown>;
    expect(r.status).toBe(200);
    expect(Number(data.seconds)).toBeLessThanOrEqual(4 - 0.3 + 0.05);
    expect(data.trimmed).toBe(true);
    expect(Number(data.wordsUsed)).toBeLessThan(Number(data.wordsOriginal));
    // A legenda devolvida é do texto que de fato foi falado.
    expect((data.captions as Array<{ texto: string }>)[0].texto).toBe(data.textUsed);
    expect(pedidos.length).toBeGreaterThanOrEqual(2);
  });

  it("roteiro curto para 20 s: não corta nada e tenta falar mais devagar", async () => {
    const { pedidos, fetchMock } = containerFalso();
    vi.stubGlobal("fetch", fetchMock);
    const texto = frases(5); // 20 palavras ≈ 10 s na voz de teste
    const r = await chamar({ text: texto, voice: "francisca", targetSeconds: 20 });
    const data = (await r.json()) as Record<string, unknown>;
    expect(data.trimmed).toBe(false);
    expect(data.textUsed).toBe(texto);
    expect(pedidos.some((p) => p.rate === "-20%")).toBe(true);
    expect(Number(data.seconds)).toBeGreaterThan(12);
    expect(Number(data.seconds)).toBeLessThanOrEqual(20);
  });

  it("sem duração, a fala sai do tamanho do texto, como antes", async () => {
    const { pedidos, fetchMock } = containerFalso();
    vi.stubGlobal("fetch", fetchMock);
    const texto = frases(10);
    const r = await chamar({ text: texto, voice: "francisca" });
    const data = (await r.json()) as Record<string, unknown>;
    expect(pedidos).toHaveLength(1);
    expect(data.trimmed).toBe(false);
    expect(data.textUsed).toBe(texto);
  });
});
