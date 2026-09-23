import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { enviarVideoAoYouTube, publishToYouTube } = vi.hoisted(() => ({
  enviarVideoAoYouTube: vi.fn(async () => ({ ok: true, videoId: "v" })),
  publishToYouTube: vi.fn(async () => ({ ok: true, videoId: "u" })),
}));
vi.mock("@/services/youtubeService", () => ({ enviarVideoAoYouTube, publishToYouTube }));
vi.mock("@/services/metaService", () => ({ publishToMeta: vi.fn() }));
vi.mock("@/services/linkedinService", () => ({ publishToLinkedIn: vi.fn() }));

import { publishToDirectTargets, LIMITE_PELO_SERVIDOR } from "@/services/directPublish";

// O YouTube recebe o ARQUIVO quando há um. O link só serve quando não há
// arquivo — vídeo gerado por IA, vindo da biblioteca.

const contas = { meta: [], linkedin: [], youtube: [{ id: "yt-1", label: "SmartphoneCerto" }] } as never;
const arquivo = () => new File([new Uint8Array(8)], "v.mp4", { type: "video/mp4" });

beforeEach(() => {
  enviarVideoAoYouTube.mockClear();
  publishToYouTube.mockClear();
});

describe("publicação direta no YouTube", () => {
  it("com arquivo do aparelho, envia o arquivo — sem precisar de link", async () => {
    const linhas = await publishToDirectTargets({
      selected: ["youtube:yt-1"], accounts: contas, metaTargets: {}, message: "Título\ncorpo", media: [], videoFile: arquivo(),
    });
    expect(enviarVideoAoYouTube).toHaveBeenCalledTimes(1);
    expect(publishToYouTube).not.toHaveBeenCalled();
    expect(linhas[0]).toMatchObject({ ok: true });
  });

  it("com arquivo E link, ainda prefere o arquivo — o link passa pelo teto de 95 MB", async () => {
    await publishToDirectTargets({
      selected: ["youtube:yt-1"], accounts: contas, metaTargets: {}, message: "T",
      media: [{ url: "https://cdn/v.mp4", type: "video" }], videoFile: arquivo(),
    });
    expect(enviarVideoAoYouTube).toHaveBeenCalledTimes(1);
    expect(publishToYouTube).not.toHaveBeenCalled();
  });

  it("sem arquivo e com vídeo pequeno, usa o link como antes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 200, headers: { "content-length": "1000" } })));
    await publishToDirectTargets({
      selected: ["youtube:yt-1"], accounts: contas, metaTargets: {}, message: "T",
      media: [{ url: "https://cdn/v.mp4", type: "video" }],
    });
    expect(publishToYouTube).toHaveBeenCalledTimes(1);
    expect(enviarVideoAoYouTube).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("sem vídeo nenhum, diz por quê em vez de chamar a API", async () => {
    const linhas = await publishToDirectTargets({
      selected: ["youtube:yt-1"], accounts: contas, metaTargets: {}, message: "T", media: [],
    });
    expect(linhas[0]).toMatchObject({ ok: false, detail: expect.stringMatching(/precisa de um vídeo/) });
  });
});

// VÍDEO JÁ HOSPEDADO E GRANDE.
//
// Escolhido na Biblioteca, o vídeo chega como link, sem arquivo. O caminho era
// sempre o do servidor, que baixa tudo para a memória e recusa acima de ~95 MB
// — "Vídeo muito grande para publicar no YouTube por aqui".

describe("vídeo da Biblioteca", () => {
  const link = "https://multipost-ai-suite.pages.dev/media/hf/custo.mp4";
  const publicar = () =>
    publishToDirectTargets({
      selected: ["youtube:yt-1"], accounts: contas, metaTargets: {}, message: "T",
      media: [{ url: link, type: "video" }],
    });

  /** Responde ao HEAD com `tamanho` e ao GET com um vídeo pequeno qualquer. */
  function origem(tamanho: number | null, baixavel = true) {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "HEAD") {
        return new Response(null, { status: 200, headers: tamanho === null ? {} : { "content-length": String(tamanho) } });
      }
      if (!baixavel) throw new TypeError("Failed to fetch");
      return new Response(new Blob([new Uint8Array(16)], { type: "video/mp4" }), { status: 200 });
    }));
  }

  afterEach(() => vi.unstubAllGlobals());

  it("acima do limite do servidor, o celular baixa e envia direto", async () => {
    origem(250 * 1024 * 1024);
    await publicar();
    expect(enviarVideoAoYouTube).toHaveBeenCalledTimes(1);
    const [arquivo] = enviarVideoAoYouTube.mock.calls[0] as unknown as [File];
    expect(arquivo).toBeInstanceOf(File);
    expect(arquivo.type).toBe("video/mp4");
    expect(publishToYouTube).not.toHaveBeenCalled();
  });

  it("pequeno, vai pelo servidor — mais leve para o celular", async () => {
    origem(LIMITE_PELO_SERVIDOR - 1);
    await publicar();
    expect(publishToYouTube).toHaveBeenCalledTimes(1);
    expect(enviarVideoAoYouTube).not.toHaveBeenCalled();
  });

  it("tamanho desconhecido vai pelo navegador — é o lado seguro", async () => {
    origem(null);
    await publicar();
    expect(enviarVideoAoYouTube).toHaveBeenCalledTimes(1);
  });

  it("se a origem não deixar baixar, cai no servidor como antes", async () => {
    origem(250 * 1024 * 1024, false);
    await publicar();
    expect(publishToYouTube).toHaveBeenCalledTimes(1);
    expect(enviarVideoAoYouTube).not.toHaveBeenCalled();
  });
});
