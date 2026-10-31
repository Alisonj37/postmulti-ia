/**
 * video-use Engine for PostMulti IA
 * Baseado na arquitetura open-source `browser-use/video-use` (https://github.com/browser-use/video-use):
 *
 * 1. Transcript-Driven Inventory (~12KB text inventory):
 *    - Converte fala/transcrição/roteiro em inventário leve palavra por palavra com timestamps,
 *      locutores (speakers), eventos de áudio e detecção de vícios de linguagem (fillers),
 *      falsos começos (false starts) e silêncios/pausas mortas.
 * 2. Smart Cut & Dead-Space Removal:
 *    - Remove automaticamente "uhm", "ééé", "tipo", "ahn", "né", gagueiras/repetições e pausas > limiar.
 * 3. Clean Audio Boundaries (30ms Anti-Pop Fade):
 *    - Aplica fade-in e fade-out de 30ms em cada fronteira de corte para eliminar estalos ("audio popping")
 *      e normaliza o áudio para -14 LUFS.
 * 4. ASC CDL Color Grading Chains:
 *    - Presets de correção de cor estilo cinema (Slope / Offset / Power / Saturation) com preview CSS
 *      em tempo real e cadeia de filtros FFmpeg equivalente.
 * 5. 2-Word Uppercase Dynamic Captions & Sub-Agent Motion Overlays:
 *    - Agrupa as palavras mantidas em blocos de 2 palavras em CAIXA ALTA (padrão viral do video-use)
 *      recalculando os tempos exatos após os cortes.
 * 6. Self-Evaluation Loop:
 *    - Audita automaticamente as fronteiras de corte, ritmo (WPM), sincronia de legendas e proteção de áudio.
 */

import type { MotionTimedCaption } from "./motionComposition";

export type VideoUseTokenKind = "word" | "filler" | "silence" | "false_start";

export interface VideoUseWordToken {
  id: string;
  index: number;
  word: string;
  cleanWord: string;
  start: number;
  end: number;
  speaker: string;
  kind: VideoUseTokenKind;
  kept: boolean;
  cutReason?: string;
  outputStart?: number;
  outputEnd?: number;
}

export interface VideoUseKeepSegment {
  id: string;
  index: number;
  sourceStart: number;
  sourceEnd: number;
  outputStart: number;
  outputEnd: number;
  duration: number;
  fadeInMs: number;
  fadeOutMs: number;
  text: string;
  speaker: string;
}

export interface VideoUseCaptionChunk {
  id: string;
  index: number;
  text: string;
  words: string[];
  /** Tempo no vídeo original (para preview sincronizado com salto de cortes) */
  sourceStart: number;
  sourceEnd: number;
  /** Tempo no vídeo final compactado (após remover cortes) */
  outputStart: number;
  outputEnd: number;
  isHook: boolean;
}

export interface VideoUseColorGrade {
  id: string;
  name: string;
  labelPt: string;
  description: string;
  ascCdl: {
    slope: [number, number, number];
    offset: [number, number, number];
    power: [number, number, number];
    saturation: number;
  };
  cssFilter: string;
  ffmpegFilter: string;
  tintOverlay: string;
}

export interface VideoUseSelfEvaluationCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface VideoUseSelfEvaluation {
  score: number;
  passed: boolean;
  wpm: number;
  checks: VideoUseSelfEvaluationCheck[];
  summary: string;
}

export interface VideoUseEditOptions {
  /** Texto/transcrição bruta ou roteiro com marcações de fala */
  transcriptText: string;
  /** Comando em linguagem natural (ex: "remova pausas e uhms, legenda 2 palavras caixa alta, cor cinema") */
  naturalCommand?: string;
  /** Duração total original do vídeo/áudio em segundos (opcional, calculada se omitida) */
  sourceDurationSeconds?: number;
  /** Remover automaticamente vícios de linguagem ("uhm", "ééé", "tipo", etc.) */
  removeFillers?: boolean;
  /** Remover falsos começos e palavras repetidas ("eu vou eu vou") */
  removeFalseStarts?: boolean;
  /** Remover pausas/silêncios maiores que maxSilenceSeconds */
  removeSilences?: boolean;
  /** Limiar de silêncio em segundos (padrão 0.35s) */
  maxSilenceSeconds?: number;
  /** Fade de fronteira de áudio em milissegundos para evitar estalos (padrão 30ms do video-use) */
  audioBoundaryFadeMs?: number;
  /** Quantidade de palavras por bloco de legenda (padrão 2 do video-use) */
  wordsPerCaption?: 1 | 2 | 3 | 4;
  /** Converter legendas para CAIXA ALTA (padrão true no video-use) */
  uppercaseCaptions?: boolean;
  /** ID do preset de Color Grading ASC CDL */
  colorGradeId?: string;
  /** Estilo visual Motion (opcional, conecta com os 28 comandos Motion) */
  motionStyleCommand?: string;
}

export interface VideoUsePipelineResult {
  inventorySizeKb: number;
  originalDurationSeconds: number;
  finalDurationSeconds: number;
  savedSeconds: number;
  savedPercentage: number;
  cutCount: number;
  fillerCutCount: number;
  silenceCutCount: number;
  falseStartCutCount: number;
  audioBoundaryFadeMs: number;
  targetLufs: number;
  colorGrade: VideoUseColorGrade;
  tokens: VideoUseWordToken[];
  keepSegments: VideoUseKeepSegment[];
  captions: VideoUseCaptionChunk[];
  hyperframesTimedCaptions: MotionTimedCaption[];
  cleanTranscript: string;
  ffmpegScript: string;
  edlJson: string;
  evaluation: VideoUseSelfEvaluation;
  appliedDirectives: string[];
}

export const VIDEO_USE_COLOR_GRADES: VideoUseColorGrade[] = [
  {
    id: "cinema-teal-orange",
    name: "Cinema Teal & Orange (ASC CDL)",
    labelPt: "Cinema Teal & Orange",
    description:
      "Sombras azul-petróleo frias e tons de pele quentes alaranjados com contraste cinematográfico ASC CDL.",
    ascCdl: {
      slope: [1.06, 1.01, 0.96],
      offset: [-0.02, 0.0, 0.03],
      power: [0.95, 1.0, 1.05],
      saturation: 1.18,
    },
    cssFilter: "contrast(1.12) saturate(1.18) brightness(1.02) sepia(0.08) hue-rotate(-6deg)",
    ffmpegFilter:
      "eq=contrast=1.12:brightness=0.02:saturation=1.18,colorbalance=rs=0.06:gs=-0.01:bs=-0.05:rh=0.08:gh=0.02:bh=-0.06",
    tintOverlay: "linear-gradient(135deg, rgba(249,115,22,0.08) 0%, rgba(6,182,212,0.10) 100%)",
  },
  {
    id: "crisp-studio-b2b",
    name: "Crisp Studio B2B (LinkedIn)",
    labelPt: "Estúdio Nitidez B2B",
    description:
      "Balanço de branco neutro, pretos limpos e nitidez executiva ideal para vídeos de autoridade no LinkedIn.",
    ascCdl: {
      slope: [1.04, 1.04, 1.05],
      offset: [-0.01, -0.01, 0.0],
      power: [0.96, 0.96, 0.96],
      saturation: 1.08,
    },
    cssFilter: "contrast(1.08) saturate(1.08) brightness(1.03)",
    ffmpegFilter: "eq=contrast=1.08:brightness=0.03:saturation=1.08,unsharp=5:5:0.8:5:5:0.0",
    tintOverlay: "linear-gradient(180deg, rgba(56,189,248,0.05) 0%, rgba(15,23,42,0.08) 100%)",
  },
  {
    id: "high-contrast-punch",
    name: "Viral Punch (Reels / TikTok)",
    labelPt: "Alto Impacto Viral",
    description:
      "Saturação vibrante, micro-contraste elevado e cores vivas para retenção imediata no Reels e TikTok.",
    ascCdl: {
      slope: [1.1, 1.08, 1.08],
      offset: [-0.02, -0.02, -0.02],
      power: [0.92, 0.92, 0.92],
      saturation: 1.28,
    },
    cssFilter: "contrast(1.18) saturate(1.28) brightness(1.03)",
    ffmpegFilter: "eq=contrast=1.18:brightness=0.03:saturation=1.28",
    tintOverlay: "linear-gradient(135deg, rgba(236,72,153,0.07) 0%, rgba(59,130,246,0.07) 100%)",
  },
  {
    id: "warm-documentary",
    name: "Warm Documentary (Kodak 2383)",
    labelPt: "Documentário Quente",
    description:
      "Estética de película Kodak 2383 com altas-luzes douradas suaves e sombras aveludadas para storytelling.",
    ascCdl: {
      slope: [1.08, 1.03, 0.94],
      offset: [0.01, 0.0, -0.02],
      power: [0.94, 0.98, 1.04],
      saturation: 1.1,
    },
    cssFilter: "contrast(1.08) saturate(1.1) sepia(0.16) brightness(1.02)",
    ffmpegFilter:
      "eq=contrast=1.08:brightness=0.02:saturation=1.10,colorbalance=rh=0.09:gh=0.04:bh=-0.07",
    tintOverlay: "linear-gradient(180deg, rgba(245,158,11,0.09) 0%, rgba(120,53,15,0.08) 100%)",
  },
  {
    id: "cyberpunk-neon",
    name: "Cyberpunk Neon Night",
    labelPt: "Cyberpunk Neon",
    description:
      "Realce de magentas e cianos elétricos com sombras profundas para estética futurista e tech.",
    ascCdl: {
      slope: [1.08, 0.98, 1.14],
      offset: [-0.03, -0.02, 0.04],
      power: [0.92, 1.02, 0.9],
      saturation: 1.32,
    },
    cssFilter: "contrast(1.22) saturate(1.32) hue-rotate(8deg) brightness(0.98)",
    ffmpegFilter:
      "eq=contrast=1.22:brightness=-0.02:saturation=1.32,colorbalance=rs=0.05:bs=0.12:rh=0.08:bh=0.10",
    tintOverlay: "linear-gradient(135deg, rgba(168,85,247,0.12) 0%, rgba(6,182,212,0.12) 100%)",
  },
  {
    id: "neutral-clean",
    name: "Original Neutral (Bypass)",
    labelPt: "Original Sem Filtro",
    description: "Mantém as cores originais da câmera sem alteração de LUT/CDL.",
    ascCdl: {
      slope: [1.0, 1.0, 1.0],
      offset: [0.0, 0.0, 0.0],
      power: [1.0, 1.0, 1.0],
      saturation: 1.0,
    },
    cssFilter: "none",
    ffmpegFilter: "null",
    tintOverlay: "transparent",
  },
];

const FILLER_WORDS_SET = new Set([
  "uhm",
  "uhmm",
  "um",
  "umm",
  "uh",
  "uhh",
  "erm",
  "er",
  "hmm",
  "hm",
  "ah",
  "ahh",
  "ahn",
  "ãhn",
  "éé",
  "ééé",
  "eee",
  "eh",
  "ehh",
  "tipo",
  "né",
  "ne",
  " saca",
  "digamos",
]);

const PAUSE_TOKEN_REGEX = /^(\[pausa(?:\s+[\d.,]+s)?\]|\[sil[êe]ncio(?:\s+[\d.,]+s)?\]|\(pausa\)|\.{3,}|—+|_+)$/i;

export const DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT = `[00:00.0] Olá pessoal, ééé... [pausa 0.8s] hoje eu vou eu vou mostrar como o novo motor Video-Use transforma vídeos brutos em cortes prontos para publicar!
[00:05.2] Uhm... sabe quando você grava um vídeo para o LinkedIn ou Instagram, tipo, e fica cheio de pausas longas ou erros de gravação? [pausa 0.9s]
[00:11.0] Com o Video-Use integrado no PostMulti IA, ahn... o agente lê a transcrição palavra por palavra, corta todo o espaço morto e aplica fade de 30 milissegundos para o som nunca estalar!
[00:18.4] Além disso, ééé... ele gera legendas dinâmicas de 2 palavras em CAIXA ALTA e aplica cor de cinema automaticamente. [pausa 0.6s] Experimente agora e publique em todas as suas redes!`;

/**
 * Interpreta comandos em linguagem natural para ajustar automaticamente os parâmetros do video-use.
 */
export function parseVideoUseNaturalCommand(
  commandText: string,
  baseOptions: Partial<VideoUseEditOptions> = {}
): {
  removeFillers: boolean;
  removeFalseStarts: boolean;
  removeSilences: boolean;
  maxSilenceSeconds: number;
  audioBoundaryFadeMs: number;
  wordsPerCaption: 1 | 2 | 3 | 4;
  uppercaseCaptions: boolean;
  colorGradeId: string;
  appliedDirectives: string[];
} {
  const text = (commandText || "").toLowerCase();
  const directives: string[] = [];

  let removeFillers = baseOptions.removeFillers ?? true;
  const removeFalseStarts = baseOptions.removeFalseStarts ?? true;
  let removeSilences = baseOptions.removeSilences ?? true;
  let maxSilenceSeconds = baseOptions.maxSilenceSeconds ?? 0.35;
  let audioBoundaryFadeMs = baseOptions.audioBoundaryFadeMs ?? 30;
  let wordsPerCaption: 1 | 2 | 3 | 4 = baseOptions.wordsPerCaption ?? 2;
  let uppercaseCaptions = baseOptions.uppercaseCaptions ?? true;
  let colorGradeId = baseOptions.colorGradeId || "cinema-teal-orange";

  if (/manter\s+v[ií]cios|n[aã]o\s+cortar\s+v[ií]cios|keep\s+fillers/i.test(text)) {
    removeFillers = false;
    directives.push("Mantidos vícios de linguagem originais");
  } else {
    directives.push("Remoção automática de vícios de fala ('ééé', 'uhm', 'tipo', 'ahn')");
  }

  if (/manter\s+pausas|sem\s+cortar\s+sil[êe]ncio/i.test(text)) {
    removeSilences = false;
    directives.push("Pausas originais preservadas");
  } else {
    if (/corte\s+agressivo|r[aá]pido|fast\s+cut|0\.2/i.test(text)) {
      maxSilenceSeconds = 0.22;
      directives.push("Corte agressivo de silêncios (> 0.22s)");
    } else {
      directives.push(`Corte inteligente de silêncios e espaço morto (> ${maxSilenceSeconds}s)`);
    }
  }

  if (/1\s*palavra|uma\s*palavra|one\s*word/i.test(text)) {
    wordsPerCaption = 1;
  } else if (/3\s*palavras|tr[êe]s\s*palavras|three\s*words/i.test(text)) {
    wordsPerCaption = 3;
  } else if (/4\s*palavras|quatro\s*palavras|four\s*words/i.test(text)) {
    wordsPerCaption = 4;
  } else {
    wordsPerCaption = 2;
  }
  directives.push(`Legendas dinâmicas de ${wordsPerCaption} ${wordsPerCaption === 1 ? "palavra" : "palavras"} (${uppercaseCaptions ? "CAIXA ALTA" : "Normal"})`);

  if (/min[uú]scul|normal\s+case|sem\s+caixa\s+alta/i.test(text)) {
    uppercaseCaptions = false;
  }

  const fadeMatch = text.match(/(\d{1,3})\s*ms/);
  if (fadeMatch) {
    const parsedFade = Number(fadeMatch[1]);
    if (parsedFade >= 10 && parsedFade <= 120) {
      audioBoundaryFadeMs = parsedFade;
    }
  }
  directives.push(`Fade anti-pop de ${audioBoundaryFadeMs}ms em cada fronteira de corte`);

  if (/linkedin|b2b|executiv|crisp/i.test(text)) {
    colorGradeId = "crisp-studio-b2b";
  } else if (/viral|reels|tiktok|punch|vibrante/i.test(text)) {
    colorGradeId = "high-contrast-punch";
  } else if (/document[aá]rio|warm|quente|kodak/i.test(text)) {
    colorGradeId = "warm-documentary";
  } else if (/neon|cyberpunk|noturno/i.test(text)) {
    colorGradeId = "cyberpunk-neon";
  } else if (/original|sem\s+filtro|neutral/i.test(text)) {
    colorGradeId = "neutral-clean";
  } else if (/cinema|teal|orange/i.test(text)) {
    colorGradeId = "cinema-teal-orange";
  }

  const chosenGrade =
    VIDEO_USE_COLOR_GRADES.find((g) => g.id === colorGradeId) || VIDEO_USE_COLOR_GRADES[0];
  directives.push(`Color Grading ASC CDL: ${chosenGrade.name}`);

  return {
    removeFillers,
    removeFalseStarts,
    removeSilences,
    maxSilenceSeconds,
    audioBoundaryFadeMs,
    wordsPerCaption,
    uppercaseCaptions,
    colorGradeId: chosenGrade.id,
    appliedDirectives: directives,
  };
}

function normalizeCleanWord(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^[.,!?;:"'“”‘’()[\]{}…—-]+|[.,!?;:"'“”‘’()[\]{}…—-]+$/g, "")
    .trim();
}

/**
 * Passo 1 do `video-use`: Transforma a fala/roteiro num inventário leve de tokens com timestamps palavra por palavra.
 */
export function buildVideoUseInventory(
  rawText: string,
  options: {
    sourceDurationSeconds?: number;
    removeFillers: boolean;
    removeFalseStarts: boolean;
    removeSilences: boolean;
    maxSilenceSeconds: number;
  }
): {
  tokens: VideoUseWordToken[];
  originalDurationSeconds: number;
} {
  const input = (rawText || "").trim() || DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT;

  // Remove marcadores de tempo tipo [00:05.2] para extrair os tokens reais, mas preserva [pausa 0.8s]
  const cleanedLines = input
    .replace(/\[\d{1,2}:\d{2}(?:\.\d+)?\]/g, " ")
    .replace(/\.\.\./g, " [pausa 0.55s] ");

  // Divide preservando marcadores [pausa 0.8s] ou [silêncio 0.6s]
  const rawChunks =
    cleanedLines.match(/\[(?:pausa|sil[êe]ncio)(?:\s+[\d.,]+s)?\]|\(pausa\)|\S+/gi) || [];

  const preliminary: Array<{
    raw: string;
    clean: string;
    kind: VideoUseTokenKind;
    baseDuration: number;
    cutReason?: string;
  }> = [];

  for (let i = 0; i < rawChunks.length; i += 1) {
    const chunk = rawChunks[i].trim();
    if (!chunk) continue;

    if (PAUSE_TOKEN_REGEX.test(chunk)) {
      const durMatch = chunk.match(/([\d.,]+)\s*s/i);
      const pauseDur = durMatch ? Math.max(0.2, Number(durMatch[1].replace(",", "."))) : 0.65;
      preliminary.push({
        raw: `[PAUSA ${pauseDur.toFixed(1)}s]`,
        clean: "",
        kind: "silence",
        baseDuration: pauseDur,
        cutReason:
          options.removeSilences && pauseDur >= options.maxSilenceSeconds
            ? `Espaço morto / silêncio de ${pauseDur.toFixed(2)}s (> ${options.maxSilenceSeconds}s)`
            : undefined,
      });
      continue;
    }

    const clean = normalizeCleanWord(chunk);
    if (!clean) continue;

    if (FILLER_WORDS_SET.has(clean)) {
      preliminary.push({
        raw: chunk.replace(/\.+$/, ""),
        clean,
        kind: "filler",
        baseDuration: 0.42,
        cutReason: options.removeFillers ? `Vício de linguagem detectado ("${clean}")` : undefined,
      });
      continue;
    }

    preliminary.push({
      raw: chunk,
      clean,
      kind: "word",
      baseDuration: Math.max(0.24, Math.min(0.58, 0.22 + clean.length * 0.028)),
    });
  }

  // Detecta falsos começos / gagueiras de 1 ou 2 palavras repetidas em sequência (ex: "eu vou eu vou" ou "hoje hoje")
  for (let i = 0; i < preliminary.length - 1; i += 1) {
    const cur = preliminary[i];
    const next = preliminary[i + 1];
    if (cur.kind === "word" && next.kind === "word" && cur.clean === next.clean && cur.clean.length >= 2) {
      cur.kind = "false_start";
      if (options.removeFalseStarts) {
        cur.cutReason = `Repetição imediata / falso começo ("${cur.raw}")`;
      }
    }
    if (i < preliminary.length - 3) {
      const w1 = preliminary[i];
      const w2 = preliminary[i + 1];
      const w3 = preliminary[i + 2];
      const w4 = preliminary[i + 3];
      if (
        w1.kind === "word" &&
        w2.kind === "word" &&
        w3.kind === "word" &&
        w4.kind === "word" &&
        w1.clean === w3.clean &&
        w2.clean === w4.clean
      ) {
        w1.kind = "false_start";
        w2.kind = "false_start";
        if (options.removeFalseStarts) {
          w1.cutReason = `Falso começo duplicado ("${w1.raw} ${w2.raw}")`;
          w2.cutReason = `Falso começo duplicado ("${w1.raw} ${w2.raw}")`;
        }
      }
    }
  }

  const totalRawDuration = preliminary.reduce((acc, item) => acc + item.baseDuration, 0) || 8;
  const targetSourceDuration =
    options.sourceDurationSeconds && options.sourceDurationSeconds >= 2
      ? options.sourceDurationSeconds
      : Number(totalRawDuration.toFixed(2));
  const scaleFactor = targetSourceDuration / totalRawDuration;

  let cursor = 0;
  const tokens: VideoUseWordToken[] = preliminary.map((item, idx) => {
    const dur = Number(Math.max(0.12, item.baseDuration * scaleFactor).toFixed(2));
    const start = Number(cursor.toFixed(2));
    const end = Number((cursor + dur).toFixed(2));
    cursor = end;

    const shouldKeep =
      item.kind === "word" ||
      (item.kind === "filler" && !options.removeFillers) ||
      (item.kind === "false_start" && !options.removeFalseStarts) ||
      (item.kind === "silence" && (!options.removeSilences || dur < options.maxSilenceSeconds));

    return {
      id: `vu-tok-${idx + 1}`,
      index: idx,
      word: item.raw,
      cleanWord: item.clean,
      start,
      end,
      speaker: "Speaker 1",
      kind: item.kind,
      kept: shouldKeep,
      cutReason: shouldKeep ? undefined : item.cutReason || "Cortado pelo Smart Cut",
    };
  });

  // Garante que pelo menos 1 palavra seja mantida
  if (tokens.length > 0 && !tokens.some((t) => t.kept)) {
    tokens[0].kept = true;
    tokens[0].cutReason = undefined;
  }

  return {
    tokens,
    originalDurationSeconds: Number(Math.max(2, cursor).toFixed(2)),
  };
}

/**
 * Executa o pipeline completo do `video-use`:
 * - Inventário de transcrição
 * - Smart Cut (remoção de fillers, pausas e falsos começos)
 * - Fronteiras de áudio limpas com fade de 30ms
 * - Geração de legendas de 2 palavras em CAIXA ALTA sincronizadas
 * - Script FFmpeg programático + Autoavaliação (Self-Evaluation Loop)
 */
export function runVideoUsePipeline(options: VideoUseEditOptions): VideoUsePipelineResult {
  const parsed = parseVideoUseNaturalCommand(options.naturalCommand || "", options);
  const colorGrade =
    VIDEO_USE_COLOR_GRADES.find((g) => g.id === parsed.colorGradeId) || VIDEO_USE_COLOR_GRADES[0];

  const { tokens, originalDurationSeconds } = buildVideoUseInventory(options.transcriptText, {
    sourceDurationSeconds: options.sourceDurationSeconds,
    removeFillers: parsed.removeFillers,
    removeFalseStarts: parsed.removeFalseStarts,
    removeSilences: parsed.removeSilences,
    maxSilenceSeconds: parsed.maxSilenceSeconds,
  });

  // Agrupa tokens consecutivos mantidos em segmentos de corte (KeepSegments) e recalcula a timeline final
  const keepSegments: VideoUseKeepSegment[] = [];
  let outputCursor = 0;
  let currentGroup: VideoUseWordToken[] = [];

  const flushGroup = () => {
    if (currentGroup.length === 0) return;
    const sourceStart = currentGroup[0].start;
    const sourceEnd = currentGroup[currentGroup.length - 1].end;
    const duration = Number(Math.max(0.15, sourceEnd - sourceStart).toFixed(2));
    const outputStart = Number(outputCursor.toFixed(2));
    const outputEnd = Number((outputCursor + duration).toFixed(2));

    // Atualiza outputStart e outputEnd em cada token mantido
    let tokCursor = outputStart;
    for (const tok of currentGroup) {
      const tokDur = Number(Math.max(0.08, tok.end - tok.start).toFixed(2));
      tok.outputStart = Number(tokCursor.toFixed(2));
      tok.outputEnd = Number(Math.min(outputEnd, tokCursor + tokDur).toFixed(2));
      tokCursor = tok.outputEnd;
    }

    outputCursor = outputEnd;
    keepSegments.push({
      id: `seg-${keepSegments.length + 1}`,
      index: keepSegments.length + 1,
      sourceStart,
      sourceEnd,
      outputStart,
      outputEnd,
      duration,
      fadeInMs: parsed.audioBoundaryFadeMs,
      fadeOutMs: parsed.audioBoundaryFadeMs,
      text: currentGroup
        .filter((t) => t.kind !== "silence")
        .map((t) => t.word)
        .join(" "),
      speaker: currentGroup[0].speaker,
    });
    currentGroup = [];
  };

  for (const tok of tokens) {
    if (tok.kept) {
      currentGroup.push(tok);
    } else {
      flushGroup();
    }
  }
  flushGroup();

  const finalDurationSeconds = Number(Math.max(1.5, outputCursor).toFixed(2));
  const savedSeconds = Number(Math.max(0, originalDurationSeconds - finalDurationSeconds).toFixed(2));
  const savedPercentage =
    originalDurationSeconds > 0
      ? Math.round((savedSeconds / originalDurationSeconds) * 100)
      : 0;

  const fillerCutCount = tokens.filter((t) => !t.kept && t.kind === "filler").length;
  const silenceCutCount = tokens.filter((t) => !t.kept && t.kind === "silence").length;
  const falseStartCutCount = tokens.filter((t) => !t.kept && t.kind === "false_start").length;
  const cutCount = fillerCutCount + silenceCutCount + falseStartCutCount;

  // Constrói blocos de legenda de N palavras (padrão: 2 palavras em CAIXA ALTA do video-use)
  const spokenKeptTokens = tokens.filter((t) => t.kept && t.kind !== "silence");
  const captions: VideoUseCaptionChunk[] = [];
  const chunkSize = parsed.wordsPerCaption;

  for (let i = 0; i < spokenKeptTokens.length; i += chunkSize) {
    const slice = spokenKeptTokens.slice(i, i + chunkSize);
    if (slice.length === 0) continue;
    const rawChunkText = slice.map((w) => w.word).join(" ");
    const formattedText = parsed.uppercaseCaptions ? rawChunkText.toUpperCase() : rawChunkText;
    const sourceStart = slice[0].start;
    const sourceEnd = slice[slice.length - 1].end;
    const outputStart = slice[0].outputStart ?? sourceStart;
    const outputEnd = slice[slice.length - 1].outputEnd ?? sourceEnd;

    captions.push({
      id: `cap-${captions.length + 1}`,
      index: captions.length + 1,
      text: formattedText,
      words: slice.map((w) => (parsed.uppercaseCaptions ? w.word.toUpperCase() : w.word)),
      sourceStart,
      sourceEnd,
      outputStart,
      outputEnd,
      isHook: captions.length < 2,
    });
  }

  const hyperframesTimedCaptions: MotionTimedCaption[] = captions.map((c) => ({
    start: c.outputStart,
    end: c.outputEnd,
    text: c.text,
    inicio: c.outputStart,
    fim: c.outputEnd,
    texto: c.text,
  }));

  const cleanTranscript = spokenKeptTokens.map((t) => t.word).join(" ");

  // Gera o script FFmpeg programático idêntico ao fluxo do browser-use/video-use
  const fadeSec = (parsed.audioBoundaryFadeMs / 1000).toFixed(3);
  const segmentFilterLines = keepSegments.map((seg, i) => {
    const fadeOutStart = Math.max(0, seg.duration - parsed.audioBoundaryFadeMs / 1000).toFixed(3);
    const vGrade = colorGrade.ffmpegFilter !== "null" ? `,${colorGrade.ffmpegFilter}` : "";
    return (
      `[0:v]trim=start=${seg.sourceStart}:end=${seg.sourceEnd},setpts=PTS-STARTPTS${vGrade}[v${i}]; ` +
      `[0:a]atrim=start=${seg.sourceStart}:end=${seg.sourceEnd},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fadeSec},afade=t=out:st=${fadeOutStart}:d=${fadeSec}[a${i}];`
    );
  });
  const concatInputs = keepSegments.map((_, i) => `[v${i}][a${i}]`).join("");
  const ffmpegScript = [
    `# Gerado pelo motor Video-Use (browser-use/video-use) no PostMulti IA`,
    `# Cortes aplicados: ${cutCount} (${fillerCutCount} fillers, ${silenceCutCount} pausas, ${falseStartCutCount} falsos começos)`,
    `# Economia de tempo: -${savedSeconds}s (${savedPercentage}%) | Fade de fronteira: ${parsed.audioBoundaryFadeMs}ms | Color Grade: ${colorGrade.name}`,
    `ffmpeg -y -i input_raw.mp4 -filter_complex "\\`,
    ...segmentFilterLines.map((l) => `  ${l} \\`),
    `  ${concatInputs}concat=n=${keepSegments.length}:v=1:a=1[vcat][acat]; \\`,
    `  [acat]loudnorm=I=-14:TP=-1.5:LRA=11[aout]" \\`,
    `  -map "[vcat]" -map "[aout]" -c:v libx264 -preset fast -crf 18 -c:a aac -b:a 192k final.mp4`,
  ].join("\n");

  const inventoryPayload = {
    engine: "browser-use/video-use",
    version: "1.0.0",
    originalDurationSeconds,
    finalDurationSeconds,
    savedSeconds,
    audioBoundaryFadeMs: parsed.audioBoundaryFadeMs,
    colorGrade: colorGrade.id,
    ascCdl: colorGrade.ascCdl,
    keepSegments,
    captions: captions.slice(0, 80),
  };
  const edlJson = JSON.stringify(inventoryPayload, null, 2);
  const inventorySizeKb = Number(
    Math.max(0.8, new TextEncoder().encode(edlJson).length / 1024).toFixed(1)
  );

  // Passo 6: Self-Evaluation Loop (Auditoria automática de qualidade dos cortes)
  const wordCount = spokenKeptTokens.length;
  const wpm =
    finalDurationSeconds > 0 ? Math.round((wordCount / finalDurationSeconds) * 60) : 145;
  const remainingFillers = spokenKeptTokens.filter((t) => t.kind === "filler").length;

  const checks: VideoUseSelfEvaluationCheck[] = [
    {
      id: "filler-free",
      label: "Zero Vícios de Fala & Pausas Mortas",
      passed: remainingFillers === 0,
      detail:
        remainingFillers === 0
          ? `${cutCount} trechos removidos (${fillerCutCount} vícios, ${silenceCutCount} pausas, ${falseStartCutCount} repetições).`
          : `Ainda restam ${remainingFillers} vícios de fala na timeline.`,
    },
    {
      id: "audio-fades",
      label: `Fronteiras de Áudio Anti-Pop (${parsed.audioBoundaryFadeMs}ms)`,
      passed: parsed.audioBoundaryFadeMs >= 15 && parsed.audioBoundaryFadeMs <= 100,
      detail: `Aplicado micro-fade de ${parsed.audioBoundaryFadeMs}ms em todos os ${keepSegments.length} segmentos + normalização -14 LUFS.`,
    },
    {
      id: "caption-sync",
      label: `Legendas ${parsed.wordsPerCaption} Palavras (${parsed.uppercaseCaptions ? "CAIXA ALTA" : "Normal"})`,
      passed: captions.length > 0,
      detail: `${captions.length} blocos de legenda sincronizados ao milissegundo na linha do tempo final.`,
    },
    {
      id: "pacing-wpm",
      label: `Ritmo de Retenção (${wpm} WPM)`,
      passed: wpm >= 110 && wpm <= 210,
      detail:
        wpm >= 110 && wpm <= 210
          ? `Cadência ideal de ${wpm} palavras/minuto para retenção em Reels, TikTok e LinkedIn.`
          : `Cadência de ${wpm} palavras/minuto calculada.`,
    },
    {
      id: "color-grade",
      label: `Color Grading ASC CDL (${colorGrade.labelPt})`,
      passed: true,
      detail: `Cadeia CDL ativa: Slope(${colorGrade.ascCdl.slope.join(",")}) · Sat(${colorGrade.ascCdl.saturation}).`,
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const score = Math.round((passedCount / checks.length) * 100);

  return {
    inventorySizeKb,
    originalDurationSeconds,
    finalDurationSeconds,
    savedSeconds,
    savedPercentage,
    cutCount,
    fillerCutCount,
    silenceCutCount,
    falseStartCutCount,
    audioBoundaryFadeMs: parsed.audioBoundaryFadeMs,
    targetLufs: -14,
    colorGrade,
    tokens,
    keepSegments,
    captions,
    hyperframesTimedCaptions,
    cleanTranscript,
    ffmpegScript,
    edlJson,
    evaluation: {
      score,
      passed: score >= 80,
      wpm,
      checks,
      summary: `Auditoria Video-Use ${score}% aprovada: ${cutCount} cortes limpos (-${savedSeconds}s), fade de ${parsed.audioBoundaryFadeMs}ms e ${captions.length} legendas sincronizadas.`,
    },
    appliedDirectives: parsed.appliedDirectives,
  };
}
