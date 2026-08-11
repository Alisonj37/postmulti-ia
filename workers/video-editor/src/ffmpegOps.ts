// Translates a VideoOperation into a single ffmpeg invocation's argument
// list. Each operation runs as its OWN ffmpeg pass (previous op's output
// file becomes the next op's input) rather than one giant filter_complex
// graph — simpler to reason about, matches the per-step progress the
// Durable Object reports back through KV, and a failure points at exactly
// which operation broke instead of an opaque filtergraph error.

import type { VideoOperation } from "./types.js";

/** Local filesystem paths already resolved by the caller for any external asset an operation needs (subtitle file, watermark image, extra clip/audio) — kept out of this module so it stays pure and network-free. */
export interface ResolvedOperation {
  op: VideoOperation;
  assetPath?: string;
  /** concat_transition only: duration (seconds) of the clip already built so far, needed to time the xfade/acrossfade offset. */
  currentDurationSec?: number;
  /** silence_trim only: the segments to KEEP, computed by the Container's own silencedetect pass against the actual current pipeline file — can't be resolved ahead of time like a downloaded asset. */
  segments?: { start: number; end: number }[];
}

// Sem `-preset`, o libx264 usa "medium" — medido aqui, isso custa 2,3x mais
// tempo de CPU que "veryfast" E ainda gera arquivo MAIOR (586 KB vs 525 KB no
// mesmo clipe). Como cada operação é um processo ffmpeg completo, esse
// multiplicador incide em toda a cadeia. "ultrafast" seria mais rápido ainda,
// mas quadruplica o tamanho do arquivo (2,2 MB), o que só empurra o custo pro
// upload e pro R2. `-threads 0` deixa o ffmpeg usar todos os núcleos
// disponíveis do Container.
const ENCODE = ["-c:v", "libx264", "-preset", "veryfast", "-threads", "0"];

// A janela do xfade (offset..offset+duração) tem que cair estritamente dentro
// dos quadros decodificáveis do primeiro clipe. A duração informada pelo
// navegador costuma ser alguns quadros MAIOR que o último timestamp real
// (comum em gravação de celular com frame rate variável) e, sem esta margem,
// o xfade fica esperando quadros que não existem em vez de falhar — travando
// o job inteiro.
const XFADE_SAFETY_MARGIN_SEC = 0.3;

/** ffmpeg filtergraph syntax treats `:`, `'` and `\` specially inside a filter option value (e.g. ass=path). */
function escapeFilterPath(path: string): string {
  return path.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

const OVERLAY_POSITION: Record<string, string> = {
  north: "(W-w)/2:20",
  south: "(W-w)/2:H-h-20",
  east: "W-w-20:(H-h)/2",
  west: "20:(H-h)/2",
  center: "(W-w)/2:(H-h)/2",
  northeast: "W-w-20:20",
  northwest: "20:20",
  southeast: "W-w-20:H-h-20",
  southwest: "20:H-h-20",
};

/** Builds the ffmpeg argument list for one operation (excluding the `ffmpeg` binary name itself). */
export function buildFfmpegArgsForOperation(inputPath: string, outputPath: string, resolved: ResolvedOperation): string[] {
  const { op } = resolved;

  switch (op.type) {
    case "trim":
      // Re-encoding (not -c copy) trades speed for frame-accurate cuts —
      // stream-copy trims only land on keyframes, which is surprising for
      // users picking an exact start/end.
      return ["-y", "-i", inputPath, "-ss", String(op.start), "-to", String(op.end), ...ENCODE, "-c:a", "aac", outputPath];

    case "burn_captions": {
      if (!resolved.assetPath) throw new Error("burn_captions precisa de um .ass já gravado (assetPath ausente)");
      return ["-y", "-i", inputPath, "-vf", `ass=${escapeFilterPath(resolved.assetPath)}`, ...ENCODE, "-c:a", "copy", outputPath];
    }

    case "watermark": {
      if (!resolved.assetPath) throw new Error("watermark precisa da imagem já baixada (assetPath ausente)");
      const opacity = op.opacity ?? 1;
      const pos = OVERLAY_POSITION[op.position] ?? OVERLAY_POSITION.southeast;
      const filter = `[1:v]format=rgba,colorchannelmixer=aa=${opacity}[wm];[0:v][wm]overlay=${pos}`;
      return ["-y", "-i", inputPath, "-i", resolved.assetPath, "-filter_complex", filter, ...ENCODE, "-c:a", "copy", outputPath];
    }

    case "concat_transition": {
      if (!resolved.assetPath) throw new Error("concat_transition precisa do próximo clipe já baixado (assetPath ausente)");
      // Mesmo com os dois clipes já normalizados em resolução/fps/pixel
      // format, o concat e principalmente o xfade ainda quebram
      // ("Error reinitializing filters!", saída corrompida sem moov atom)
      // quando os arquivos têm TIMEBASE diferente — 1/15360 num e 1/90000
      // no outro é o suficiente. `settb=AVTB` iguala o timebase dentro do
      // próprio filtergraph, que é a única forma de garantir isso
      // independentemente de como cada arquivo foi codificado.
      const prep = (i: number) => `[${i}:v]settb=AVTB,setsar=1,format=yuv420p[v${i}]`;
      if (op.transition === "cut") {
        const filter = `${prep(0)};${prep(1)};[v0][0:a][v1][1:a]concat=n=2:v=1:a=1[v][a]`;
        return ["-y", "-i", inputPath, "-i", resolved.assetPath, "-filter_complex", filter, "-map", "[v]", "-map", "[a]", ...ENCODE, "-c:a", "aac", outputPath];
      }
      const duration = op.durationSec ?? 1;
      const current = resolved.currentDurationSec;
      if (current === undefined) throw new Error("concat_transition com transição precisa de currentDurationSec (duração do clipe atual)");
      // xfade needs its crossfade window (offset..offset+duration) to land
      // strictly inside the first input's actual decodable frames. A
      // browser-reported duration (what currentDurationSec is computed
      // from client-side) is frequently a few frames longer than the real
      // last timestamp — common with variable-frame-rate mobile recordings
      // — and without this margin xfade waits forever for frames past
      // end-of-stream instead of erroring, hanging the whole job.
      const offset = Math.max(0, current - duration - XFADE_SAFETY_MARGIN_SEC);
      const filter =
        `${prep(0)};${prep(1)};` +
        `[v0][v1]xfade=transition=${op.transition}:duration=${duration}:offset=${offset}[v];` +
        `[0:a][1:a]acrossfade=d=${duration}[a]`;
      return ["-y", "-i", inputPath, "-i", resolved.assetPath, "-filter_complex", filter, "-map", "[v]", "-map", "[a]", ...ENCODE, "-c:a", "aac", outputPath];
    }

    case "audio_track": {
      if (!resolved.assetPath) throw new Error("audio_track precisa do áudio já baixado (assetPath ausente)");
      const volume = op.volume ?? 1;
      if (op.mode === "replace") {
        const args = ["-y", "-i", inputPath, "-i", resolved.assetPath, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-shortest"];
        if (volume !== 1) args.push("-filter:a", `volume=${volume}`);
        args.push(outputPath);
        return args;
      }
      const filter = `[0:a][1:a]amix=inputs=2:duration=first:weights=1 ${volume}[a]`;
      return ["-y", "-i", inputPath, "-i", resolved.assetPath, "-filter_complex", filter, "-map", "0:v", "-map", "[a]", "-c:v", "copy", outputPath];
    }

    case "delogo":
      return ["-y", "-i", inputPath, "-vf", `delogo=x=${op.x}:y=${op.y}:w=${op.width}:h=${op.height}`, ...ENCODE, "-c:a", "copy", outputPath];

    case "chromakey": {
      const keyColor = op.keyColor ?? "0x00FF00";
      const similarity = op.similarity ?? 0.3;
      const blend = op.blend ?? 0.1;
      const backgroundColor = op.backgroundColor ?? "black";
      // color= is a filter-graph *source* (no extra -i needed); scale2ref
      // sizes the solid-color background to match the real video's
      // dimensions without a separate ffprobe dimension lookup.
      const filter =
        `color=c=${backgroundColor}:s=16x16[bgsrc];[bgsrc][0:v]scale2ref[bgs][main];` +
        `[main]chromakey=color=${keyColor}:similarity=${similarity}:blend=${blend}[keyed];` +
        `[bgs][keyed]overlay=format=auto[v]`;
      return ["-y", "-i", inputPath, "-filter_complex", filter, "-map", "[v]", "-map", "0:a", ...ENCODE, "-c:a", "copy", outputPath];
    }

    case "silence_trim": {
      const segments = resolved.segments;
      if (!segments || segments.length === 0) {
        throw new Error("silence_trim precisa de segments já detectados (segments ausente) — isso é preenchido pelo Container, não pelo chamador.");
      }
      const expr = segments.map((s) => `between(t,${s.start},${s.end})`).join("+");
      const filter = `[0:v]select='${expr}',setpts=N/FRAME_RATE/TB[v];[0:a]aselect='${expr}',asetpts=N/SR/TB[a]`;
      return ["-y", "-i", inputPath, "-filter_complex", filter, "-map", "[v]", "-map", "[a]", ...ENCODE, "-c:a", "aac", outputPath];
    }

    case "raw_filter":
      return ["-y", "-i", inputPath, ...op.ffmpegArgs, outputPath];

    case "concat_clips":
      // Montado por buildConcatClipsArgs, que precisa dos caminhos de TODOS os
      // clipes já baixados e normalizados — não de um inputPath só. O Container
      // chama aquela função direto; chegar aqui significa que alguém tratou
      // isto como operação de entrada única.
      throw new Error("concat_clips é montado por buildConcatClipsArgs, não por buildFfmpegArgsForOperation.");

    default: {
      const exhaustive: never = op;
      throw new Error(`Operação de vídeo desconhecida: ${JSON.stringify(exhaustive)}`);
    }
  }
}

/** Builds the full ordered pipeline: one ffmpeg arg list per operation, chaining `step-N.mp4` files. */
export function planFfmpegPipeline(
  sourcePath: string,
  workDir: string,
  resolvedOps: ResolvedOperation[],
): { args: string[]; outputPath: string }[] {
  const steps: { args: string[]; outputPath: string }[] = [];
  let input = sourcePath;
  resolvedOps.forEach((resolved, i) => {
    const outputPath = `${workDir}/step-${i}.mp4`;
    steps.push({ args: buildFfmpegArgsForOperation(input, outputPath, resolved), outputPath });
    input = outputPath;
  });
  return steps;
}

/**
 * Junta vários clipes numa passada só.
 *
 * POR QUE ISTO EXISTE (e por que não é otimização prematura):
 *
 * A cadeia de N-1 `concat_transition` recodificava, a cada operação, TUDO o
 * que já tinha sido juntado. Medido com 7 clipes de 10s a 1080x1920 num
 * standard-4 (mesma CPU do Container): 4,8s → 7,2s → 9,1s → 10,9s → 13,0s →
 * 14,7s, mais 2,6s de normalização por clipe = 76s de ffmpeg. Numa passada
 * só, os mesmos 7 clipes levam 18s. O custo encadeado cresce com o QUADRADO
 * do número de clipes; este cresce em linha reta.
 *
 * E não é só tempo: no encadeado o primeiro clipe atravessa 6 recodificações
 * até o fim, acumulando perda de geração. Aqui cada clipe é codificado uma
 * vez só.
 *
 * Os caminhos de vídeo já chegam normalizados (resolução, fps, pixel format e
 * faixa de áudio) pelo Container — este módulo continua puro.
 */
export type ClipTransition = "fade" | "cut" | "wipeleft" | "wiperight";

export interface ConcatClipsPlan {
  /** Caminhos locais dos clipes, JÁ normalizados, em ordem. */
  paths: string[];
  /** Duração real de cada clipe, na mesma ordem. Só necessária quando há alguma transição. */
  durations?: number[];
  /**
   * Transição de cada JUNÇÃO, na ordem — `transitions[i]` liga o clipe i ao
   * i+1, então tem exatamente `paths.length - 1` itens.
   *
   * É por junção, e não uma para o conjunto, porque senão trocar a transição
   * de um único par obrigaria a voltar para a cadeia encadeada e o custo
   * saltaria de linear para quadrático — um precipício de desempenho escondido
   * atrás de um seletor da tela.
   */
  transitions: ClipTransition[];
  transitionDurationSec?: number;
}

export function buildConcatClipsArgs(outputPath: string, plan: ConcatClipsPlan): string[] {
  const { paths, transitions } = plan;
  if (paths.length < 2) throw new Error("concat_clips precisa de pelo menos 2 clipes.");
  if (transitions.length !== paths.length - 1) {
    throw new Error("concat_clips precisa de uma transição por junção (nº de clipes menos um).");
  }

  const inputs = paths.flatMap((p) => ["-i", p]);
  // settb=AVTB é o que iguala o timebase dentro do filtergraph: dois arquivos
  // com timescale diferente (1/15360 e 1/90000) quebram o concat mesmo já
  // casando em resolução e fps.
  const prep = paths
    .map((_, i) => `[${i}:v]settb=AVTB,setsar=1[v${i}];[${i}:a]asettb=AVTB[a${i}]`)
    .join(";");

  // Tudo corte seco: um concat de N entradas só, em vez de N-1 pares
  // encadeados. Menos nós no filtergraph para o caso mais comum.
  if (transitions.every((t) => t === "cut")) {
    const maps = paths.map((_, i) => `[v${i}][a${i}]`).join("");
    const filter = `${prep};${maps}concat=n=${paths.length}:v=1:a=1[v][a]`;
    return ["-y", ...inputs, "-filter_complex", filter, "-map", "[v]", "-map", "[a]", ...ENCODE, "-c:a", "aac", outputPath];
  }

  const durations = plan.durations;
  if (!durations || durations.length !== paths.length || durations.some((d) => !Number.isFinite(d) || d <= 0)) {
    throw new Error("concat_clips com transição precisa da duração de cada clipe.");
  }
  const d = plan.transitionDurationSec ?? 1;

  // O offset de cada xfade é medido no ACUMULADO até ali, e cada transição
  // encurta o total em `d` — errar isso faz o xfade esperar por quadros que
  // não existem e travar o ffmpeg em vez de falhar. Um corte seco no meio do
  // caminho não encurta nada, então soma a duração cheia.
  const steps: string[] = [];
  let running = durations[0];
  let vLabel = "v0";
  let aLabel = "a0";

  for (let i = 1; i < paths.length; i++) {
    const transition = transitions[i - 1];
    const last = i === paths.length - 1;
    const outV = last ? "v" : `xv${i}`;
    const outA = last ? "a" : `xa${i}`;

    if (transition === "cut") {
      // concat com v=1:a=1 consome as entradas intercaladas e devolve as duas
      // saídas de uma vez — por isso vídeo e áudio saem no mesmo passo aqui.
      steps.push(`[${vLabel}][${aLabel}][v${i}][a${i}]concat=n=2:v=1:a=1[${outV}][${outA}]`);
      running = running + durations[i];
    } else {
      const offset = Math.max(0, running - d - XFADE_SAFETY_MARGIN_SEC);
      steps.push(`[${vLabel}][v${i}]xfade=transition=${transition}:duration=${d}:offset=${offset}[${outV}]`);
      steps.push(`[${aLabel}][a${i}]acrossfade=d=${d}[${outA}]`);
      running = running + durations[i] - d;
    }

    vLabel = outV;
    aLabel = outA;
  }

  const filter = `${prep};${steps.join(";")}`;
  return ["-y", ...inputs, "-filter_complex", filter, "-map", "[v]", "-map", "[a]", ...ENCODE, "-c:a", "aac", outputPath];
}
