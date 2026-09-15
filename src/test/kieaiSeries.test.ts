import { afterEach, describe, expect, it, vi } from "vitest";
import { createKieImageTask, createKieVideoTask } from "../../cf-shared/kieai";

afterEach(() => vi.unstubAllGlobals());

function success(taskId: string) {
  return new Response(JSON.stringify({ code: 200, msg: "success", data: { taskId } }));
}

describe("Kie.ai series payloads", () => {
  it("uses the documented GPT Image 2 edit field for ordered references", async () => {
    const fetcher = vi.fn().mockResolvedValue(success("image-task"));
    vi.stubGlobal("fetch", fetcher);
    await createKieImageTask("secret", {
      prompt: "Preserve both characters",
      model: "gpt-image-2-text-to-image",
      aspectRatio: "9:16",
      inputImages: ["https://media.example/sofia.jpg", "https://media.example/lucas.jpg"],
    });
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.model).toBe("gpt-image-2-image-to-image");
    expect(body.input.input_urls).toEqual([
      "https://media.example/sofia.jpg", "https://media.example/lucas.jpg",
    ]);
    expect(body.input.image_urls).toBeUndefined();
  });

  it("animates the reviewed frame with Seedance first-frame semantics", async () => {
    const fetcher = vi.fn().mockResolvedValue(success("video-task"));
    vi.stubGlobal("fetch", fetcher);
    await createKieVideoTask("secret", {
      prompt: "Slow camera push-in",
      model: "bytedance/seedance-2",
      aspectRatio: "9:16",
      duration: 5,
      imageMode: "first_last",
      imageUrls: ["https://media.example/reviewed-frame.jpg"],
    });
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.input).toMatchObject({
      first_frame_url: "https://media.example/reviewed-frame.jpg",
      aspect_ratio: "9:16",
      duration: 5,
    });
    expect(body.input.input_urls).toBeUndefined();
    expect(body.input.reference_image_urls).toBeUndefined();
  });

  it("keeps identity references separate in the general Kie.ai video studio", async () => {
    const fetcher = vi.fn().mockResolvedValue(success("reference-task"));
    vi.stubGlobal("fetch", fetcher);
    await createKieVideoTask("secret", {
      prompt: "Keep the same person",
      model: "bytedance/seedance-2-fast",
      imageUrls: ["https://media.example/person.jpg"],
      imageMode: "reference",
    });
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.input.reference_image_urls).toEqual(["https://media.example/person.jpg"]);
    expect(body.input.first_frame_url).toBeUndefined();
  });
});
