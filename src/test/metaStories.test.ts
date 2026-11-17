import { describe, it, expect, vi, afterEach } from "vitest";
import {
  publishFacebook,
  publishInstagram,
  publishToMetaTargets,
  validateStoryMedia,
  type MetaPublishBody,
} from "../../cf-shared/metaGraph";

// Stories usam endpoints diferentes dos posts de feed em AMBAS as redes
// (/photo_stories e /video_stories no Facebook, media_type=STORIES no
// Instagram). Estes testes travam esse roteamento: o risco real é o app
// "resolver" um Story publicando um post de feed no lugar, que é exatamente o
// que não pode acontecer.

interface Call {
  url: string;
  method?: string;
  form: URLSearchParams | null;
  headers?: Record<string, string>;
  rawBody?: unknown;
}

/** Simula o Graph API + o HEAD de validação de mídia + o upload de bytes do Story de vídeo. */
function mockGraph(routes: { match: string; body?: unknown; ok?: boolean; status?: number }[], mediaContentType = "image/jpeg") {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const form = init?.body instanceof URLSearchParams ? init.body : null;
      calls.push({ url, method, form, headers: init?.headers as Record<string, string>, rawBody: init?.body });

      // HEAD de validateStoryMedia
      if (method === "HEAD") {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ "content-type": mediaContentType, "content-length": "1024" }),
        };
      }
      // Download dos bytes do vídeo (Story de vídeo no Facebook)
      if (url.startsWith("https://cdn/") ) {
        return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(2048) };
      }
      // Upload dos bytes para a sessão rupload do Facebook
      if (url.includes("rupload")) {
        return { ok: true, status: 200, text: async () => "", json: async () => ({ success: true }) };
      }
      if (url.includes("fields=status_code")) {
        return { ok: true, status: 200, json: async () => ({ status_code: "FINISHED" }) };
      }

      const route = routes.find((r) => url.includes(r.match));
      if (!route) throw new Error(`rota não simulada: ${url}`);
      return { ok: route.ok ?? true, status: route.status ?? 200, json: async () => route.body ?? {}, text: async () => "" };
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
  message: "legenda",
  label: "Minha Página",
};

const IMG = { url: "https://cdn/story.jpg", type: "image" as const };
const VID = { url: "https://cdn/story.mp4", type: "video" as const };

describe("Story no Facebook", () => {
  it("imagem: sobe como não-publicada e promove via /photo_stories (não vai pro feed)", async () => {
    const calls = mockGraph([
      { match: "/page1/photos", body: { id: "photo9" } },
      { match: "/page1/photo_stories", body: { success: true, post_id: "story9" } },
    ]);

    await publishFacebook({ ...acc, postType: "story", mediaUrls: [IMG] });

    const photo = calls.find((c) => c.url.includes("/page1/photos"))!;
    expect(photo.form?.get("published")).toBe("false");
    expect(photo.form?.get("url")).toBe(IMG.url);

    const story = calls.find((c) => c.url.includes("/photo_stories"))!;
    expect(story.form?.get("photo_id")).toBe("photo9");
    // O que não pode acontecer de jeito nenhum: virar post de feed.
    expect(calls.some((c) => c.url.includes("/page1/feed"))).toBe(false);
  });

  it("vídeo: faz o upload em 3 fases (start → transfer → finish)", async () => {
    const calls = mockGraph(
      [{ match: "/page1/video_stories", body: { video_id: "vid9", upload_url: "https://rupload.facebook.com/x", success: true, post_id: "story9" } }],
      "video/mp4",
    );

    await publishFacebook({ ...acc, postType: "story", mediaUrls: [VID] });

    const storyCalls = calls.filter((c) => c.url.includes("/page1/video_stories"));
    expect(storyCalls[0].form?.get("upload_phase")).toBe("start");
    expect(storyCalls[1].form?.get("upload_phase")).toBe("finish");
    expect(storyCalls[1].form?.get("video_id")).toBe("vid9");

    const transfer = calls.find((c) => c.url.includes("rupload"))!;
    expect(transfer.headers?.Authorization).toBe("OAuth page-tok");
    expect(transfer.headers?.file_size).toBe("2048");
  });

  it("publica um card por mídia quando há várias", async () => {
    const calls = mockGraph([
      { match: "/page1/photos", body: { id: "photoN" } },
      { match: "/page1/photo_stories", body: { success: true } },
    ]);
    await publishFacebook({ ...acc, postType: "story", mediaUrls: [IMG, { url: "https://cdn/b.jpg", type: "image" }] });
    expect(calls.filter((c) => c.url.includes("/photo_stories"))).toHaveLength(2);
  });

  it("recusa Story sem mídia com mensagem clara", async () => {
    mockGraph([]);
    await expect(publishFacebook({ ...acc, postType: "story" })).rejects.toThrow(/não existe Story só de texto/);
  });
});

describe("Story no Instagram", () => {
  it("imagem: cria o container com media_type=STORIES e publica", async () => {
    const calls = mockGraph([
      { match: "/ig1/media_publish", body: { id: "pub9" } },
      { match: "/ig1/media", body: { id: "cont9" } },
    ]);

    await publishInstagram({ ...acc, postType: "story", mediaUrls: [IMG] });

    const container = calls.find((c) => c.url.includes("/ig1/media") && !c.url.includes("media_publish"))!;
    expect(container.form?.get("media_type")).toBe("STORIES");
    expect(container.form?.get("image_url")).toBe(IMG.url);
    // Story não leva legenda de feed.
    expect(container.form?.get("caption")).toBeNull();

    const publish = calls.find((c) => c.url.includes("media_publish"))!;
    expect(publish.form?.get("creation_id")).toBe("cont9");
  });

  it("vídeo: espera o container ficar FINISHED antes de publicar", async () => {
    const calls = mockGraph(
      [
        { match: "/ig1/media_publish", body: { id: "pub9" } },
        { match: "/ig1/media", body: { id: "cont9" } },
      ],
      "video/mp4",
    );

    await publishInstagram({ ...acc, postType: "story", mediaUrls: [VID] });

    const container = calls.find((c) => c.url.includes("/ig1/media") && c.method === "POST")!;
    expect(container.form?.get("media_type")).toBe("STORIES");
    expect(container.form?.get("video_url")).toBe(VID.url);
    expect(calls.some((c) => c.url.includes("fields=status_code"))).toBe(true);
  });

  it("usa o token do Instagram quando ele é diferente do da Página", async () => {
    const calls = mockGraph([
      { match: "/ig1/media_publish", body: { id: "pub9" } },
      { match: "/ig1/media", body: { id: "cont9" } },
    ]);
    await publishInstagram({ ...acc, postType: "story", mediaUrls: [IMG] });
    expect(calls.find((c) => c.url.includes("/ig1/media"))!.form?.get("access_token")).toBe("ig-tok");
  });
});

describe("Story nas duas redes ao mesmo tempo", () => {
  it("publica no Facebook e no Instagram na mesma chamada", async () => {
    mockGraph([
      { match: "/page1/photos", body: { id: "photo9" } },
      { match: "/page1/photo_stories", body: { success: true, post_id: "s1" } },
      { match: "/ig1/media_publish", body: { id: "pub9" } },
      { match: "/ig1/media", body: { id: "cont9" } },
    ]);

    const { results, errors } = await publishToMetaTargets({ ...acc, postType: "story", mediaUrls: [IMG] }, ["facebook", "instagram"]);

    expect(results.facebook).toBeTruthy();
    expect(results.instagram).toBeTruthy();
    expect(errors).toEqual({});
  });

  it("sucesso parcial: Instagram publica mesmo com o Facebook falhando", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "HEAD") {
          return { ok: true, status: 200, headers: new Headers({ "content-type": "image/jpeg", "content-length": "1024" }) };
        }
        if (url.includes("/page1/photos")) {
          return { ok: false, status: 400, json: async () => ({ error: { message: "Invalid OAuth 2.0 Access Token" } }) };
        }
        if (url.includes("/ig1/media_publish")) return { ok: true, status: 200, json: async () => ({ id: "pub9" }) };
        if (url.includes("/ig1/media")) return { ok: true, status: 200, json: async () => ({ id: "cont9" }) };
        throw new Error(`rota não simulada: ${url}`);
      }),
    );

    const { results, errors } = await publishToMetaTargets({ ...acc, postType: "story", mediaUrls: [IMG] }, ["facebook", "instagram"]);

    expect(results.instagram).toBeTruthy();
    expect(results.facebook).toBeUndefined();
    expect(errors.facebook).toBeTruthy();
    expect(errors.instagram).toBeUndefined();
  });
});

describe("Story + agendamento", () => {
  it("não agenda nem publica na hora errada — devolve erro explicando, nas duas redes", async () => {
    mockGraph([]);
    const { results, errors } = await publishToMetaTargets(
      { ...acc, postType: "story", mediaUrls: [IMG], scheduledAt: new Date(Date.now() + 3600_000).toISOString() },
      ["facebook", "instagram"],
    );

    expect(results).toEqual({});
    expect(errors.facebook).toMatch(/não podem ser agendados/);
    expect(errors.instagram).toMatch(/não podem ser agendados/);
    expect(errors.facebook).toMatch(/Zernio/); // aponta o caminho que funciona
  });
});

describe("validateStoryMedia", () => {
  it("recusa quando a URL devolve HTML em vez do arquivo (link de Drive não público)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "text/html; charset=utf-8" }) })));
    const result = await validateStoryMedia("https://drive.google.com/x", "video");
    expect(result.ok).toBe(false);
    expect(result.reason ?? "").toMatch(/HTML/);
  });

  it("recusa um formato que a rede não aceita em Story", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "image/gif" }) })));
    const result = await validateStoryMedia("https://cdn/a.gif", "image");
    expect(result.ok).toBe(false);
    expect(result.reason ?? "").toMatch(/JPEG ou PNG/);
  });

  it("não bloqueia quando a checagem em si falha (não inventa limitação)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("rede caiu"); }));
    expect(await validateStoryMedia("https://cdn/a.jpg", "image")).toEqual({ ok: true });
  });

  it("aceita image/webp, application/octet-stream (R2/S3) e servidores que recusam HEAD com 405", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "image/webp" }) })));
    expect(await validateStoryMedia("https://cdn/a.webp", "image")).toEqual({ ok: true });

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/octet-stream" }) })));
    expect(await validateStoryMedia("https://cdn/media/2026/a.png", "image")).toEqual({ ok: true });

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 405, headers: new Headers() })));
    expect(await validateStoryMedia("https://cdn/signed-url", "video")).toEqual({ ok: true });
  });

  it("limpa âncora #video/#pmia-video e detecta vídeo no Story do Facebook", async () => {
    const calls = mockGraph(
      [{ match: "/page1/video_stories", body: { video_id: "vid9", upload_url: "https://rupload.facebook.com/x", success: true, post_id: "story9" } }],
      "video/mp4",
    );
    await publishFacebook({
      ...acc,
      postType: "story",
      mediaUrl: "https://cdn/story-clip#pmia-video",
    });
    expect(calls.some((c) => c.url.includes("/page1/video_stories"))).toBe(true);
    expect(calls.some((c) => c.url.includes("#pmia-video"))).toBe(false);
  });
});

describe("sem regressão em feed/reel", () => {
  it("postType feed mantém o caminho de foto de sempre", async () => {
    const calls = mockGraph([{ match: "/page1/photos", body: { id: "p1", post_id: "x" } }]);
    await publishFacebook({ ...acc, postType: "feed", mediaUrls: [IMG] });
    expect(calls[0].form?.get("published")).not.toBe("false");
    expect(calls.some((c) => c.url.includes("photo_stories"))).toBe(false);
  });

  it("sem postType (chamadas antigas) segue idêntico ao comportamento anterior", async () => {
    const calls = mockGraph([
      { match: "/ig1/media_publish", body: { id: "pub1" } },
      { match: "/ig1/media", body: { id: "cont1" } },
    ]);
    await publishInstagram({ ...acc, mediaUrls: [IMG] });
    const container = calls.find((c) => c.url.includes("/ig1/media") && !c.url.includes("media_publish"))!;
    expect(container.form?.get("media_type")).toBeNull();
    expect(container.form?.get("caption")).toBe("legenda");
  });

  it("reel de vídeo no Instagram continua usando media_type=REELS", async () => {
    const calls = mockGraph(
      [
        { match: "/ig1/media_publish", body: { id: "pub1" } },
        { match: "/ig1/media", body: { id: "cont1" } },
      ],
      "video/mp4",
    );
    await publishInstagram({ ...acc, postType: "reel", mediaUrls: [VID] });
    const container = calls.find((c) => c.url.includes("/ig1/media") && c.method === "POST")!;
    expect(container.form?.get("media_type")).toBe("REELS");
  });
});
