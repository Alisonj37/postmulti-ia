import { describe, it, expect, vi, beforeEach } from "vitest";

const { enviarVideoAoYouTube, publishToYouTube } = vi.hoisted(() => ({
  enviarVideoAoYouTube: vi.fn(async () => ({ ok: true, videoId: "v" })),
  publishToYouTube: vi.fn(async () => ({ ok: true, videoId: "u" })),
}));
vi.mock("@/services/youtubeService", () => ({ enviarVideoAoYouTube, publishToYouTube }));
vi.mock("@/services/metaService", () => ({ publishToMeta: vi.fn() }));
vi.mock("@/services/linkedinService", () => ({ publishToLinkedIn: vi.fn() }));

import { publishToDirectTargets } from "@/services/directPublish";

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

  it("sem arquivo, usa o link como antes", async () => {
    await publishToDirectTargets({
      selected: ["youtube:yt-1"], accounts: contas, metaTargets: {}, message: "T",
      media: [{ url: "https://cdn/v.mp4", type: "video" }],
    });
    expect(publishToYouTube).toHaveBeenCalledTimes(1);
    expect(enviarVideoAoYouTube).not.toHaveBeenCalled();
  });

  it("sem vídeo nenhum, diz por quê em vez de chamar a API", async () => {
    const linhas = await publishToDirectTargets({
      selected: ["youtube:yt-1"], accounts: contas, metaTargets: {}, message: "T", media: [],
    });
    expect(linhas[0]).toMatchObject({ ok: false, detail: expect.stringMatching(/precisa de um vídeo/) });
  });
});
