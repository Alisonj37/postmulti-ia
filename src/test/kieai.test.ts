import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  generateKieImage,
  generateKieVideo,
  generateKieTalkingVideo,
  KIE_IMAGE_MODELS,
  KIE_VIDEO_MODELS,
} from "../../cf-shared/kieai";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  // The poll sleeps between attempts, so every test drives the clock itself
  // instead of waiting out real 3-5s intervals.
  vi.useFakeTimers();
});

/** Starts the call, lets every scheduled poll fire, then settles. */
async function run<T>(promise: Promise<T>): Promise<T> {
  const settled = promise.then(
    (value) => () => value,
    (err) => () => { throw err; }
  );
  await vi.runAllTimersAsync();
  return (await settled)();
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Kie.ai wraps everything in { code, msg, data } and answers HTTP 200 even for app-level errors. */
function envelope(data: unknown, code = 200, msg = "success") {
  const body = JSON.stringify({ code, msg, data });
  return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
}
function httpError(status: number, body = "boom") {
  return { ok: false, status, text: async () => body, json: async () => ({}) };
}
/** A jobs/recordInfo record — resultJson is a JSON *string*, not an object. */
function jobsRecord(state: string, resultUrls?: string[], failMsg?: string) {
  return envelope({
    state,
    ...(resultUrls ? { resultJson: JSON.stringify({ resultUrls }) } : {}),
    ...(failMsg ? { failMsg } : {}),
  });
}

function lastBody(callIndex: number) {
  return JSON.parse(fetchMock.mock.calls[callIndex][1].body);
}

describe("model catalogs", () => {
  it("routes Veo models to the dedicated veo family and the rest to jobs", () => {
    expect(KIE_VIDEO_MODELS.find((m) => m.id === "veo3")?.family).toBe("veo");
    expect(KIE_VIDEO_MODELS.find((m) => m.id === "bytedance/seedance-2")?.family).toBe("jobs");
    expect(KIE_IMAGE_MODELS.every((m) => m.family === "jobs")).toBe(true);
  });

  it("offers the models the user asked for", () => {
    const videoIds = KIE_VIDEO_MODELS.map((m) => m.id);
    expect(videoIds).toContain("bytedance/seedance-2");
    expect(videoIds).toContain("bytedance/seedance-2-fast");
    expect(videoIds).toEqual(expect.arrayContaining([
      "bytedance/seedance-2-mini", "bytedance/seedance-2.5", "bytedance/seedance-1.5-pro",
      "bytedance/v1-pro-fast-image-to-video", "bytedance/v1-pro-image-to-video",
      "bytedance/v1-pro-text-to-video", "bytedance/v1-lite-image-to-video",
      "bytedance/v1-lite-text-to-video", "google/gemini-omni-flash-1-1", "gemini-omni-video",
    ]));
    const imageIds = KIE_IMAGE_MODELS.map((m) => m.id);
    expect(imageIds).toContain("gpt-image-2-text-to-image");
    expect(imageIds).toContain("nano-banana-pro");
    expect(imageIds).toContain("nano-banana-2");
  });
});

describe("generateKieImage", () => {
  it("creates a jobs task and returns the URL parsed out of resultJson", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "img-1" }))
      .mockResolvedValueOnce(jobsRecord("success", ["https://kie.ai/img-1.png"]));

    const url = await run(generateKieImage("key", { prompt: "a cat" }));

    expect(url).toBe("https://kie.ai/img-1.png");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.kie.ai/api/v1/jobs/createTask");
    expect(lastBody(0)).toMatchObject({
      model: "gpt-image-2-text-to-image",
      input: { prompt: "a cat", aspect_ratio: "1:1" },
    });
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.kie.ai/api/v1/jobs/recordInfo?taskId=img-1");
  });

  it("switches to the image-to-image variant when a reference image is given", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "img-2" }))
      .mockResolvedValueOnce(jobsRecord("success", ["https://kie.ai/img-2.png"]));

    await run(generateKieImage("key", { prompt: "edit", inputImage: "https://x/in.png" }));

    expect(lastBody(0)).toMatchObject({
      model: "gpt-image-2-image-to-image",
      input: { input_urls: ["https://x/in.png"] },
    });
  });

  it("keeps polling through waiting/queuing/generating before succeeding", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "img-3" }))
      .mockResolvedValueOnce(jobsRecord("waiting"))
      .mockResolvedValueOnce(jobsRecord("queuing"))
      .mockResolvedValueOnce(jobsRecord("generating"))
      .mockResolvedValueOnce(jobsRecord("success", ["https://kie.ai/img-3.png"]));

    await expect(run(generateKieImage("key", { prompt: "x" }))).resolves.toBe("https://kie.ai/img-3.png");
  });

  it("surfaces Kie.ai's own message when the request is refused (wrong model id)", async () => {
    fetchMock.mockResolvedValueOnce(envelope(null, 422, "model not found: bogus"));

    await expect(run(generateKieImage("key", { prompt: "x", model: "bogus" }))).rejects.toThrow(/model not found: bogus/);
  });

  it("surfaces failMsg when the task itself fails", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "img-4" }))
      .mockResolvedValueOnce(jobsRecord("fail", undefined, "conteúdo bloqueado"));

    await expect(run(generateKieImage("key", { prompt: "x" }))).rejects.toThrow(/conteúdo bloqueado/);
  });

  it("throws on an HTTP-level failure", async () => {
    fetchMock.mockResolvedValueOnce(httpError(401, "unauthorized"));

    await expect(run(generateKieImage("key", { prompt: "x" }))).rejects.toThrow(/401/);
  });

  it("throws when the task succeeds but carries no URL", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "img-5" }))
      .mockResolvedValueOnce(jobsRecord("success", []));

    await expect(run(generateKieImage("key", { prompt: "x" }))).rejects.toThrow(/não retornou nenhuma URL/);
  });

  it("times out after exhausting the poll budget", async () => {
    fetchMock.mockResolvedValueOnce(envelope({ taskId: "img-6" })).mockResolvedValue(jobsRecord("generating"));

    await expect(run(generateKieImage("key", { prompt: "x" }))).rejects.toThrow(/Tempo esgotado/);
  });
});

describe("generateKieVideo", () => {
  it("uses the dedicated Veo endpoints for Veo models", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "vid-1" }))
      .mockResolvedValueOnce(envelope({ response: { resultUrls: ["https://kie.ai/vid-1.mp4"] } }));

    const url = await run(generateKieVideo("key", { prompt: "a sunset", model: "veo3_fast" }));

    expect(url).toBe("https://kie.ai/vid-1.mp4");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.kie.ai/api/v1/veo/generate");
    expect(lastBody(0)).toMatchObject({ prompt: "a sunset", model: "veo3_fast", aspectRatio: "16:9" });
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.kie.ai/api/v1/veo/record-info?taskId=vid-1");
  });

  it("uses the jobs endpoints for Seedance", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "vid-2" }))
      .mockResolvedValueOnce(jobsRecord("success", ["https://kie.ai/vid-2.mp4"]));

    const url = await run(generateKieVideo("key", {
      prompt: "dance",
      model: "bytedance/seedance-2",
      aspectRatio: "9:16",
      duration: 10,
    }));

    expect(url).toBe("https://kie.ai/vid-2.mp4");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.kie.ai/api/v1/jobs/createTask");
    expect(lastBody(0)).toMatchObject({
      model: "bytedance/seedance-2",
      input: { prompt: "dance", aspect_ratio: "9:16", duration: 10 },
    });
  });

  it("passes reference images as input_urls on the jobs family", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "vid-3" }))
      .mockResolvedValueOnce(jobsRecord("success", ["https://kie.ai/vid-3.mp4"]));

    await run(generateKieVideo("key", {
      prompt: "animate",
      model: "bytedance/seedance-2-fast",
      imageUrls: ["https://x/ref.png"],
    }));

    expect(lastBody(0).input.reference_image_urls).toEqual(["https://x/ref.png"]);
  });

  it("falls back to the default model when given an unknown id", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "vid-4" }))
      .mockResolvedValueOnce(envelope({ response: { resultUrls: ["https://kie.ai/vid-4.mp4"] } }));

    await run(generateKieVideo("key", { prompt: "x", model: "does-not-exist" }));

    expect(lastBody(0).model).toBe("veo3_fast");
  });

  it("surfaces the Veo error message", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "vid-5" }))
      .mockResolvedValueOnce(envelope({ errorMessage: "prompt rejeitado" }));

    await expect(run(generateKieVideo("key", { prompt: "x", model: "veo3" }))).rejects.toThrow(/prompt rejeitado/);
  });
});

describe("generateKieTalkingVideo", () => {
  it("creates an InfiniteTalk job with the image and audio URLs", async () => {
    fetchMock
      .mockResolvedValueOnce(envelope({ taskId: "talk-1" }))
      .mockResolvedValueOnce(jobsRecord("success", ["https://kie.ai/talk-1.mp4"]));

    const url = await run(generateKieTalkingVideo("key", {
      imageUrl: "https://x/face.png",
      audioUrl: "https://x/speech.mp3",
      prompt: "nod while talking",
    }));

    expect(url).toBe("https://kie.ai/talk-1.mp4");
    expect(lastBody(0)).toMatchObject({
      model: "infinitalk/from-audio",
      input: { image_url: "https://x/face.png", audio_url: "https://x/speech.mp3", prompt: "nod while talking" },
    });
  });

  it("propagates a refusal from Kie.ai", async () => {
    fetchMock.mockResolvedValueOnce(envelope(null, 500, "internal"));

    await expect(
      run(generateKieTalkingVideo("key", { imageUrl: "https://x/face.png", audioUrl: "https://x/speech.mp3" }))
    ).rejects.toThrow(/internal/);
  });
});
