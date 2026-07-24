import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateKieImage, generateKieVideo, generateKieTalkingVideo } from "../../cf-shared/kieai";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function okJson(body: unknown) {
  return { ok: true, json: async () => body, text: async () => JSON.stringify(body) };
}
function errRes(status: number, text = "boom") {
  return { ok: false, status, text: async () => text };
}

describe("generateKieImage", () => {
  it("creates a task then returns the URL once the poll reports completed", async () => {
    fetchMock
      .mockResolvedValueOnce(okJson({ taskId: "img-1" }))
      .mockResolvedValueOnce(okJson({ status: "completed", resultUrl: "https://kie.ai/img-1.png" }));

    const url = await generateKieImage("key", { prompt: "a cat" });

    expect(url).toBe("https://kie.ai/img-1.png");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://api.kie.ai/api/v1/image/generate",
      expect.objectContaining({ method: "POST" })
    );
    const createBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(createBody).toMatchObject({ model: "4o-image", prompt: "a cat", aspect_ratio: "1:1" });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://api.kie.ai/api/v1/task/image/img-1", expect.any(Object));
  });

  it("passes through a custom model/aspect ratio/input image", async () => {
    fetchMock
      .mockResolvedValueOnce(okJson({ taskId: "img-2" }))
      .mockResolvedValueOnce(okJson({ status: "completed", resultUrl: "https://kie.ai/img-2.png" }));

    await generateKieImage("key", { prompt: "edit", model: "flux-kontext", aspectRatio: "9:16", inputImage: "https://x/in.png" });

    const createBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(createBody).toMatchObject({ model: "flux-kontext", aspect_ratio: "9:16", input_image: "https://x/in.png" });
  });

  it("throws when the create call fails", async () => {
    fetchMock.mockResolvedValueOnce(errRes(401, "invalid key"));

    await expect(generateKieImage("key", { prompt: "x" })).rejects.toThrow(/401/);
  });

  it("throws when the create response has no taskId", async () => {
    fetchMock.mockResolvedValueOnce(okJson({}));

    await expect(generateKieImage("key", { prompt: "x" })).rejects.toThrow(/taskId/);
  });

  it("throws when the poll reports failed", async () => {
    fetchMock
      .mockResolvedValueOnce(okJson({ taskId: "img-3" }))
      .mockResolvedValueOnce(okJson({ status: "failed" }));

    await expect(generateKieImage("key", { prompt: "x" })).rejects.toThrow(/falhou/);
  });

  it("times out after exhausting the poll budget", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(okJson({ taskId: "img-4" }))
      .mockResolvedValue(okJson({ status: "processing" }));

    const promise = generateKieImage("key", { prompt: "x" });
    const assertion = expect(promise).rejects.toThrow(/Tempo esgotado/);
    await vi.runAllTimersAsync();
    await assertion;
  });
});

describe("generateKieVideo", () => {
  it("creates a task with defaults (veo3_fast, 16:9, TEXT_2_VIDEO) and polls the veo endpoint", async () => {
    fetchMock
      .mockResolvedValueOnce(okJson({ taskId: "vid-1" }))
      .mockResolvedValueOnce(okJson({ status: "completed", resultUrl: "https://kie.ai/vid-1.mp4" }));

    const url = await generateKieVideo("key", { prompt: "a sunset" });

    expect(url).toBe("https://kie.ai/vid-1.mp4");
    const createBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(createBody).toMatchObject({
      prompt: "a sunset",
      model: "veo3_fast",
      aspect_ratio: "16:9",
      image_urls: [],
      duration: 5,
      generation_type: "TEXT_2_VIDEO",
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://api.kie.ai/api/v1/task/veo/vid-1", expect.any(Object));
  });

  it("passes through image_urls/model/duration/generationType", async () => {
    fetchMock
      .mockResolvedValueOnce(okJson({ taskId: "vid-2" }))
      .mockResolvedValueOnce(okJson({ status: "completed", resultUrl: "https://kie.ai/vid-2.mp4" }));

    await generateKieVideo("key", {
      prompt: "animate",
      model: "veo3",
      aspectRatio: "9:16",
      imageUrls: ["https://x/ref.png"],
      duration: 10,
      generationType: "REFERENCE_2_VIDEO",
    });

    const createBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(createBody).toMatchObject({
      model: "veo3",
      aspect_ratio: "9:16",
      image_urls: ["https://x/ref.png"],
      duration: 10,
      generation_type: "REFERENCE_2_VIDEO",
    });
  });

  it("throws when the poll reports failed", async () => {
    fetchMock
      .mockResolvedValueOnce(okJson({ taskId: "vid-3" }))
      .mockResolvedValueOnce(okJson({ status: "failed" }));

    await expect(generateKieVideo("key", { prompt: "x" })).rejects.toThrow(/falhou/);
  });
});

describe("generateKieTalkingVideo", () => {
  it("creates a talking task and polls the talking endpoint", async () => {
    fetchMock
      .mockResolvedValueOnce(okJson({ taskId: "talk-1" }))
      .mockResolvedValueOnce(okJson({ status: "completed", resultUrl: "https://kie.ai/talk-1.mp4" }));

    const url = await generateKieTalkingVideo("key", {
      imageUrl: "https://x/face.png",
      audioUrl: "https://x/speech.mp3",
      prompt: "nod while talking",
    });

    expect(url).toBe("https://kie.ai/talk-1.mp4");
    const createBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(createBody).toMatchObject({
      image_url: "https://x/face.png",
      audio_url: "https://x/speech.mp3",
      prompt: "nod while talking",
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://api.kie.ai/api/v1/task/talking/talk-1", expect.any(Object));
  });

  it("throws when the create call fails", async () => {
    fetchMock.mockResolvedValueOnce(errRes(500));

    await expect(
      generateKieTalkingVideo("key", { imageUrl: "https://x/face.png", audioUrl: "https://x/speech.mp3" })
    ).rejects.toThrow(/500/);
  });
});
