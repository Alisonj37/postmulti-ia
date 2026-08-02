import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  segmentsToSrt,
  toDirectUrl,
  audioUrlFor,
  buildSubtitledUrl,
  subtitleLayer,
  uploadSrtToCloudinary,
  transcribeAndUploadSrt,
  transcribeAudio,
  wordsFromSegments,
  groupWordsIntoBursts,
  burstLayer,
  burstLayers,
  buildBurstSubtitledUrl,
  transcribeAndBuildBursts,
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
    // Bursts are timed against words, but segments still back the returned
    // .srt transcript — both granularities are asked for in the same call.
    expect(body.getAll("timestamp_granularities[]")).toEqual(["segment", "word"]);
  });

  it("returns an empty words array when Whisper sends none", async () => {
    fetchMock
      .mockResolvedValueOnce(binaryRes(500))
      .mockResolvedValueOnce(jsonRes({ segments: [{ start: 0, end: 1, text: "oi" }], language: "pt", text: "oi" }));

    const result = await transcribeAudio("sk", "https://cdn/a.mp3");

    expect(result.words).toEqual([]);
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

describe("groupWordsIntoBursts", () => {
  const words = [
    { word: "e", start: 0, end: 0.2 },
    { word: "aí", start: 0.2, end: 0.5 },
    { word: "pessoal", start: 0.5, end: 1 },
    { word: "mais", start: 1, end: 1.3 },
  ];

  it("groups up to maxWords words per burst — small bursts, not one block per sentence", () => {
    const bursts = groupWordsIntoBursts(words, { maxWords: 3, maxGapSeconds: 10 });

    expect(bursts).toEqual([
      { text: "e aí pessoal", start: 0, end: 1 },
      { text: "mais", start: 1, end: 1.3 },
    ]);
  });

  it("starts a new burst early on a long pause, even under maxWords", () => {
    const withPause = [
      { word: "um", start: 0, end: 0.3 },
      { word: "dois", start: 2, end: 2.3 }, // 1.7s gap — well past the 0.6s default
    ];

    const bursts = groupWordsIntoBursts(withPause, { maxWords: 4 });

    expect(bursts).toEqual([
      { text: "um", start: 0, end: 0.3 },
      { text: "dois", start: 2, end: 2.3 },
    ]);
  });

  it("returns nothing for an empty word list", () => {
    expect(groupWordsIntoBursts([])).toEqual([]);
  });
});

describe("burstLayer", () => {
  it("builds an l_text layer timed to the burst, with the accent-yellow default and no background box", () => {
    const layer = burstLayer({ text: "e aí", start: 1.2, end: 1.9 });

    expect(layer).toBe("l_text:arial_44_bold:e%20a%C3%AD,co_rgb:FFD60A,y_160,g_south,so_1.20,eo_1.90,fl_layer_apply");
  });

  it("escapes commas and slashes in the burst text — both are transformation delimiters", () => {
    const layer = burstLayer({ text: "a, b/c", start: 0, end: 1 });

    expect(layer).toContain("a%2C%20b%2Fc");
  });

  it("adds a background box only when one is set — default is floating text", () => {
    const withoutBg = burstLayer({ text: "x", start: 0, end: 1 });
    const withBg = burstLayer({ text: "x", start: 0, end: 1 }, { background: "black" });

    expect(withoutBg).not.toContain("b_");
    expect(withBg).toContain("b_black");
  });

  it("omits the y offset for center position, since it has no edge to offset from", () => {
    const layer = burstLayer({ text: "x", start: 0, end: 1 }, { position: "center" });

    expect(layer).toContain("g_center");
    expect(layer).not.toContain("y_");
  });
});

describe("burstLayers / buildBurstSubtitledUrl", () => {
  const bursts = [
    { text: "e aí", start: 0, end: 0.5 },
    { text: "pessoal", start: 0.5, end: 1 },
  ];

  it("produces one layer fragment per burst, in order", () => {
    const layers = burstLayers(bursts);
    expect(layers).toHaveLength(2);
    expect(layers[0]).toContain("so_0.00,eo_0.50");
    expect(layers[1]).toContain("so_0.50,eo_1.00");
  });

  it("stacks all burst layers into one delivery URL", () => {
    const url = buildBurstSubtitledUrl("mycloud", "vid1", bursts);
    const layers = burstLayers(bursts);

    expect(url).toBe(`https://res.cloudinary.com/mycloud/video/upload/${layers.join("/")}/q_auto/vid1.mp4`);
  });
});

describe("transcribeAndBuildBursts", () => {
  it("transcribes an already-uploaded video and groups its words into bursts", async () => {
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

    const result = await transcribeAndBuildBursts("sk", "c", "vidX");

    expect(result.bursts).toEqual([{ text: "oi mundo", start: 0, end: 1 }]);
    expect(result.language).toBe("portuguese");
    expect(result.segmentCount).toBe(1);
    // It must NOT re-upload the video — it was already uploaded by the caller.
    expect(fetchMock.mock.calls[0][0]).toBe("https://res.cloudinary.com/c/video/upload/vidX.mp3");
  });

  it("falls back to even per-word timing when Whisper sends no word data", async () => {
    fetchMock
      .mockResolvedValueOnce(binaryRes(500))
      .mockResolvedValueOnce(jsonRes({ segments: [{ start: 0, end: 2, text: "um dois" }], language: "pt", text: "um dois" }));

    const result = await transcribeAndBuildBursts("sk", "c", "vidY");

    expect(result.bursts).toEqual([{ text: "um dois", start: 0, end: 2 }]);
  });

  it("refuses a silent video", async () => {
    fetchMock
      .mockResolvedValueOnce(binaryRes(500))
      .mockResolvedValueOnce(jsonRes({ segments: [], language: "unknown", text: "" }));

    await expect(transcribeAndBuildBursts("sk", "c", "vidZ")).rejects.toThrow(/Nenhuma fala/);
  });
});

describe("burnSubtitles", () => {
  const base = { cloud: "c", preset: "p", openaiKey: "sk-x", videoUrl: "https://cdn/v.mp4" };

  it("runs upload -> transcribe -> burn as timed bursts and returns the final URL", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ public_id: "vid1" })) // video upload
      .mockResolvedValueOnce(binaryRes(1000)) // audio download
      .mockResolvedValueOnce(
        jsonRes({
          segments: [{ start: 0, end: 2, text: "oi mundo" }],
          words: [
            { word: "oi", start: 0, end: 0.8 },
            { word: "mundo", start: 0.9, end: 2 },
          ],
          language: "portuguese",
          text: "oi mundo",
        })
      ) // whisper
      .mockResolvedValueOnce(jsonRes({})); // warm

    const result = await burnSubtitles(base);

    // Bursts, not a whole-sentence block — and no raw .srt upload needed,
    // since the text is embedded straight into the transformation URL.
    expect(result.videoUrl).toContain("l_text:arial_44_bold:oi%20mundo");
    expect(result.videoUrl).toContain("co_rgb:FFD60A");
    expect(result.videoUrl).toContain("/vid1.mp4");
    expect(result.language).toBe("portuguese");
    expect(result.segmentCount).toBe(1);
    expect(result.srt).toContain("00:00:00,000 --> 00:00:02,000");

    expect(fetchMock.mock.calls[0][0]).toBe("https://api.cloudinary.com/v1_1/c/video/upload");
    expect(fetchMock.mock.calls[1][0]).toBe("https://res.cloudinary.com/c/video/upload/vid1.mp3");
    expect(fetchMock.mock.calls[2][0]).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect(fetchMock.mock.calls).toHaveLength(4);
  });

  it("skips transcription when segments are supplied", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ public_id: "vid2" }))
      .mockResolvedValueOnce(jsonRes({})); // warm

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
      .mockRejectedValueOnce(new Error("cdn down"));

    await expect(burnSubtitles(base)).resolves.toMatchObject({ segmentCount: 1 });
  });
});
