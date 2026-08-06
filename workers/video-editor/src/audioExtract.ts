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

/** Mensagem única para o caso de o vídeo simplesmente não ter fala/áudio. */
export const NO_AUDIO_MESSAGE =
  "O vídeo não tem faixa de áudio — não há fala para transcrever. Remova a operação de legenda automática ou use um vídeo com áudio.";
