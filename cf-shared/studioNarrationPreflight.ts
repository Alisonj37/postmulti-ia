import { narrationIdentity, narrationResultError, sameNarration, type NarrationIdentity } from "./narration";
import { mediaSegura } from "./hyperframesTemplates";

/** Validate the saved snapshot, not just browser flags, before enqueueing paid work. */
export function studioNarrationPreflight(files: Record<string, string> | undefined, html: string): string | null {
  if (!files?.["studio-state.json"]) return null; // API/MCP authored HTML keeps its own contract.
  let state: Record<string, unknown>;
  try { state = JSON.parse(files["studio-state.json"]); }
  catch { return "O estado do Studio está inválido. Abra e salve o projeto novamente."; }
  if (!state || typeof state !== "object") return "O estado do Studio está inválido.";
  if (state.sourceEditing && !files["motion-composition.json"]) return null;
  const audio = state.narrationState as {
    enabled?: boolean; source?: string; identity?: NarrationIdentity;
    result?: { url?: string; seconds?: number; captions?: unknown };
  } | undefined;
  // Legacy projects predate explicit voice intent. They are regenerated when opened in Studio.
  if (!audio || audio.enabled === false) return null;
  if (!audio.result?.url || !mediaSegura(audio.result.url)) return "Gere a narração antes de exportar ou escolha um vídeo sem narração.";
  if (audio.source !== "external") {
    const text = String(state.script || "").trim() || [state.title, state.subtitle].filter(Boolean).join(". ");
    if (!sameNarration(audio.identity || null, narrationIdentity(text, String(state.voz || "francisca"), Number(state.duracao)))) {
      return "O texto, a voz ou a duração mudou. Gere a narração novamente antes de exportar.";
    }
    const problem = narrationResultError(audio.result, Number(state.duracao));
    if (problem) return problem;
    const captionId = state.sourceEditing ? 'id="hf-captions-layer"' : 'id="hf-legenda-';
    if ((!state.sourceEditing || state.motionCaptionStyle !== "none") && !html.includes(captionId)) {
      return "As legendas da narração não foram incorporadas à composição. Gere e salve novamente.";
    }
  }
  try {
    const raw = html.match(/<script id="hf-audio-tracks" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
    const tracks = JSON.parse(raw || "[]");
    if (!Array.isArray(tracks) || !tracks.some((track) => track.kind === "narration" &&
      track.src === mediaSegura(audio.result?.url) && track.volume > 0 && track.duration > 0)) {
      return "A faixa de narração não foi incorporada ao vídeo. Gere e salve novamente.";
    }
  } catch { return "O manifesto de áudio está inválido. Salve a composição novamente."; }
  return null;
}
