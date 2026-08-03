import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { toDirectUrl, uploadVideoToCloudinary, audioUrlFor, transcribeAudio, wordsFromSegments } from "../../cf-shared/subtitles";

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
function binaryRes(bytes: number) {
  return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(bytes) };
}

describe("toDirectUrl", () => {
  it("rewrites a Google Drive share link into a direct download", () => {
    expect(toDirectUrl("https://drive.google.com/file/d/ABC123/view?usp=sharing")).toBe(
      "https://drive.google.com/uc?export=download&id=ABC123"
    );
  });

  it("leaves a plain URL untouched", () => {
    expect(toDirectUrl("https://cdn.example.com/v.mp4")).toBe("https://cdn.example.com/v.mp4");
  });
});

describe("uploadVideoToCloudinary", () => {
  it("uploads the (direct-ified) source URL and returns the public_id", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ public_id: "vid1" }));

    const id = await uploadVideoToCloudinary("c", "preset", "https://cdn/v.mp4");

    expect(id).toBe("vid1");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.cloudinary.com/v1_1/c/video/upload");
  });

  it("fails clearly when Cloudinary rejects the video", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ error: { message: "preset inválido" } }, false, 400));

    await expect(uploadVideoToCloudinary("c", "preset", "https://cdn/v.mp4")).rejects.toThrow(/preset inválido/);
  });
});

describe("audioUrlFor", () => {
  it("points at Cloudinary's mp3 derivative of the uploaded video", () => {
    expect(audioUrlFor("c", "v")).toBe("https://res.cloudinary.com/c/video/upload/v.mp3");
  });
});

describe("transcribeAudio", () => {
  it("asks Whisper for both segment and word timestamps, and returns both", async () => {
    fetchMock
      .mockResolvedValueOnce(binaryRes(500)) // audio download
      .mockResolvedValueOnce(
        jsonRes({
          segments: [{ start: 0, end: 1, text: "oi mundo" }],
          words: [
            { word: "oi", start: 0, end: 0.4 },
            { word: "mundo", start: 0.5, end: 1 },
          ],
          language: "portuguese",
          text: "oi mundo",
        })
      );

    const result = await transcribeAudio("sk", "https://res.cloudinary.com/c/video/upload/v.mp3");

    expect(result.words).toEqual([
      { word: "oi", start: 0, end: 0.4 },
      { word: "mundo", start: 0.5, end: 1 },
    ]);
    const whisperCall = fetchMock.mock.calls[1];
    const body = whisperCall[1]?.body as FormData;
    expect(body.getAll("timestamp_granularities[]")).toEqual(["segment", "word"]);
  });

  it("returns an empty words array when Whisper sends none", async () => {
    fetchMock
      .mockResolvedValueOnce(binaryRes(500))
      .mockResolvedValueOnce(jsonRes({ segments: [{ start: 0, end: 1, text: "oi" }], language: "pt", text: "oi" }));

    const result = await transcribeAudio("sk", "https://cdn/a.mp3");

    expect(result.words).toEqual([]);
  });

  it("fails clearly when the audio is too large for Whisper", async () => {
    fetchMock.mockResolvedValueOnce(binaryRes(26 * 1024 * 1024));

    await expect(transcribeAudio("sk", "https://cdn/a.mp3")).rejects.toThrow(/25 MB/);
  });

  it("surfaces a Whisper failure", async () => {
    fetchMock.mockResolvedValueOnce(binaryRes(100)).mockResolvedValueOnce(jsonRes({ error: "bad key" }, false, 401));

    await expect(transcribeAudio("sk", "https://cdn/a.mp3")).rejects.toThrow(/Whisper falhou/);
  });
});

describe("wordsFromSegments", () => {
  it("splits each segment's text and spreads the words evenly across its time span", () => {
    const words = wordsFromSegments([{ start: 0, end: 2, text: "um dois quatro" }]);

    expect(words).toEqual([
      { word: "um", start: 0, end: 2 / 3 },
      { word: "dois", start: 2 / 3, end: 4 / 3 },
      { word: "quatro", start: 4 / 3, end: 2 },
    ]);
  });

  it("ignores an empty segment instead of producing a wordless entry", () => {
    expect(wordsFromSegments([{ start: 0, end: 1, text: "   " }])).toEqual([]);
  });
});
