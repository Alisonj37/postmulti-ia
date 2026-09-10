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

/** Impede que URLs de mídia transformem o Container num proxy para a rede interna. */
export function publicAudioUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("A URL de áudio é inválida."); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error("A URL de áudio precisa usar HTTP ou HTTPS.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const blocked = host === 'localhost' || host === '0.0.0.0' || host === '::' || host === '::1' ||
    host.endsWith('.local') || host.endsWith('.internal') || /^127\./.test(host) || /^10\./.test(host) ||
    /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^f[cd][0-9a-f]{2}:/i.test(host) || /^fe[89ab][0-9a-f]:/i.test(host);
  if (blocked) throw new Error("A URL de áudio aponta para uma rede privada e foi bloqueada.");
  return url;
}

/** Segue poucos redirects e valida cada destino antes de fazer a requisição. */
export async function fetchPublicAudio(source, init = {}, maxRedirects = 4) {
  let current = publicAudioUrl(source);
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const response = await fetch(current.toString(), { ...init, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    if (hop === maxRedirects) throw new Error("A origem do áudio redirecionou vezes demais.");
    const location = response.headers.get('location');
    if (!location) throw new Error("A origem do áudio redirecionou sem informar o destino.");
    current = publicAudioUrl(new URL(location, current).toString());
  }
  throw new Error("Não foi possível resolver a URL de áudio.");
}
