import { afterEach, describe, expect, it, vi } from "vitest";
import { callTool } from "../../functions/_middleware";
import { buildComposition, duracaoDoHtml } from "../../cf-shared/hyperframesTemplates";

// Um projeto criado pelo MCP abria no Studio com a duração do projeto anterior:
// o vídeo de 30 s aparecia como 60 s, e salvar dali sobrescrevia o vídeo. O
// MCP passa a gravar o mesmo estado que o Studio salva.

describe("create_hyperframes_composition grava o estado do Studio", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("o projeto leva studio-state.json com a duração, as cenas e a narração pedidas", async () => {
    let corpo: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        corpo = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ project: { id: "p1" } }), { status: 200 });
      }),
    );
    await callTool(
      { MCP_ACCESS_TOKEN: "tok" } as never,
      "create_hyperframes_composition",
      {
        title: "Teste",
        duration_seconds: 30,
        narration_url: "https://app.test/n.mp3",
        narration_seconds: 29.5,
        captions: [{ texto: "Olá mundo", inicio: 0.1, fim: 1 }],
        scenes: [{ headline: "Cena um", media_url: "https://app.test/a.webp" }, { headline: "Fim" }],
      },
      "https://app.test",
    );
    const files = corpo.files as Record<string, string>;
    const estado = JSON.parse(files["studio-state.json"]);
    expect(estado.duracao).toBe(30);
    expect(estado.narrationUrl).toBe("https://app.test/n.mp3");
    expect(estado.narrationSeconds).toBe(29.5);
    expect(estado.legendasCronometradas).toEqual([{ texto: "Olá mundo", inicio: 0.1, fim: 1 }]);
    expect(estado.scenes.map((c: { headline: string }) => c.headline)).toEqual(["Cena um", "Fim"]);
    expect(duracaoDoHtml(String(corpo.html))).toBe(30);
  });
});

describe("duracaoDoHtml", () => {
  it("lê a duração do raiz, não a de uma cena", () => {
    const html = buildComposition("short-video-v1", { title: "T", width: 1080, height: 1920, durationSeconds: 30 });
    expect(duracaoDoHtml(html)).toBe(30);
    expect(duracaoDoHtml('<div data-duration="6"></div>')).toBe(0);
    expect(duracaoDoHtml(undefined)).toBe(0);
  });
});
