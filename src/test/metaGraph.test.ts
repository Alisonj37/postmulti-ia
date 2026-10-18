import { describe, it, expect, vi, afterEach } from "vitest";
import { publishFacebook, publishInstagram, type MetaPublishBody } from "../../cf-shared/metaGraph";

/** Routes each mocked call by URL substring, and exposes the parsed form body for assertions. */
function mockGraph(routes: { match: string; body: unknown; ok?: boolean; status?: number }[]) {
  const calls: { url: string; body: URLSearchParams | null }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body instanceof URLSearchParams ? init.body : null;
      calls.push({ url, body });
      const route = routes.find((r) => url.includes(r.match));
      if (!route) throw new Error(`rota não simulada: ${url}`);
      return { ok: route.ok ?? true, status: route.status ?? 200, json: async () => route.body };
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

const acc: MetaPublishBody = {
  pageId: "page1",
  pageAccessToken: "page-tok",
  igUserId: "ig1",
  igAccessToken: "ig-tok",
  message: "legenda do post",
  label: "Minha Página",
};

describe("publishFacebook — uma mídia (comportamento de sempre)", () => {
  it("publica uma foto só", async () => {
    const calls = mockGraph([{ match: "/page1/photos", body: { id: "photo1", post_id: "page1_photo1" } }]);
    await publishFacebook({ ...acc, mediaUrls: [{ url: "https://x/a.png", type: "image" }] });
    expect(calls[0].url).toContain("/page1/photos");
    expect(calls[0].body?.get("published")).not.toBe("false");
  });
});

describe("publishFacebook — agendamento nativo do Facebook", () => {
  it("cria um post agendado no feed com uma foto temporária anexada", async () => {
    const calls = mockGraph([
      { match: "/page1/photos", body: { id: "photoScheduled" } },
      { match: "/page1/feed", body: { id: "page1_scheduled" } },
    ]);
    const scheduledAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const result = await publishFacebook({
      ...acc,
      scheduledAt,
      mediaUrls: [{ url: "https://x/scheduled.png", type: "image" }],
    });

    expect(result.id).toBe("page1_scheduled");
    const photoCall = calls.find((c) => c.url.includes("/page1/photos"))!;
    expect(photoCall.body?.get("published")).toBe("false");
    expect(photoCall.body?.get("temporary")).toBe("true");
    const feedCall = calls.find((c) => c.url.includes("/page1/feed"))!;
    expect(feedCall.body?.get("published")).toBe("false");
    expect(feedCall.body?.get("scheduled_publish_time")).toBe(String(Math.floor(new Date(scheduledAt).getTime() / 1000)));
    expect(feedCall.body?.get("unpublished_content_type")).toBe("SCHEDULED");
    expect(feedCall.body?.get("attached_media[0]")).toBe(JSON.stringify({ media_fbid: "photoScheduled" }));
    expect(feedCall.body?.get("message")).toBe("legenda do post");
  });

  it("agenda um vídeo pelo endpoint de vídeos da Página com parâmetros nativos do Meta", async () => {
    const calls = mockGraph([{ match: "/page1/videos", body: { id: "videoScheduled" } }]);
    const scheduledAt = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString();

    const result = await publishFacebook({
      ...acc,
      scheduledAt,
      mediaUrl: "https://x/scheduled.mp4",
      mediaType: "video",
    });

    expect(result.id).toBe("videoScheduled");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/page1/videos");
    expect(calls[0].body?.get("file_url")).toBe("https://x/scheduled.mp4");
    expect(calls[0].body?.get("description")).toBe("legenda do post");
    expect(calls[0].body?.get("published")).toBe("false");
    expect(calls[0].body?.get("scheduled_publish_time")).toBe(
      String(Math.floor(new Date(scheduledAt).getTime() / 1000)),
    );
    expect(calls[0].body?.get("unpublished_content_type")).toBe("SCHEDULED");
  });

  it("permite vídeos até seis meses e rejeita datas além da janela da Meta", async () => {
    mockGraph([]);
    const beyondSixMonths = new Date(Date.now() + 210 * 24 * 60 * 60 * 1000).toISOString();
    await expect(
      publishFacebook({
        ...acc,
        scheduledAt: beyondSixMonths,
        mediaUrl: "https://x/too-late.mp4",
        mediaType: "video",
      }),
    ).rejects.toThrow(/6 meses/);
  });

  it("envia várias fotos temporárias em um único post agendado", async () => {
    const calls = mockGraph([
      { match: "/page1/photos", body: { id: "photoScheduled" } },
      { match: "/page1/feed", body: { id: "page1_scheduled" } },
    ]);
    const scheduledAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await publishFacebook({
      ...acc,
      scheduledAt,
      mediaUrls: [
        { url: "https://x/a.png", type: "image" },
        { url: "https://x/b.png", type: "image" },
      ],
    });
    const photoCalls = calls.filter((c) => c.url.includes("/page1/photos"));
    expect(photoCalls).toHaveLength(2);
    expect(photoCalls.every((c) => c.body?.get("temporary") === "true")).toBe(true);
    const feedCall = calls.find((c) => c.url.includes("/page1/feed"))!;
    expect(feedCall.body?.get("unpublished_content_type")).toBe("SCHEDULED");
    expect(feedCall.body?.get("attached_media[0]")).toBe(JSON.stringify({ media_fbid: "photoScheduled" }));
    expect(feedCall.body?.get("attached_media[1]")).toBe(JSON.stringify({ media_fbid: "photoScheduled" }));
  });

  it("rejeita datas inválidas, com menos de 10 minutos ou além de 30 dias", async () => {
    mockGraph([]);
    await expect(publishFacebook({ ...acc, scheduledAt: "data-invalida" })).rejects.toThrow(/data.*inválida/i);
    await expect(publishFacebook({ ...acc, scheduledAt: new Date(Date.now() + 5 * 60 * 1000).toISOString() })).rejects.toThrow(/10 minutos/);
    await expect(publishFacebook({ ...acc, scheduledAt: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000).toISOString() })).rejects.toThrow(/30 dias/);
  });
});

describe("publishFacebook — várias fotos", () => {
  it("sobe cada foto como não-publicada e anexa no feed", async () => {
    const calls = mockGraph([
      { match: "/page1/photos", body: { id: "photoX" } },
      { match: "/page1/feed", body: { id: "page1_999" } },
    ]);
    await publishFacebook({
      ...acc,
      mediaUrls: [
        { url: "https://x/a.png", type: "image" },
        { url: "https://x/b.png", type: "image" },
      ],
    });

    const photoCalls = calls.filter((c) => c.url.includes("/page1/photos"));
    expect(photoCalls).toHaveLength(2);
    expect(photoCalls[0].body?.get("published")).toBe("false");
    expect(photoCalls[0].body?.get("url")).toBe("https://x/a.png");

    const feedCall = calls.find((c) => c.url.includes("/page1/feed"))!;
    expect(feedCall.body?.get("attached_media[0]")).toBe(JSON.stringify({ media_fbid: "photoX" }));
    expect(feedCall.body?.get("attached_media[1]")).toBe(JSON.stringify({ media_fbid: "photoX" }));
    expect(feedCall.body?.get("message")).toBe("legenda do post");
  });

  it("recusa a mistura de fotos e vídeo, ou vários vídeos, com uma mensagem clara", async () => {
    mockGraph([]);
    await expect(
      publishFacebook({
        ...acc,
        mediaUrls: [
          { url: "https://x/a.png", type: "image" },
          { url: "https://x/b.mp4", type: "video" },
        ],
      }),
    ).rejects.toThrow(/não publica vários vídeos/);
  });
});

describe("publishInstagram — uma mídia (comportamento de sempre)", () => {
  it("publica uma imagem só, sem passar pelo fluxo de carrossel", async () => {
    const calls = mockGraph([
      { match: "/ig1/media", body: { id: "container1" } },
      { match: "/ig1/media_publish", body: { id: "published1" } },
    ]);
    await publishInstagram({ ...acc, mediaUrls: [{ url: "https://x/a.png", type: "image" }] });
    const mediaCall = calls.find((c) => c.url.includes("/ig1/media") && !c.url.includes("media_publish"))!;
    expect(mediaCall.body?.get("is_carousel_item")).toBeNull();
    expect(mediaCall.body?.get("image_url")).toBe("https://x/a.png");
  });
});

describe("publishInstagram — carrossel", () => {
  it("cria um container filho por item, depois o container pai CAROUSEL, espera e publica", async () => {
    let mediaCallCount = 0;
    const calls: { url: string; body: URLSearchParams | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body instanceof URLSearchParams ? init.body : null;
        calls.push({ url, body });
        if (url.includes("/ig1/media_publish")) {
          return { ok: true, status: 200, json: async () => ({ id: "published1" }) };
        }
        if (url.includes("fields=status_code")) {
          return { ok: true, status: 200, json: async () => ({ status_code: "FINISHED" }) };
        }
        if (url.includes("/ig1/media") && init?.method === "POST") {
          mediaCallCount++;
          // As duas primeiras chamadas são os filhos; a terceira é o pai. O
          // valor precisa ser capturado agora — `json` só roda depois, e por
          // essa altura o contador já teria avançado para os dois filhos.
          const n = mediaCallCount;
          if (n <= 2) return { ok: true, status: 200, json: async () => ({ id: `child${n}` }) };
          return { ok: true, status: 200, json: async () => ({ id: "parent1" }) };
        }
        throw new Error(`rota não simulada: ${url}`);
      }),
    );

    const result = await publishInstagram({
      ...acc,
      mediaUrls: [
        { url: "https://x/a.png", type: "image" },
        { url: "https://x/b.mp4", type: "video" },
      ],
    });

    expect(result.id).toBe("published1");
    const childCalls = calls.filter((c) => c.url.includes("/ig1/media") && c.body?.get("is_carousel_item") === "true");
    expect(childCalls).toHaveLength(2);
    expect(childCalls[0].body?.get("image_url")).toBe("https://x/a.png");
    expect(childCalls[1].body?.get("video_url")).toBe("https://x/b.mp4");
    expect(childCalls[1].body?.get("media_type")).toBe("VIDEO");

    const parentCall = calls.find((c) => c.url.includes("/ig1/media") && c.body?.get("media_type") === "CAROUSEL")!;
    expect(parentCall.body?.get("children")).toBe("child1,child2");
    expect(parentCall.body?.get("caption")).toBe("legenda do post");
  });

  it("recusa mais de 10 itens", async () => {
    mockGraph([]);
    const items = Array.from({ length: 11 }, (_, i) => ({ url: `https://x/${i}.png`, type: "image" as const }));
    await expect(publishInstagram({ ...acc, mediaUrls: items })).rejects.toThrow(/no máximo 10/);
  });
});
