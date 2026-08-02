import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  segmentsToSrt,
  toDirectUrl,
  audioUrlFor,
  buildSubtitledUrl,
  subtitleLayer,
  uploadSrtToCloudinary,
  transcribeAndUploadSrt,
  burnSubtitles,
} from "../../cf-shared/subtitles";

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

describe("segmentsToSrt", () => {
  it("numbers the cues and formats timestamps as HH:MM:SS,mmm", () => {
    const srt = segmentsToSrt([
      { start: 0, end: 1.5, text: "Olá" },
      { start: 1.5, end: 3.25, text: "mundo" },
    ]);

    expect(srt).toBe("1\n00:00:00,000 --> 00:00:01,500\nOlá\n\n2\n00:00:01,500 --> 00:00:03,250\nmundo\n");
  });

  it("handles times past an hour and trims stray whitespace", () => {
    const srt = segmentsToSrt([{ start: 3661.007, end: 3662, text: "  texto  " }]);

    expect(srt).toContain("01:01:01,007 --> 01:01:02,000");
    expect(srt).toContain("\ntexto\n");
  });

  it("clamps negative starts instead of emitting a broken timestamp", () => {
    expect(segmentsToSrt([{ start: -2, end: 1, text: "x" }])).toContain("00:00:00,000 -->");
  });
});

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

describe("buildSubtitledUrl", () => {
  it("builds an l_subtitles overlay with the defaults", () => {
    const url = buildSubtitledUrl("mycloud", "vid1", "subs1");

    expect(url).toBe(
      "https://res.cloudinary.com/mycloud/video/upload/l_subtitles:arial_24:subs1.srt,co_white,b_black,fl_layer_apply/q_auto/vid1.mp4"
    );
  });

  it("converts hex colours to Cloudinary's rgb: form", () => {
    const url = buildSubtitledUrl("c", "v", "s", { color: "#ffcc00", background: "#000000", fontSize: 30, fontFamily: "impact" });

    expect(url).toContain("l_subtitles:impact_30:s.srt");
    expect(url).toContain("co_rgb:ffcc00");
    expect(url).toContain("b_rgb:000000");
  });
});

describe("subtitleLayer", () => {
  it("is a standalone fragment that can be spliced into a longer chain (remix)", () => {
    expect(subtitleLayer("subs1")).toBe("l_subtitles:arial_24:subs1.srt,co_white,b_black,fl_layer_apply");
  });

  it("is exactly what buildSubtitledUrl embeds", () => {
    expect(buildSubtitledUrl("c", "v", "s", { fontSize: 30 })).toContain(subtitleLayer("s", { fontSize: 30 }));
  });
});

describe("uploadSrtToCloudinary", () => {
  it("strips the .srt extension Cloudinary embeds into the returned public_id", async () => {
    // Real Cloudinary behaviour for "raw" uploads: unlike image/video, raw
    // assets have no separate format field, so the API folds the detected
    // extension straight into public_id — it comes back as "...srt", not the
    // bare id that was sent. This is exactly the bug report: the delivery
    // URL ended up with "....srt.srt" and Cloudinary answered 400.
    fetchMock.mockResolvedValueOnce(jsonRes({ public_id: "pmia_subs_123_abc.srt" }));

    const id = await uploadSrtToCloudinary("c", "p", "1\n00:00:00,000 --> 00:00:01,000\noi\n");

    expect(id).toBe("pmia_subs_123_abc");
  });

  it("leaves an already-bare id untouched", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ public_id: "myfolder/pmia_subs_123_abc" }));

    const id = await uploadSrtToCloudinary("c", "p", "srt");

    expect(id).toBe("myfolder/pmia_subs_123_abc");
  });
});

describe("transcribeAndUploadSrt", () => {
  it("transcribes an already-uploaded video and returns the srt public id", async () => {
    fetchMock
      .mockResolvedValueOnce(binaryRes(500)) // audio download
      .mockResolvedValueOnce(
        jsonRes({ segments: [{ start: 0, end: 1, text: "oi" }], language: "portuguese", text: "oi" })
      )
      .mockResolvedValueOnce(jsonRes({ public_id: "subsX.srt" }));

    const result = await transcribeAndUploadSrt("c", "p", "sk", "vidX");

    // subtitlesPublicId must come back bare — subtitleLayer() appends ".srt"
    // itself, and a public_id that already carries it would double up.
    expect(result).toMatchObject({ subtitlesPublicId: "subsX", language: "portuguese", segmentCount: 1 });
    // It must NOT re-upload the video — it was already uploaded by the caller.
    expect(fetchMock.mock.calls[0][0]).toBe("https://res.cloudinary.com/c/video/upload/vidX.mp3");
  });

  it("refuses a silent video", async () => {
    fetchMock
      .mockResolvedValueOnce(binaryRes(500))
      .mockResolvedValueOnce(jsonRes({ segments: [], language: "unknown", text: "" }));

    await expect(transcribeAndUploadSrt("c", "p", "sk", "vidY")).rejects.toThrow(/Nenhuma fala/);
  });
});

describe("audioUrlFor", () => {
  it("points at Cloudinary's mp3 derivative of the uploaded video", () => {
    expect(audioUrlFor("c", "v")).toBe("https://res.cloudinary.com/c/video/upload/v.mp3");
  });
});

describe("burnSubtitles", () => {
  const base = { cloud: "c", preset: "p", openaiKey: "sk-x", videoUrl: "https://cdn/v.mp4" };

  it("runs upload -> transcribe -> srt upload -> burn and returns the final URL", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ public_id: "vid1" })) // video upload
      .mockResolvedValueOnce(binaryRes(1000)) // audio download
      .mockResolvedValueOnce(
        jsonRes({ segments: [{ start: 0, end: 2, text: "oi" }], language: "portuguese", text: "oi" })
      ) // whisper
      // Cloudinary's real raw-upload response — public_id already carries
      // the extension, which is the exact shape that produced the reported
      // "....srt.srt" 400 before the fix.
      .mockResolvedValueOnce(jsonRes({ public_id: "subs1.srt" })) // srt upload
      .mockResolvedValueOnce(jsonRes({})); // warm

    const result = await burnSubtitles(base);

    expect(result.videoUrl).toContain("l_subtitles:arial_24:subs1.srt");
    expect(result.videoUrl).not.toContain(".srt.srt");
    expect(result.videoUrl).toContain("/vid1.mp4");
    expect(result.language).toBe("portuguese");
    expect(result.segmentCount).toBe(1);
    expect(result.srt).toContain("00:00:00,000 --> 00:00:02,000");

    expect(fetchMock.mock.calls[0][0]).toBe("https://api.cloudinary.com/v1_1/c/video/upload");
    expect(fetchMock.mock.calls[1][0]).toBe("https://res.cloudinary.com/c/video/upload/vid1.mp3");
    expect(fetchMock.mock.calls[2][0]).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect(fetchMock.mock.calls[3][0]).toBe("https://api.cloudinary.com/v1_1/c/raw/upload");
  });

  it("skips transcription when segments are supplied", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ public_id: "vid2" }))
      .mockResolvedValueOnce(jsonRes({ public_id: "subs2" }))
      .mockResolvedValueOnce(jsonRes({}));

    const result = await burnSubtitles({
      ...base,
      segments: [
        { start: 0, end: 1, text: "traduzido" },
        { start: 1, end: 2, text: "manualmente" },
      ],
    });

    expect(result.segmentCount).toBe(2);
    expect(result.transcript).toBe("traduzido manualmente");
    // No Whisper call at all.
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("openai.com"))).toBe(false);
  });

  it("fails clearly when Cloudinary rejects the video", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ error: { message: "preset inválido" } }, false, 400));

    await expect(burnSubtitles(base)).rejects.toThrow(/preset inválido/);
  });

  it("fails clearly when the audio is too large for Whisper", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ public_id: "vid3" }))
      .mockResolvedValueOnce(binaryRes(26 * 1024 * 1024));

    await expect(burnSubtitles(base)).rejects.toThrow(/25 MB/);
  });

  it("surfaces a Whisper failure", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ public_id: "vid4" }))
      .mockResolvedValueOnce(binaryRes(100))
      .mockResolvedValueOnce(jsonRes({ error: "bad key" }, false, 401));

    await expect(burnSubtitles(base)).rejects.toThrow(/Whisper falhou/);
  });

  it("refuses a video with no detected speech instead of burning an empty track", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ public_id: "vid5" }))
      .mockResolvedValueOnce(binaryRes(100))
      .mockResolvedValueOnce(jsonRes({ segments: [], language: "unknown", text: "" }));

    await expect(burnSubtitles(base)).rejects.toThrow(/Nenhuma fala/);
  });

  it("still resolves when warming the derived asset fails", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ public_id: "vid6" }))
      .mockResolvedValueOnce(binaryRes(100))
      .mockResolvedValueOnce(jsonRes({ segments: [{ start: 0, end: 1, text: "a" }], language: "pt", text: "a" }))
      .mockResolvedValueOnce(jsonRes({ public_id: "subs6" }))
      .mockRejectedValueOnce(new Error("cdn down"));

    await expect(burnSubtitles(base)).resolves.toMatchObject({ segmentCount: 1 });
  });
});
