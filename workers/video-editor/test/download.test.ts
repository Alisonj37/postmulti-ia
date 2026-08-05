import { describe, it, expect, vi, afterEach } from "vitest";
import { toDirectDownloadUrl, fetchFileBuffer, looksLikeVideoContainer, looksLikeImage } from "../src/download";

// Regression coverage for the Google Drive large-file bug: for files above
// some size threshold, drive.google.com/uc?export=download returns an HTML
// "can't scan this file for viruses" confirmation page instead of the
// binary. A plain fetch() saves that HTML as if it were the video, and
// ffmpeg then fails with an opaque "moov atom not found" error.

const textEncoder = new TextEncoder();

function mp4Buffer(): Uint8Array {
  const buf = new Uint8Array(16);
  buf.set(textEncoder.encode("ftyp"), 4);
  return buf;
}

function htmlResponse(body: string, extraHeaders: Record<string, string> = {}) {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/html", ...extraHeaders },
  });
}

function binaryResponse(buf: Uint8Array) {
  return new Response(buf, { status: 200, headers: { "content-type": "video/mp4" } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("toDirectDownloadUrl", () => {
  it("rewrites a /file/d/<id>/view share link", () => {
    expect(toDirectDownloadUrl("https://drive.google.com/file/d/ABC123/view?usp=drivesdk")).toBe(
      "https://drive.google.com/uc?export=download&id=ABC123",
    );
  });

  it("rewrites an open?id= link", () => {
    expect(toDirectDownloadUrl("https://drive.google.com/open?id=XYZ789")).toBe(
      "https://drive.google.com/uc?export=download&id=XYZ789",
    );
  });

  it("leaves non-Drive URLs untouched", () => {
    expect(toDirectDownloadUrl("https://res.cloudinary.com/demo/video/upload/x.mp4")).toBe(
      "https://res.cloudinary.com/demo/video/upload/x.mp4",
    );
  });
});

describe("fetchFileBuffer", () => {
  it("returns the buffer directly when the first response isn't HTML", async () => {
    const fetchMock = vi.fn().mockResolvedValue(binaryResponse(mp4Buffer()));
    vi.stubGlobal("fetch", fetchMock);

    const { buffer } = await fetchFileBuffer("https://res.cloudinary.com/demo/video/upload/x.mp4");
    expect(looksLikeVideoContainer(buffer)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("follows the Drive confirm-token flow when the first response is the HTML interstitial", async () => {
    const interstitial = htmlResponse(
      '<html><body><form id="download-form" action="https://drive.google.com/uc?export=download&amp;id=BIG123&amp;confirm=t0k3n" method="get">' +
        '<input type="hidden" name="confirm" value="t0k3n">' +
        "</form></body></html>",
      { "set-cookie": "download_warning=abc; Path=/" },
    );
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(interstitial)
      .mockResolvedValueOnce(binaryResponse(mp4Buffer()));
    vi.stubGlobal("fetch", fetchMock);

    const { buffer } = await fetchFileBuffer("https://drive.google.com/file/d/BIG123/view?usp=drivesdk");
    expect(looksLikeVideoContainer(buffer)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const secondCallUrl = fetchMock.mock.calls[1][0];
    expect(secondCallUrl).toBe("https://drive.google.com/uc?export=download&id=BIG123&confirm=t0k3n");
    const secondCallHeaders = fetchMock.mock.calls[1][1]?.headers as Record<string, string> | undefined;
    expect(secondCallHeaders?.cookie).toContain("download_warning=abc");
  });

  it("throws a clear error when Drive keeps returning HTML with no usable confirm token", async () => {
    const deadEnd = htmlResponse("<html><body>não foi possível verificar vírus</body></html>");
    const fetchMock = vi.fn().mockResolvedValue(deadEnd);
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchFileBuffer("https://drive.google.com/file/d/BIG123/view")).rejects.toThrow(
      /confirmação/,
    );
  });

  it("throws when the HTTP response itself fails", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("nope", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchFileBuffer("https://res.cloudinary.com/demo/video/upload/x.mp4")).rejects.toThrow(/404/);
  });

  it("throws a clear timeout error instead of hanging forever when the connection stalls", async () => {
    const timeoutError = new DOMException("The operation timed out.", "TimeoutError");
    const fetchMock = vi.fn().mockRejectedValue(timeoutError);
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchFileBuffer("https://res.cloudinary.com/demo/video/upload/x.mp4")).rejects.toThrow(/travou/);
  });

  it("passes an AbortSignal to fetch so a stalled request actually gets cut off", async () => {
    const fetchMock = vi.fn().mockResolvedValue(binaryResponse(mp4Buffer()));
    vi.stubGlobal("fetch", fetchMock);

    await fetchFileBuffer("https://res.cloudinary.com/demo/video/upload/x.mp4");
    const signal = fetchMock.mock.calls[0][1]?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
  });
});

describe("looksLikeVideoContainer", () => {
  it("accepts an mp4/mov ftyp box", () => {
    expect(looksLikeVideoContainer(mp4Buffer())).toBe(true);
  });

  it("accepts a Matroska/WebM signature", () => {
    expect(looksLikeVideoContainer(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(true);
  });

  it("accepts an AVI RIFF container", () => {
    const buf = new Uint8Array(12);
    buf.set(textEncoder.encode("RIFF"), 0);
    buf.set(textEncoder.encode("AVI "), 8);
    expect(looksLikeVideoContainer(buf)).toBe(true);
  });

  it("rejects an HTML page mistakenly saved as the video", () => {
    expect(looksLikeVideoContainer(textEncoder.encode("<!doctype html><html>nope</html>"))).toBe(false);
  });

  it("rejects a too-short buffer", () => {
    expect(looksLikeVideoContainer(new Uint8Array([1, 2, 3]))).toBe(false);
  });
});

describe("looksLikeImage", () => {
  it("accepts a JPEG signature", () => {
    expect(looksLikeImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(true);
  });

  it("accepts a PNG signature", () => {
    expect(looksLikeImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe(true);
  });

  it("accepts a GIF signature", () => {
    const buf = new Uint8Array(12);
    buf.set(textEncoder.encode("GIF89a"), 0);
    expect(looksLikeImage(buf)).toBe(true);
  });

  it("accepts a WebP RIFF container", () => {
    const buf = new Uint8Array(12);
    buf.set(textEncoder.encode("RIFF"), 0);
    buf.set(textEncoder.encode("WEBP"), 8);
    expect(looksLikeImage(buf)).toBe(true);
  });

  it("rejects an mp4 video", () => {
    expect(looksLikeImage(mp4Buffer())).toBe(false);
  });

  it("rejects an HTML page", () => {
    expect(looksLikeImage(textEncoder.encode("<!doctype html><html>nope</html>"))).toBe(false);
  });

  it("rejects a too-short buffer", () => {
    expect(looksLikeImage(new Uint8Array([1, 2, 3]))).toBe(false);
  });
});
