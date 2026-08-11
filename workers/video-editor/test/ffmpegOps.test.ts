import { describe, it, expect } from "vitest";
import { buildConcatClipsArgs, buildFfmpegArgsForOperation, planFfmpegPipeline } from "../src/ffmpegOps";

/** Valor que segue uma flag na lista de argumentos. */
function argValue(args: string[], flag: string): string {
  return args[args.indexOf(flag) + 1] ?? "";
}

const IN = "/tmp/in.mp4";
const OUT = "/tmp/out.mp4";
// Espelha o ENCODE de src/ffmpegOps.ts: sem -preset o libx264 usa "medium",
// que medimos custar 2,3x mais CPU — caro num Container onde cada operação é
// um processo ffmpeg inteiro.
const ENCODE = ["-c:v", "libx264", "-preset", "veryfast", "-threads", "0"];

describe("buildFfmpegArgsForOperation — trim", () => {
  it("re-encodes for a frame-accurate cut between start and end", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, { op: { type: "trim", start: 1.5, end: 3.2 } });
    expect(args).toEqual(["-y", "-i", IN, "-ss", "1.5", "-to", "3.2", ...ENCODE, "-c:a", "aac", OUT]);
  });
});

describe("buildFfmpegArgsForOperation — burn_captions", () => {
  it("burns the .ass file via the ass filter", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "burn_captions", words: [] },
      assetPath: "/tmp/captions.ass",
    });
    expect(args).toEqual(["-y", "-i", IN, "-vf", "ass=/tmp/captions.ass", ...ENCODE, "-c:a", "copy", OUT]);
  });

  it("escapes colons in the .ass path, since ffmpeg filter syntax treats : as an option separator", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "burn_captions", words: [] },
      assetPath: "/tmp/cap:tions.ass",
    });
    expect(args).toContain("ass=/tmp/cap\\:tions.ass");
  });

  it("throws when the .ass asset wasn't resolved", () => {
    expect(() => buildFfmpegArgsForOperation(IN, OUT, { op: { type: "burn_captions", words: [] } })).toThrow(/assetPath/);
  });
});

describe("buildFfmpegArgsForOperation — watermark", () => {
  it("overlays the watermark image at the given position, with default full opacity", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "watermark", imageUrl: "https://x/logo.png", position: "south" },
      assetPath: "/tmp/wm.png",
    });
    expect(args).toEqual([
      "-y",
      "-i",
      IN,
      "-i",
      "/tmp/wm.png",
      "-filter_complex",
      "[1:v]format=rgba,colorchannelmixer=aa=1[wm];[0:v][wm]overlay=(W-w)/2:H-h-20",
      ...ENCODE,
      "-c:a",
      "copy",
      OUT,
    ]);
  });

  it("applies a custom opacity", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "watermark", imageUrl: "https://x/logo.png", position: "northeast", opacity: 0.5 },
      assetPath: "/tmp/wm.png",
    });
    expect(args).toContain("[1:v]format=rgba,colorchannelmixer=aa=0.5[wm];[0:v][wm]overlay=W-w-20:20");
  });
});

describe("buildFfmpegArgsForOperation — concat_transition", () => {
  it("uses the concat filter for a hard cut, no transition duration needed", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "concat_transition", nextClipUrl: "https://x/next.mp4", transition: "cut" },
      assetPath: "/tmp/next.mp4",
    });
    expect(args).toEqual([
      "-y",
      "-i",
      IN,
      "-i",
      "/tmp/next.mp4",
      "-filter_complex",
      "[0:v]settb=AVTB,setsar=1,format=yuv420p[v0];[1:v]settb=AVTB,setsar=1,format=yuv420p[v1];[v0][0:a][v1][1:a]concat=n=2:v=1:a=1[v][a]",
      "-map",
      "[v]",
      "-map",
      "[a]",
      ...ENCODE,
      "-c:a",
      "aac",
      OUT,
    ]);
  });

  it("uses xfade/acrossfade for a fade, offset by the current clip's duration minus the transition length minus a safety margin", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "concat_transition", nextClipUrl: "https://x/next.mp4", transition: "fade", durationSec: 1 },
      assetPath: "/tmp/next.mp4",
      currentDurationSec: 10,
    });
    // offset = 10 - 1 - 0.3 safety margin = 8.7, not a bare 9 — see the
    // xfade-hang comment in ffmpegOps.ts for why a margem existe. O settb=AVTB
    // nos dois lados é o que impede o "Error reinitializing filters!" quando
    // os arquivos têm timebase diferente (verificado com ffmpeg real).
    expect(args).toContain(
      "[0:v]settb=AVTB,setsar=1,format=yuv420p[v0];[1:v]settb=AVTB,setsar=1,format=yuv420p[v1];" +
        "[v0][v1]xfade=transition=fade:duration=1:offset=8.7[v];[0:a][1:a]acrossfade=d=1[a]",
    );
  });

  it("clamps the xfade offset to 0 instead of going negative when the margin would push it below the clip start", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "concat_transition", nextClipUrl: "https://x/next.mp4", transition: "fade", durationSec: 1 },
      assetPath: "/tmp/next.mp4",
      currentDurationSec: 1.1,
    });
    expect(args.join(" ")).toContain("xfade=transition=fade:duration=1:offset=0[v]");
  });

  it("throws when a transition (not a cut) is missing currentDurationSec", () => {
    expect(() =>
      buildFfmpegArgsForOperation(IN, OUT, {
        op: { type: "concat_transition", nextClipUrl: "https://x/next.mp4", transition: "fade" },
        assetPath: "/tmp/next.mp4",
      }),
    ).toThrow(/currentDurationSec/);
  });
});

describe("buildFfmpegArgsForOperation — audio_track", () => {
  it("mixes a second audio track in, weighted by volume", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "audio_track", audioUrl: "https://x/sfx.mp3", mode: "mix", volume: 0.5 },
      assetPath: "/tmp/audio.mp3",
    });
    expect(args).toEqual([
      "-y",
      "-i",
      IN,
      "-i",
      "/tmp/audio.mp3",
      "-filter_complex",
      "[0:a][1:a]amix=inputs=2:duration=first:weights=1 0.5[a]",
      "-map",
      "0:v",
      "-map",
      "[a]",
      "-c:v",
      "copy",
      OUT,
    ]);
  });

  it("replaces the audio track entirely when mode is replace, no volume filter at the default volume", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "audio_track", audioUrl: "https://x/track.mp3", mode: "replace" },
      assetPath: "/tmp/audio.mp3",
    });
    expect(args).toEqual(["-y", "-i", IN, "-i", "/tmp/audio.mp3", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-shortest", OUT]);
  });

  it("adds a volume filter when replacing at a non-default volume", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "audio_track", audioUrl: "https://x/track.mp3", mode: "replace", volume: 0.7 },
      assetPath: "/tmp/audio.mp3",
    });
    expect(args).toContain("volume=0.7");
  });
});

describe("buildFfmpegArgsForOperation — delogo", () => {
  it("builds the delogo filter from the pixel rectangle", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "delogo", x: 10, y: 20, width: 100, height: 50 },
    });
    expect(args).toEqual(["-y", "-i", IN, "-vf", "delogo=x=10:y=20:w=100:h=50", ...ENCODE, "-c:a", "copy", OUT]);
  });
});

describe("buildFfmpegArgsForOperation — chromakey", () => {
  it("keys out the default green and composites over black with default similarity/blend", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, { op: { type: "chromakey" } });
    expect(args).toEqual([
      "-y",
      "-i",
      IN,
      "-filter_complex",
      "color=c=black:s=16x16[bgsrc];[bgsrc][0:v]scale2ref[bgs][main];" +
        "[main]chromakey=color=0x00FF00:similarity=0.3:blend=0.1[keyed];" +
        "[bgs][keyed]overlay=format=auto[v]",
      "-map",
      "[v]",
      "-map",
      "0:a",
      ...ENCODE,
      "-c:a",
      "copy",
      OUT,
    ]);
  });

  it("uses a custom key color, similarity, blend and background color", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "chromakey", keyColor: "0x0000FF", similarity: 0.2, blend: 0.05, backgroundColor: "#ffffff" },
    });
    expect(args).toContain(
      "color=c=#ffffff:s=16x16[bgsrc];[bgsrc][0:v]scale2ref[bgs][main];" +
        "[main]chromakey=color=0x0000FF:similarity=0.2:blend=0.05[keyed];" +
        "[bgs][keyed]overlay=format=auto[v]",
    );
  });
});

describe("buildFfmpegArgsForOperation — silence_trim", () => {
  it("builds a select/aselect filter that keeps only the resolved segments", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "silence_trim" },
      segments: [{ start: 0, end: 2 }, { start: 3.5, end: 8 }],
    });
    expect(args).toEqual([
      "-y",
      "-i",
      IN,
      "-filter_complex",
      "[0:v]select='between(t,0,2)+between(t,3.5,8)',setpts=N/FRAME_RATE/TB[v];" +
        "[0:a]aselect='between(t,0,2)+between(t,3.5,8)',asetpts=N/SR/TB[a]",
      "-map",
      "[v]",
      "-map",
      "[a]",
      ...ENCODE,
      "-c:a",
      "aac",
      OUT,
    ]);
  });

  it("throws when segments weren't resolved (detection pass didn't run)", () => {
    expect(() => buildFfmpegArgsForOperation(IN, OUT, { op: { type: "silence_trim" } })).toThrow(/segments/);
  });

  it("throws when segments is an empty array", () => {
    expect(() => buildFfmpegArgsForOperation(IN, OUT, { op: { type: "silence_trim" }, segments: [] })).toThrow(/segments/);
  });
});

describe("buildFfmpegArgsForOperation — raw_filter", () => {
  it("passes the raw ffmpeg args straight through between -i and the output path", () => {
    const args = buildFfmpegArgsForOperation(IN, OUT, {
      op: { type: "raw_filter", ffmpegArgs: ["-vf", "hue=s=0"] },
    });
    expect(args).toEqual(["-y", "-i", IN, "-vf", "hue=s=0", OUT]);
  });
});

describe("planFfmpegPipeline", () => {
  it("chains each operation's output into the next one's input", () => {
    const steps = planFfmpegPipeline("/tmp/source.mp4", "/tmp/work", [
      { op: { type: "trim", start: 0, end: 5 } },
      { op: { type: "raw_filter", ffmpegArgs: ["-vf", "hue=s=0"] } },
    ]);

    expect(steps).toHaveLength(2);
    expect(steps[0].args).toContain("/tmp/source.mp4");
    expect(steps[0].outputPath).toBe("/tmp/work/step-0.mp4");
    expect(steps[1].args).toContain("/tmp/work/step-0.mp4");
    expect(steps[1].outputPath).toBe("/tmp/work/step-1.mp4");
  });
});

describe("buildConcatClipsArgs", () => {
  const paths = ["/w/a.mp4", "/w/b.mp4", "/w/c.mp4"];
  const durations = [10, 8, 6];
  const cortes: ("cut" | "fade" | "wipeleft" | "wiperight")[] = ["cut", "cut"];
  const fades: ("cut" | "fade" | "wipeleft" | "wiperight")[] = ["fade", "fade"];

  it("uma invocação só, com todos os clipes como entrada", () => {
    // É isto que tira o custo quadrático: encadeado, cada junção recodificava
    // tudo o que já tinha sido juntado.
    const args = buildConcatClipsArgs("/w/out.mp4", { paths, transitions: cortes });
    expect(args.filter((a) => a === "-i")).toHaveLength(3);
    expect(args.filter((a) => a === "-filter_complex")).toHaveLength(1);
  });

  it("tudo corte seco vira um concat único de N entradas", () => {
    const filtro = argValue(buildConcatClipsArgs("/w/out.mp4", { paths, transitions: cortes }), "-filter_complex");
    expect(filtro).toContain("concat=n=3:v=1:a=1");
    expect(filtro).not.toContain("xfade");
  });

  it("iguala o timebase das entradas — sem isso o concat quebra", () => {
    const filtro = argValue(buildConcatClipsArgs("/w/out.mp4", { paths, transitions: cortes }), "-filter_complex");
    expect(filtro).toContain("settb=AVTB");
  });

  it("transição encadeia um xfade por junção", () => {
    const filtro = argValue(
      buildConcatClipsArgs("/w/out.mp4", { paths, durations, transitions: fades, transitionDurationSec: 1 }),
      "-filter_complex",
    );
    expect((filtro.match(/xfade=/g) || [])).toHaveLength(2);
    expect((filtro.match(/acrossfade=/g) || [])).toHaveLength(2);
  });

  it("o offset acumula e desconta cada transição", () => {
    // 1º: 10 - 1 - margem. 2º: (10 + 8 - 1) - 1 - margem.
    const filtro = argValue(
      buildConcatClipsArgs("/w/out.mp4", { paths, durations, transitions: fades, transitionDurationSec: 1 }),
      "-filter_complex",
    );
    expect(filtro).toContain("offset=8.7");
    expect(filtro).toContain("offset=15.7");
  });

  it("mistura corte e transição na MESMA passada", () => {
    // Cair na cadeia encadeada só porque um par usa fade devolveria o custo
    // quadrático — o precipício que esta operação existe para eliminar.
    const args = buildConcatClipsArgs("/w/out.mp4", {
      paths,
      durations,
      transitions: ["cut", "fade"],
      transitionDurationSec: 1,
    });
    const filtro = argValue(args, "-filter_complex");
    expect(args.filter((a) => a === "-filter_complex")).toHaveLength(1);
    expect(filtro).toContain("concat=n=2:v=1:a=1");
    expect((filtro.match(/xfade=/g) || [])).toHaveLength(1);
  });

  it("um corte no meio não encurta o acumulado, a transição depois dele sim", () => {
    // Depois de um corte seco, o acumulado é 10 + 8 = 18; o xfade seguinte
    // começa em 18 - 1 - margem. Descontar como se o corte fosse cruzada
    // colocaria o xfade cedo demais e deixaria um pedaço preto no meio.
    const filtro = argValue(
      buildConcatClipsArgs("/w/out.mp4", { paths, durations, transitions: ["cut", "fade"], transitionDurationSec: 1 }),
      "-filter_complex",
    );
    expect(filtro).toContain("offset=16.7");
  });

  it("com transição, sem duração de clipe é erro — não um xfade que trava", () => {
    // Um offset errado faz o xfade esperar quadros que não existem, e o job
    // fica girando em vez de falhar.
    expect(() => buildConcatClipsArgs("/w/out.mp4", { paths, transitions: fades })).toThrow(/duração/i);
    expect(() =>
      buildConcatClipsArgs("/w/out.mp4", { paths, durations: [10, 0, 6], transitions: fades }),
    ).toThrow(/duração/i);
  });

  it("uma transição a menos que junções é erro", () => {
    // Silenciar isso faria a última junção herdar a transição errada.
    expect(() => buildConcatClipsArgs("/w/out.mp4", { paths, transitions: ["cut"] })).toThrow(/uma transição por junção/i);
  });

  it("menos de dois clipes não é junção", () => {
    expect(() => buildConcatClipsArgs("/w/out.mp4", { paths: ["/w/a.mp4"], transitions: [] })).toThrow(/pelo menos 2/);
  });

  it("o último rótulo é o que vai para o -map", () => {
    const args = buildConcatClipsArgs("/w/out.mp4", {
      paths,
      durations,
      transitions: ["wipeleft", "wipeleft"],
      transitionDurationSec: 1,
    });
    expect(argValue(args, "-filter_complex")).toContain("[v]");
    expect(args).toContain("[v]");
    expect(args).toContain("[a]");
  });
});
