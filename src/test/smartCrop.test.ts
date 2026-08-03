import { describe, it, expect } from "vitest";
import { buildSmartCropUrl, SMART_CROP_FORMATS } from "../../cf-shared/smartCrop";

describe("SMART_CROP_FORMATS", () => {
  it("covers the common social aspect ratios", () => {
    expect(Object.keys(SMART_CROP_FORMATS)).toEqual(["feed", "portrait", "story", "landscape", "pinterest"]);
  });
});

describe("buildSmartCropUrl", () => {
  it("builds a Cloudinary fetch URL with content-aware crop (g_auto) for the given format", () => {
    const url = buildSmartCropUrl("mycloud", "https://example.com/photo.jpg", "story");
    expect(url).toBe("https://res.cloudinary.com/mycloud/image/fetch/c_fill,g_auto,w_1080,h_1920,q_auto,f_auto/https%3A%2F%2Fexample.com%2Fphoto.jpg");
  });

  it("uses the right dimensions per format", () => {
    expect(buildSmartCropUrl("c", "https://x/a.png", "feed")).toContain("w_1080,h_1080");
    expect(buildSmartCropUrl("c", "https://x/a.png", "portrait")).toContain("w_1080,h_1350");
    expect(buildSmartCropUrl("c", "https://x/a.png", "landscape")).toContain("w_1200,h_630");
    expect(buildSmartCropUrl("c", "https://x/a.png", "pinterest")).toContain("w_1000,h_1500");
  });

  it("percent-encodes the source URL so it doesn't break the transformation path", () => {
    const url = buildSmartCropUrl("c", "https://x/a b.png?q=1&r=2", "feed");
    expect(url).toContain(encodeURIComponent("https://x/a b.png?q=1&r=2"));
  });

  it("throws for an unknown format", () => {
    expect(() => buildSmartCropUrl("c", "https://x/a.png", "square")).toThrow(/desconhecido/);
  });
});
