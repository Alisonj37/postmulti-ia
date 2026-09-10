import { afterEach, describe, expect, it, vi } from "vitest";
import { copyToBucket, publicHttpUrl, type R2Bucket } from "../../cf-shared/mediaStore";

afterEach(() => vi.unstubAllGlobals());

function bucketSpy() {
  return {
    put: vi.fn(async () => undefined),
    get: vi.fn(async () => null),
    delete: vi.fn(async () => undefined),
  } as unknown as R2Bucket & { put: ReturnType<typeof vi.fn> };
}

describe("proteção SSRF da biblioteca", () => {
  it.each([
    "http://localhost/arquivo.mp4",
    "http://127.0.0.1/arquivo.mp4",
    "http://10.0.0.8/arquivo.mp4",
    "http://192.168.1.2/arquivo.mp4",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]/arquivo.mp4",
  ])("bloqueia rede privada antes do fetch: %s", async (url) => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await expect(copyToBucket(bucketSpy(), url, "https://app.example")).rejects.toThrow(/rede privada/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("valida o destino de cada redirecionamento antes de acessá-lo", async () => {
    const fetchSpy = vi.fn(async () => new Response(null, {
      status: 302,
      headers: { location: "http://127.0.0.1/admin" },
    }));
    vi.stubGlobal("fetch", fetchSpy);
    await expect(copyToBucket(bucketSpy(), "https://cdn.example/video.mp4", "https://app.example"))
      .rejects.toThrow(/rede privada/i);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith("https://cdn.example/video.mp4", { redirect: "manual" });
  });

  it("aceita redirecionamento público e grava bytes no bucket", async () => {
    const fetchSpy = vi.fn()
      .mockResolvedValueOnce(new Response(null, {
        status: 302,
        headers: { location: "https://media.example/final.mp4" },
      }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "video/mp4", "content-length": "3" },
      }));
    vi.stubGlobal("fetch", fetchSpy);
    const bucket = bucketSpy();
    const result = await copyToBucket(bucket, "https://cdn.example/video", "https://app.example");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(bucket.put).toHaveBeenCalledTimes(1);
    expect(result.contentType).toBe("video/mp4");
    expect(result.url).toMatch(/^https:\/\/app\.example\/media\/.+\.mp4$/);
  });

  it("rejeita protocolos que não sejam HTTP(S)", () => {
    expect(() => publicHttpUrl("file:///etc/passwd")).toThrow(/HTTPS ou HTTP/i);
  });
});
