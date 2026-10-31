import { describe, expect, it } from "vitest";
import {
  buildVideoUseInventory,
  DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT,
  parseVideoUseNaturalCommand,
  runVideoUsePipeline,
} from "../../cf-shared/videoUseEngine";

describe("video-use engine (browser-use/video-use)", () => {
  it("builds a lightweight word-level transcript inventory and detects fillers, pauses, and false starts", () => {
    const inventory = buildVideoUseInventory(DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT, {
      removeFillers: true,
      removeFalseStarts: true,
      removeSilences: true,
      maxSilenceSeconds: 0.35,
    });
    expect(inventory.tokens.length).toBeGreaterThan(20);
    expect(inventory.originalDurationSeconds).toBeGreaterThan(10);

    const fillers = inventory.tokens.filter((t) => t.kind === "filler");
    const silences = inventory.tokens.filter((t) => t.kind === "silence");
    const falseStarts = inventory.tokens.filter((t) => t.kind === "false_start");

    expect(fillers.length).toBeGreaterThan(0);
    expect(silences.length).toBeGreaterThan(0);
    expect(falseStarts.length).toBeGreaterThan(0);
  });

  it("parses natural language editing commands into video-use options", () => {
    const opts = parseVideoUseNaturalCommand(
      "Corte agressivo, remova todos os uhms e pausas, legendas de 2 palavras em UPPERCASE, color grading cyberpunk neon",
    );
    expect(opts.removeFillers).toBe(true);
    expect(opts.removeSilences).toBe(true);
    expect(opts.maxSilenceSeconds).toBe(0.22);
    expect(opts.wordsPerCaption).toBe(2);
    expect(opts.uppercaseCaptions).toBe(true);
    expect(opts.colorGradeId).toBe("cyberpunk-neon");
  });

  it("runs the full video-use smart-cut pipeline with 30ms anti-pop fades, 2-word captions, and self-evaluation", () => {
    const result = runVideoUsePipeline({
      transcriptText: DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT,
      naturalCommand:
        "Remova todos os uhms, gagueiras e pausas > 0.3s, aplique legendas de 2 palavras em UPPERCASE e color grading Teal & Orange",
    });

    expect(result.inventorySizeKb).toBeLessThan(25);
    expect(result.finalDurationSeconds).toBeLessThan(result.originalDurationSeconds);
    expect(result.savedSeconds).toBeGreaterThan(2);
    expect(result.fillerCutCount).toBeGreaterThan(0);
    expect(result.falseStartCutCount).toBeGreaterThan(0);
    expect(result.silenceCutCount).toBeGreaterThan(0);
    expect(result.audioBoundaryFadeMs).toBe(30);

    // Every kept segment has 30ms audio boundary fade-in and fade-out
    for (const seg of result.keepSegments) {
      expect(seg.fadeInMs).toBe(30);
      expect(seg.fadeOutMs).toBe(30);
    }

    // 2-word uppercase burned-in captions
    expect(result.captions.length).toBeGreaterThan(5);
    for (const cap of result.captions) {
      expect(cap.text).toBe(cap.text.toUpperCase());
      expect(cap.words.length).toBeLessThanOrEqual(2);
      expect(cap.outputEnd).toBeGreaterThan(cap.outputStart);
    }

    // Self-evaluation loop passes with high score
    expect(result.evaluation.passed).toBe(true);
    expect(result.evaluation.score).toBeGreaterThanOrEqual(90);
    expect(result.ffmpegScript).toContain("afade=t=in:st=0:d=0.030");
    expect(result.ffmpegScript).toContain("loudnorm=I=-14:TP=-1.5:LRA=11");
  });
});
