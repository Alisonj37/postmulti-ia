import { describe, it, expect, vi, afterEach } from "vitest";
import { publishToLinkedIn } from "../../cf-shared/linkedinApi";

function mockLinkedIn(routes: { match: string; body: unknown; ok?: boolean; status?: number; headers?: Record<string, string> }[]) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      const route = routes.find((r) => url.includes(r.match));
      if (!route) throw new Error(`rota não simulada: ${url}`);
      return {
        ok: route.ok ?? true,
        status: route.status ?? 200,
        headers: new Headers(route.headers || {}),
        json: async () => route.body,
        arrayBuffer: async () => new ArrayBuffer(4),
      };
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

const base = { accessToken: "tok", authorUrn: "urn:li:organization:1", message: "olá LinkedIn" };

describe("publishToLinkedIn — uma imagem (comportamento de sempre)", () => {
  it("registra, envia e publica com content.media.id", async () => {
    const calls = mockLinkedIn([
      { match: "initializeUpload", body: { value: { uploadUrl: "https://up/1", image: "urn:li:image:1" } } },
      { match: "https://x/a.png", body: {} },
      { match: "https://up/1", body: {} },
      { match: "/rest/posts", body: {}, headers: { "x-restli-id": "post1" } },
    ]);
    const r = await publishToLinkedIn({ ...base, mediaUrls: [{ url: "https://x/a.png", type: "image" }] });
    expect(r.id).toBe("post1");
    const postCall = calls.find((c) => c.url.includes("/rest/posts"))!;
    const body = JSON.parse(postCall.init!.body as string);
    expect(body.content).toEqual({ media: { id: "urn:li:image:1" } });
  });
});

describe("publishToLinkedIn — várias imagens", () => {
  it("envia cada imagem e publica com content.multiImage.images", async () => {
    let uploadCount = 0;
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, init });
        if (url.includes("initializeUpload")) {
          uploadCount++;
          const n = uploadCount;
          return {
            ok: true,
            status: 200,
            headers: new Headers(),
            json: async () => ({ value: { uploadUrl: `https://up/${n}`, image: `urn:li:image:${n}` } }),
          };
        }
        if (url.startsWith("https://up/") || url.startsWith("https://x/")) {
          return { ok: true, status: 200, headers: new Headers(), json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(4) };
        }
        if (url.includes("/rest/posts")) {
          return { ok: true, status: 200, headers: new Headers({ "x-restli-id": "post2" }), json: async () => ({}) };
        }
        throw new Error(`rota não simulada: ${url}`);
      }),
    );

    const r = await publishToLinkedIn({
      ...base,
      mediaUrls: [
        { url: "https://x/a.png", type: "image" },
        { url: "https://x/b.png", type: "image" },
      ],
    });

    expect(r.id).toBe("post2");
    const postCall = calls.find((c) => c.url.includes("/rest/posts"))!;
    const body = JSON.parse(postCall.init!.body as string);
    expect(body.content).toEqual({ multiImage: { images: [{ id: "urn:li:image:1" }, { id: "urn:li:image:2" }] } });
  });
});
