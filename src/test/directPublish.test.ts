import { describe, it, expect, vi, beforeEach } from "vitest";

const publishToMeta = vi.fn();
const publishToYouTube = vi.fn();
const publishToLinkedIn = vi.fn();
const scheduleDirectPost = vi.fn();

vi.mock("@/services/metaService", () => ({ publishToMeta: (...a: unknown[]) => publishToMeta(...a) }));
vi.mock("@/services/youtubeService", () => ({ publishToYouTube: (...a: unknown[]) => publishToYouTube(...a) }));
vi.mock("@/services/linkedinService", () => ({ publishToLinkedIn: (...a: unknown[]) => publishToLinkedIn(...a) }));
vi.mock("@/services/scheduledPostsService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/scheduledPostsService")>();
  return {
    ...actual,
    scheduleDirectPost: (...a: unknown[]) => scheduleDirectPost(...a),
  };
});

const { publishToDirectTargets } = await import("../services/directPublish");
type Input = Parameters<typeof publishToDirectTargets>[0];

const CONTAS = {
  meta: [{ id: "m1", label: "Notícia Digital Tec", igUserId: "ig1" }],
  youtube: [{ id: "y1", label: "Canal NDT" }],
  linkedin: [{ id: "l1", label: "Perfil" }],
} as unknown as Input["accounts"];

const VIDEO = [{ url: "https://x/v.mp4", type: "video" as const }];

const rodar = (extra: Partial<Input> = {}) =>
  publishToDirectTargets({
    selected: [],
    accounts: CONTAS,
    metaTargets: {},
    message: "legenda",
    media: VIDEO,
    ...extra,
  });

beforeEach(() => {
  vi.clearAllMocks();
  publishToMeta.mockResolvedValue({ results: { facebook: {}, instagram: {} } });
  publishToYouTube.mockResolvedValue({ ok: true });
  publishToLinkedIn.mockResolvedValue({ ok: true });
  scheduleDirectPost.mockResolvedValue({ ok: true, item: { id: "sched-1" } });
});

describe("publishToDirectTargets", () => {
  it("publica em cada destino escolhido e devolve uma linha por resultado", async () => {
    const r = await rodar({
      selected: ["meta:m1", "youtube:y1"],
      metaTargets: { m1: ["facebook", "instagram"] },
    });
    // Duas linhas da Meta (Facebook e Instagram são destinos distintos) + YouTube.
    expect(r).toHaveLength(3);
    expect(r.every((l) => l.ok)).toBe(true);
  });

  it("UMA REDE QUE CAI NÃO DERRUBA AS OUTRAS", async () => {
    // O token do Instagram ter expirado não é motivo para o YouTube não
    // receber o vídeo. Foi por não separar isso que uma publicação em três
    // redes acabava sem nenhuma.
    publishToMeta.mockRejectedValue(new Error("token expirado"));

    const r = await rodar({ selected: ["meta:m1", "youtube:y1", "linkedin:l1"] });

    expect(r.find((l) => l.label.includes("Notícia"))?.ok).toBe(false);
    expect(r.find((l) => l.label === "Canal NDT")?.ok).toBe(true);
    expect(r.find((l) => l.label === "Perfil")?.ok).toBe(true);
    expect(publishToYouTube).toHaveBeenCalled();
  });

  it("identifica Facebook e YouTube como agendados quando há uma data futura", async () => {
    const r = await rodar({
      selected: ["meta:m1", "youtube:y1"],
      scheduledAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    });
    expect(r.every((row) => row.ok)).toBe(true);
    expect(r.map((row) => row.detail)).toEqual(["Agendado", "Agendado"]);
  });

  it("ao agendar em vários canais (Facebook + Instagram + LinkedIn + YouTube), NUNCA publica LinkedIn ou Instagram na hora", async () => {
    const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const r = await rodar({
      selected: ["meta:m1", "linkedin:l1", "youtube:y1"],
      metaTargets: { m1: ["facebook", "instagram"] },
      scheduledAt: futureIso,
    });

    expect(r).toHaveLength(4);
    expect(r.every((row) => row.ok && row.detail === "Agendado")).toBe(true);

    // Facebook (Feed/Video >10min) vai no agendamento nativo da Meta; Instagram vai para a fila agendada.
    expect(publishToMeta).toHaveBeenCalledTimes(1);
    expect(publishToMeta.mock.calls[0][0].targets).toEqual(["facebook"]);
    expect(publishToMeta.mock.calls[0][0].scheduledAt).toBe(futureIso);

    // LinkedIn NUNCA chama publishToLinkedIn quando scheduledAt está preenchido.
    expect(publishToLinkedIn).not.toHaveBeenCalled();

    // Fila agendada recebeu Instagram e LinkedIn.
    expect(scheduleDirectPost).toHaveBeenCalledTimes(2);
    expect(scheduleDirectPost).toHaveBeenCalledWith(
      expect.objectContaining({ platform: "meta", accountId: "m1", targets: ["instagram"], scheduledAt: futureIso }),
    );
    expect(scheduleDirectPost).toHaveBeenCalledWith(
      expect.objectContaining({ platform: "linkedin", accountId: "l1", scheduledAt: futureIso }),
    );
  });

  it("agendar Story na Meta manda Facebook e Instagram para a fila agendada (sem publicar na hora)", async () => {
    const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const r = await rodar({
      selected: ["meta:m1"],
      metaTargets: { m1: ["facebook", "instagram"] },
      postFormat: "story",
      scheduledAt: futureIso,
    });

    expect(r).toHaveLength(2);
    expect(r.every((row) => row.ok && row.detail === "Agendado")).toBe(true);
    expect(publishToMeta).not.toHaveBeenCalled();
    expect(scheduleDirectPost).toHaveBeenCalledWith(
      expect.objectContaining({
        platform: "meta",
        accountId: "m1",
        targets: ["facebook", "instagram"],
        postType: "story",
        scheduledAt: futureIso,
      }),
    );
  });

  it("data de agendamento inválida falha com clareza e não publica nada imediatamente", async () => {
    const r = await rodar({
      selected: ["meta:m1", "youtube:y1", "linkedin:l1"],
      scheduledAt: "data-invalida",
    });
    expect(r).toHaveLength(1);
    expect(r[0].ok).toBe(false);
    expect(publishToMeta).not.toHaveBeenCalled();
    expect(publishToYouTube).not.toHaveBeenCalled();
    expect(publishToLinkedIn).not.toHaveBeenCalled();
    expect(scheduleDirectPost).not.toHaveBeenCalled();
  });

  it("a linha que falhou carrega o motivo, não só um X", async () => {
    publishToYouTube.mockResolvedValue({ ok: false, error: "cota diária do canal esgotada" });
    const r = await rodar({ selected: ["youtube:y1"] });
    expect(r[0].detail).toBe("cota diária do canal esgotada");
  });

  it("erro por rede da Meta vem separado: Facebook pode passar e Instagram não", async () => {
    publishToMeta.mockResolvedValue({
      results: { facebook: { id: "1" } },
      errors: { instagram: "mídia não suportada para Reels" },
    });
    const r = await rodar({ selected: ["meta:m1"], metaTargets: { m1: ["facebook", "instagram"] } });

    expect(r.find((l) => l.label.includes("Facebook"))?.ok).toBe(true);
    expect(r.find((l) => l.label.includes("Instagram"))?.ok).toBe(false);
    expect(r.find((l) => l.label.includes("Instagram"))?.detail).toMatch(/Reels/);
  });

  it("sem escolha de rede, a Meta vai só para o Facebook", async () => {
    // O Instagram exige mídia e recusaria post de texto — virava erro numa
    // rede que o usuário nem tinha pedido.
    await rodar({ selected: ["meta:m1"], metaTargets: {} });
    expect(publishToMeta.mock.calls[0][0].targets).toEqual(["facebook"]);
  });

  it("YouTube sem vídeo é recusado antes de gastar a chamada, com o motivo claro", async () => {
    const r = await rodar({ selected: ["youtube:y1"], media: [{ url: "https://x/a.jpg", type: "image" }] });
    expect(publishToYouTube).not.toHaveBeenCalled();
    expect(r[0].ok).toBe(false);
    expect(r[0].detail).toMatch(/precisa de um vídeo/i);
  });

  it("o LinkedIn recebe só imagem — vídeo não passa como se fosse foto", async () => {
    await rodar({
      selected: ["linkedin:l1"],
      media: [{ url: "https://x/v.mp4", type: "video" }, { url: "https://x/a.jpg", type: "image" }],
    });
    expect(publishToLinkedIn.mock.calls[0][0].mediaUrls).toEqual([{ url: "https://x/a.jpg", type: "image" }]);
  });

  it("sem título, o YouTube usa a primeira linha do texto em vez de ir sem nome", async () => {
    await rodar({ selected: ["youtube:y1"], message: "Nuvem ☁️\nresto da descrição" });
    expect(publishToYouTube.mock.calls[0][0].title).toBe("Nuvem ☁️");
  });

  it("conta que não existe mais é ignorada, sem derrubar o resto", async () => {
    const r = await rodar({ selected: ["meta:sumiu", "youtube:y1"] });
    expect(r).toHaveLength(1);
    expect(r[0].label).toBe("Canal NDT");
  });

  it("nunca lança: quem chama precisa da lista inteira, não do primeiro erro", async () => {
    publishToMeta.mockRejectedValue(new Error("caiu"));
    publishToYouTube.mockRejectedValue(new Error("caiu"));
    publishToLinkedIn.mockRejectedValue(new Error("caiu"));
    const r = await rodar({ selected: ["meta:m1", "youtube:y1", "linkedin:l1"] });
    expect(r).toHaveLength(3);
    expect(r.every((l) => !l.ok)).toBe(true);
  });
});
