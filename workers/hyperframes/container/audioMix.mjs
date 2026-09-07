/**
 * Monta os argumentos de entrada do FFmpeg para uma faixa de áudio.
 *
 * O limite de duração fica na ENTRADA, e não só no filtro de saída. Isso é
 * essencial para faixas em loop: sem -t, o demuxer continua infinito mesmo
 * depois de atrim e o processo pode nunca chegar ao fim.
 */
export function finiteAudioInputArgs(track, file) {
  const duration = Number(track?.duration);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("A faixa de áudio precisa ter duração finita e positiva.");
  }

  const args = [];
  if (track?.loop) args.push("-stream_loop", "-1");
  args.push("-t", duration.toFixed(3), "-i", file);
  return args;
}

/** Texto preciso para o usuário saber qual combinação está sendo processada. */
export function audioMixStage(tracks) {
  const kinds = new Set((tracks || []).map((track) => track?.kind));
  if (kinds.has("narration") && kinds.has("music")) return "mixando narração e música";
  if (kinds.has("narration")) return "adicionando narração";
  if (kinds.has("music")) return "adicionando música";
  return "mixando áudio";
}
