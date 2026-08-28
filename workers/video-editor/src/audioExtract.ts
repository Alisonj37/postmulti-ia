// Extração de áudio para transcrição, feita DENTRO do job assíncrono.
//
// Antes, a legenda automática transcrevia dentro da Pages Function que só
// deveria CRIAR o job: subia o vídeo inteiro pro Cloudinary e chamava o
// Whisper ali mesmo, de forma síncrona, antes de devolver o jobId. Em vídeo
// grande isso estoura o limite da Cloudflare, o request morre, o navegador
// nunca recebe o jobId — e a tela fica "carregando" para sempre, que é
// exatamente o travamento relatado.
//
// Como o Container já tem ffmpeg, ele extrai o áudio localmente: sai o
// round-trip pelo Cloudinary inteiro e o trabalho pesado passa a acontecer
// onde há tempo para ele.

/** Limite do Whisper (25 MB). 16kHz mono mp3 dá ~1h de áudio bem abaixo disso. */
export const WHISPER_MAX_BYTES = 25 * 1024 * 1024;

/**
 * Args do ffmpeg para extrair só o áudio, já no formato que o Whisper
 * prefere: mono, 16 kHz — é o que a transcrição usa internamente, e
 * mantém o arquivo pequeno o bastante para o limite de 25 MB.
 */
export function audioExtractArgs(inputPath: string, outputPath: string): string[] {
  return [
    "-y",
    "-i", inputPath,
    "-vn",
    "-acodec", "libmp3lame",
    "-ar", "16000",
    "-ac", "1",
    "-b:a", "64k",
    outputPath,
  ];
}

export interface TranscribedWord {
  word: string;
  start: number;
  end: number;
}

/**
 * Converte a resposta verbose_json do Whisper na lista de palavras que o
 * gerador de .ass espera. Fica separado da chamada HTTP porque este era o
 * único trecho do caminho de legenda automática que não dava para exercitar
 * sem uma chave real da OpenAI — como função pura, passa a ter teste.
 *
 * Descarta entradas sem tempo válido: o Whisper ocasionalmente devolve
 * palavras sem start/end, e um NaN aqui vira um timestamp inválido no .ass,
 * que o libass ignora silenciosamente (legenda "some" sem erro nenhum).
 */
export function parseWhisperWords(data: unknown): TranscribedWord[] {
  const raw = (data as { words?: unknown })?.words;
  if (!Array.isArray(raw)) return [];
  // `Number(null)` é 0 — finito — então null/undefined precisam ser barrados
  // ANTES da conversão, senão uma palavra sem tempo vira uma legenda em 0s.
  const toTime = (v: unknown): number => (typeof v === "number" ? v : NaN);
  return raw
    .map((w) => {
      const item = w as { word?: unknown; start?: unknown; end?: unknown };
      return { word: String(item.word ?? ""), start: toTime(item.start), end: toTime(item.end) };
    })
    .filter((w) => w.word !== "" && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start);
}

/** Mensagem única para o caso de o vídeo simplesmente não ter fala/áudio. */
export const NO_AUDIO_MESSAGE =
  "O vídeo não tem faixa de áudio — não há fala para transcrever. Remova a operação de legenda automática ou use um vídeo com áudio.";

export interface TranscriptionInfo {
  language: string;
  transcript: string;
  segmentCount: number;
}

/**
 * Lê o texto completo, idioma e nº de trechos da mesma resposta verbose_json
 * que parseWhisperWords já usa para as palavras — antes esses campos eram
 * descartados: o Container só guardava `words` para queimar a legenda, e
 * quem chamava add_subtitles_to_video (o app, ou a rotina de publicação
 * autônoma) nunca recebia o texto de volta para escrever título/descrição
 * de verdade a partir do que foi dito no vídeo.
 */
export function parseWhisperTranscription(data: unknown): TranscriptionInfo {
  const d = data as { text?: unknown; language?: unknown; segments?: unknown };
  return {
    language: typeof d?.language === "string" ? d.language : "",
    transcript: typeof d?.text === "string" ? d.text.trim() : "",
    segmentCount: Array.isArray(d?.segments) ? d.segments.length : 0,
  };
}
