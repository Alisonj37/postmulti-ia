import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { uploadImageToCloudinary, buildSmartCropUrl, reformatImage, SMART_CROP_FORMATS } from "../../cf-shared/smartCrop";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonRes(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body, text: async () => JSON.stringify(body) };
}

describe("SMART_CROP_FORMATS", () => {
  it("covers the common social aspect ratios", () => {
    expect(Object.keys(SMART_CROP_FORMATS)).toEqual(["feed", "portrait", "story", "landscape", "pinterest"]);
  });
});

describe("uploadImageToCloudinary", () => {
  it("uploads the source URL and returns the public_id", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ public_id: "img1" }));

    const id = await uploadImageToCloudinary("c", "preset", "https://example.com/photo.jpg");

    expect(id).toBe("img1");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.cloudinary.com/v1_1/c/image/upload");
  });

  it("fails clearly when Cloudinary rejects the image", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ error: { message: "preset inválido" } }, false, 400));

    await expect(uploadImageToCloudinary("c", "preset", "https://example.com/photo.jpg")).rejects.toThrow(/preset inválido/);
  });
});

describe("buildSmartCropUrl", () => {
  it("builds an image/upload URL with content-aware crop (g_auto) for the given format", () => {
    const url = buildSmartCropUrl("mycloud", "img1", "story");
    expect(url).toBe("https://res.cloudinary.com/mycloud/image/upload/c_fill,g_auto,w_1080,h_1920,q_auto,f_auto/img1");
  });

  it("uses the right dimensions per format", () => {
    expect(buildSmartCropUrl("c", "img1", "feed")).toContain("w_1080,h_1080");
    expect(buildSmartCropUrl("c", "img1", "portrait")).toContain("w_1080,h_1350");
    expect(buildSmartCropUrl("c", "img1", "landscape")).toContain("w_1200,h_630");
    expect(buildSmartCropUrl("c", "img1", "pinterest")).toContain("w_1000,h_1500");
  });

  it("throws for an unknown format", () => {
    expect(() => buildSmartCropUrl("c", "img1", "square")).toThrow(/desconhecido/);
  });
});

describe("reformatImage", () => {
  it("uploads the source once and builds one URL per requested format", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ public_id: "img1" }));

    const images = await reformatImage("c", "preset", "https://example.com/photo.jpg", ["feed", "story"]);

    expect(fetchMock.mock.calls).toHaveLength(1); // only the upload — no per-format network call
    expect(images).toEqual([
      { format: "feed", label: "Feed (1:1)", width: 1080, height: 1080, url: "https://res.cloudinary.com/c/image/upload/c_fill,g_auto,w_1080,h_1080,q_auto,f_auto/img1" },
      { format: "story", label: "Story/Reels (9:16)", width: 1080, height: 1920, url: "https://res.cloudinary.com/c/image/upload/c_fill,g_auto,w_1080,h_1920,q_auto,f_auto/img1" },
    ]);
  });

  it("rejects an unknown format before uploading anything", async () => {
    await expect(reformatImage("c", "preset", "https://example.com/photo.jpg", ["square"])).rejects.toThrow(/desconhecido/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
