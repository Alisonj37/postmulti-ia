import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  generateWorkersAiImage,
  uploadImageToCloudinary,
  generateFreeImage,
  sizeForAspect,
  WORKERS_AI_IMAGE_MODEL,
  WORKERS_AI_IMAGE_MODELS,
  FREE_ENGINE,
  type WorkersAiBinding,
} from "../../cf-shared/workersAi";

/** A binding that records what it was called with and returns the flux JSON shape. */
function fakeAi(impl?: (model: string, inputs: Record<string, unknown>) => unknown): WorkersAiBinding & { calls: { model: string; inputs: Record<string, unknown> }[] } {
  const calls: { model: string; inputs: Record<string, unknown> }[] = [];
  return {
    calls,
    async run(model: string, inputs: Record<string, unknown>) {
      calls.push({ model, inputs });
      if (impl) return impl(model, inputs);
      return { image: "QUJD" }; // base64 of "ABC"
    },
  };
}

describe("sizeForAspect", () => {
  it("maps the ratios the app actually offers", () => {
    expect(sizeForAspect("1:1")).toEqual({ width: 1024, height: 1024 });
    expect(sizeForAspect("9:16").height).toBeGreaterThan(sizeForAspect("9:16").width);
    expect(sizeForAspect("16:9").width).toBeGreaterThan(sizeForAspect("16:9").height);
  });

  it("falls back to square for an unknown or missing ratio", () => {
    expect(sizeForAspect("7:3")).toEqual({ width: 1024, height: 1024 });
    expect(sizeForAspect(undefined)).toEqual({ width: 1024, height: 1024 });
  });

  it("keeps every dimension on the 64px grid diffusion models expect", () => {
    for (const ratio of ["1:1", "16:9", "9:16", "1.91:1", "4:3", "3:4", "3:2", "2:3", "4:5", "5:4"]) {
      const { width, height } = sizeForAspect(ratio);
      expect(width % 64, `${ratio} width`).toBe(0);
      expect(height % 64, `${ratio} height`).toBe(0);
    }
  });
});

describe("generateWorkersAiImage", () => {
  it("calls the confirmed model and returns a data URI", async () => {
    const ai = fakeAi();
    const uri = await generateWorkersAiImage(ai, { prompt: "a cat" });

    expect(ai.calls[0].model).toBe(WORKERS_AI_IMAGE_MODEL);
    expect(ai.calls[0].inputs.prompt).toBe("a cat");
    expect(uri).toBe("data:image/jpeg;base64,QUJD");
  });

  it("passes the size derived from the aspect ratio", async () => {
    const ai = fakeAi();
    await generateWorkersAiImage(ai, { prompt: "x", aspectRatio: "9:16" });
    expect(ai.calls[0].inputs).toMatchObject({ width: 768, height: 1344 });
  });

  it("retries with prompt alone when the model rejects the optional fields", async () => {
    // Workers AI validates inputs per model and the catalogue isn't uniform:
    // steps and the size fields aren't accepted everywhere. A default-sized
    // image beats no image, so the retry drops everything optional.
    const ai = fakeAi((_model, inputs) => {
      if ("width" in inputs || "steps" in inputs) throw new Error("no such field");
      return { image: "QUJD" };
    });

    const uri = await generateWorkersAiImage(ai, { prompt: "x", aspectRatio: "16:9" });

    expect(ai.calls).toHaveLength(2);
    expect(Object.keys(ai.calls[1].inputs)).toEqual(["prompt"]);
    expect(uri).toBe("data:image/jpeg;base64,QUJD");
  });

  it("uses the model the caller picked", async () => {
    const ai = fakeAi();
    await generateWorkersAiImage(ai, { prompt: "x", model: "@cf/leonardo/lucid-origin" });
    expect(ai.calls[0].model).toBe("@cf/leonardo/lucid-origin");
  });

  it("names the model in the error, so a bad id is obvious", async () => {
    const ai = fakeAi(() => {
      throw new Error("nope");
    });
    await expect(
      generateWorkersAiImage(ai, { prompt: "x", model: "@cf/leonardo/phoenix-1.0" })
    ).rejects.toThrow(/@cf\/leonardo\/phoenix-1\.0/);
  });

  it("surfaces the original error when even the retry fails", async () => {
    const ai = fakeAi(() => {
      throw new Error("modelo indisponível");
    });
    await expect(generateWorkersAiImage(ai, { prompt: "x" })).rejects.toThrow(/modelo indisponível/);
  });

  it("rejects an empty prompt before spending any quota", async () => {
    const ai = fakeAi();
    await expect(generateWorkersAiImage(ai, { prompt: "   " })).rejects.toThrow(/prompt/i);
    expect(ai.calls).toHaveLength(0);
  });

  it("clamps steps to what the distilled model supports", async () => {
    const ai = fakeAi();
    await generateWorkersAiImage(ai, { prompt: "x", steps: 99 });
    expect(ai.calls[0].inputs.steps).toBe(8);

    await generateWorkersAiImage(ai, { prompt: "x", steps: 0 });
    expect(ai.calls[1].inputs.steps).toBe(1);
  });

  it("encodes raw bytes from models that stream instead of returning JSON", async () => {
    const ai = fakeAi(() => new Uint8Array([65, 66, 67]));
    expect(await generateWorkersAiImage(ai, { prompt: "x" })).toBe("data:image/jpeg;base64,QUJD");
  });

  it("fails loudly on a shape it does not understand", async () => {
    const ai = fakeAi(() => ({ unexpected: true }));
    await expect(generateWorkersAiImage(ai, { prompt: "x" })).rejects.toThrow(/formato de imagem inesperado/);
  });
});

describe("uploadImageToCloudinary", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts to the image endpoint and returns the hosted URL", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: async () => ({ secure_url: "https://res.cloudinary.com/demo/image/upload/a.jpg" }),
    });

    const url = await uploadImageToCloudinary("demo", "preset", "data:image/jpeg;base64,QUJD");

    expect(url).toBe("https://res.cloudinary.com/demo/image/upload/a.jpg");
    const [called] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(called).toBe("https://api.cloudinary.com/v1_1/demo/image/upload");
  });

  it("carries Cloudinary's own message through on failure", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      json: async () => ({ error: { message: "Upload preset not found" } }),
    });
    await expect(uploadImageToCloudinary("demo", "bad", "data:...")).rejects.toThrow(/Upload preset not found/);
  });
});

describe("generateFreeImage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("explains how to enable the binding when it is missing", async () => {
    await expect(
      generateFreeImage(undefined, { cloud: "demo", preset: "p" }, { prompt: "x" })
    ).rejects.toThrow(/Bindings/);
  });

  it("explains the Cloudinary requirement rather than failing obscurely", async () => {
    await expect(
      generateFreeImage(fakeAi(), { cloud: null, preset: null }, { prompt: "x" })
    ).rejects.toThrow(/Cloudinary/);
  });

  it("generates then hosts, returning a public URL", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ secure_url: "https://cdn/img.jpg" }) })
    );
    const url = await generateFreeImage(fakeAi(), { cloud: "demo", preset: "p" }, { prompt: "a cat" });
    expect(url).toBe("https://cdn/img.jpg");
  });
});

describe("FREE_ENGINE", () => {
  it("is the exact marker the endpoints and the MCP tool branch on", () => {
    expect(FREE_ENGINE).toBe("workers-ai");
  });
});

describe("WORKERS_AI_IMAGE_MODELS", () => {
  it("keeps the verified model first — it is the default everywhere", () => {
    expect(WORKERS_AI_IMAGE_MODELS[0].id).toBe(WORKERS_AI_IMAGE_MODEL);
  });

  it("uses the @cf/ prefix every caller routes on", () => {
    // The app and the MCP both decide "free vs paid" by this prefix, so an id
    // without it would silently be sent to Kie.ai instead.
    for (const m of WORKERS_AI_IMAGE_MODELS) {
      expect(m.id.startsWith("@cf/"), m.id).toBe(true);
      expect(m.label).toBeTruthy();
      expect(m.desc).toBeTruthy();
    }
  });

  it("has no duplicate ids", () => {
    const ids = WORKERS_AI_IMAGE_MODELS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
