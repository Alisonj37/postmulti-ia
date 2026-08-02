import { describe, it, expect } from "vitest";
import { buildAssSubtitles } from "../src/ass";

describe("buildAssSubtitles", () => {
  it("builds a Style line with the default highlight/base colours, converted to ASS's &HBBGGRR order", () => {
    const doc = buildAssSubtitles([{ word: "oi", start: 0, end: 0.5 }]);

    expect(doc).toContain("PlayResX: 1080");
    expect(doc).toContain("PlayResY: 1920");
    // highlightColor #FFD60A -> &H000AD6FF, color #FFFFFF -> &H00FFFFFF
    expect(doc).toContain("Style: Default,Arial,44,&H000AD6FF,&H00FFFFFF");
  });

  it("respects custom style overrides", () => {
    const doc = buildAssSubtitles([{ word: "oi", start: 0, end: 0.5 }], {
      fontSize: 60,
      fontFamily: "Impact",
      color: "#00FF00",
      highlightColor: "#FF0000",
    });

    // highlightColor #FF0000 -> &H000000FF, color #00FF00 -> &H0000FF00
    expect(doc).toContain("Style: Default,Impact,60,&H000000FF,&H0000FF00");
  });

  it("emits one Dialogue line per burst, with per-word \\k timing that runs until the next word starts", () => {
    const doc = buildAssSubtitles([
      { word: "e", start: 0, end: 0.3 },
      { word: "aí", start: 0.3, end: 0.6 },
    ]);

    expect(doc).toContain("Dialogue: 0,0:00:00.00,0:00:00.60,Default,,0,0,0,,{\\k30}e {\\k30}aí");
  });

  it("starts a new burst once maxWords is reached", () => {
    const doc = buildAssSubtitles(
      [
        { word: "um", start: 0, end: 0.2 },
        { word: "dois", start: 0.2, end: 0.4 },
        { word: "três", start: 0.4, end: 0.6 },
        { word: "quatro", start: 0.6, end: 0.8 },
      ],
      { maxWords: 3 },
    );

    const dialogueLines = doc.split("\n").filter((l) => l.startsWith("Dialogue:"));
    expect(dialogueLines).toHaveLength(2);
    expect(dialogueLines[0]).toContain("um");
    expect(dialogueLines[0]).toContain("dois");
    expect(dialogueLines[0]).toContain("três");
    expect(dialogueLines[0]).not.toContain("quatro");
    expect(dialogueLines[1]).toContain("quatro");
  });

  it("starts a new burst early on a long pause, even under maxWords", () => {
    const doc = buildAssSubtitles(
      [
        { word: "um", start: 0, end: 0.2 },
        { word: "dois", start: 2, end: 2.2 }, // 1.8s gap — well past the 0.6s default
      ],
      { maxWords: 4 },
    );

    const dialogueLines = doc.split("\n").filter((l) => l.startsWith("Dialogue:"));
    expect(dialogueLines).toHaveLength(2);
    expect(dialogueLines[0]).toContain("um");
    expect(dialogueLines[1]).toContain("dois");
  });

  it("escapes ASS override-block delimiters in word text", () => {
    const doc = buildAssSubtitles([{ word: "{oi}\\", start: 0, end: 0.5 }]);

    expect(doc).toContain("\\{oi\\}\\\\");
  });

  it("returns just the header (no Dialogue lines) for an empty word list", () => {
    const doc = buildAssSubtitles([]);

    expect(doc).not.toContain("Dialogue:");
    expect(doc).toContain("[Events]");
  });
});
