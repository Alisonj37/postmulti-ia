/** Contract shared by the TTS route, browser and saved Studio projects. */
export interface NarrationCaption { texto: string; inicio: number; fim: number }
export interface NarrationIdentity { text: string; voice: string; duration: number }

export const narrationText = (text: string) => text.replace(/\s+/g, " ").trim();
export function narrationIdentity(text: string, voice: string, duration: number): NarrationIdentity {
  return { text: narrationText(text), voice, duration };
}
export function sameNarration(a: NarrationIdentity | null, b: NarrationIdentity): boolean {
  return !!a && a.text === b.text && a.voice === b.voice && a.duration === b.duration;
}

export function validNarrationCaptions(value: unknown, seconds: number): value is NarrationCaption[] {
  if (!Array.isArray(value) || value.length === 0) return false;
  let previousEnd = 0;
  return value.every((cue) => {
    if (!cue || typeof cue.texto !== "string" || !cue.texto.trim() ||
        !Number.isFinite(cue.inicio) || !Number.isFinite(cue.fim) ||
        cue.inicio < previousEnd - 0.02 || cue.fim <= cue.inicio || cue.fim > seconds + 0.1) return false;
    previousEnd = cue.fim;
    return true;
  });
}

export function narrationResultError(value: unknown, targetSeconds?: number): string | null {
  if (!value || typeof value !== "object") return "O serviço de voz devolveu uma resposta inválida.";
  const data = value as { seconds?: unknown; captions?: unknown };
  const seconds = data.seconds;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
    return "A narração não tem duração válida. Gere a voz novamente.";
  }
  if (!validNarrationCaptions(data.captions, seconds)) {
    return "A voz não trouxe marcações válidas para as legendas. Gere a narração novamente.";
  }
  if (targetSeconds && seconds > targetSeconds + 0.05) {
    return "A narração ultrapassa a duração do vídeo. Encurte o texto ou aumente a duração e gere novamente.";
  }
  return null;
}
