// A clip in the "join multiple videos/images" pool that sits above the
// Timeline. clips[0] is always the source video driving trim/scrubber/
// thumbnails (unchanged from before this feature existed); clips[1..] get
// chained onto it as concat_transition operations — see
// buildClipJoinOperations below.

export type ClipTransition = "cut" | "fade" | "wipeleft" | "wiperight";

export interface ClipItem {
  id: string;
  url: string;
  type: "video" | "image";
  name: string;
  /** Real duration (seconds) for a video clip, read from its own <video> metadata; for an image, a user-editable stand-in duration (default 3s) since a still photo has no inherent length. */
  durationSec?: number;
  /** Transition used to join the NEXT clip onto this one — meaningless on the last clip. */
  transitionToNext?: ClipTransition;
  /** Only relevant when transitionToNext isn't "cut". */
  transitionDurationSec?: number;
}

export const DEFAULT_IMAGE_DURATION_SEC = 3;
export const DEFAULT_TRANSITION_DURATION_SEC = 1;

/**
 * Turns clips[1..] into the single concat_clips operation that joins them
 * onto clips[0]'s (already trimmed) output — the "juntar vários vídeos"
 * feature is entirely this.
 *
 * ONE operation, not one per clip: the pipeline is sequential, so a chain of
 * N-1 joins re-encoded everything already joined at every step. Measured on 7
 * clips of 10s: 76s chained versus 18s in a single pass, and the cost grew
 * with the SQUARE of the clip count. Each clip's transition (the one linking
 * it to the clip before it) rides along on its own entry, so mixing "fade"
 * with "cut" stays in the same single pass instead of falling off that cliff.
 *
 * Clip durations aren't sent for timing — the Container probes the real files
 * — they only go along so the server can report a mismatch; the crossfade
 * offsets are computed there from what the files actually contain.
 */
export function buildClipJoinOperations(clips: ClipItem[]): Record<string, unknown>[] {
  if (clips.length < 2) return [];

  const transicoes = clips.slice(0, -1).map((c) => c.transitionToNext ?? "cut");

  const op: Record<string, unknown> = {
    type: "concat_clips",
    // A do topo é só o padrão de quem não declarar a sua; cada entrada carrega
    // a transição que a liga ao clipe anterior.
    transition: transicoes[0],
    clips: clips.slice(1).map((c, i) => ({
      url: c.url,
      transition: transicoes[i],
      ...(c.type === "image"
        ? { isImage: true, imageDurationSec: c.durationSec ?? DEFAULT_IMAGE_DURATION_SEC }
        : { durationSec: c.durationSec ?? 0 }),
    })),
  };

  if (transicoes.some((t) => t !== "cut")) {
    // A duração da transição é uma só para a operação inteira: quem define é o
    // primeiro par que realmente tem transição — o valor do par que está com
    // "cut" não significa nada.
    const comTransicao = clips.slice(0, -1).find((c) => (c.transitionToNext ?? "cut") !== "cut");
    op.transitionDurationSec = comTransicao?.transitionDurationSec ?? DEFAULT_TRANSITION_DURATION_SEC;
  }

  return [op];
}
