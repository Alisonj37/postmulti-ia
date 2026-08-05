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
 * Turns clips[1..] into the chain of concat_transition operations that
 * joins them onto clips[0]'s (already trimmed) output — the "juntar vários
 * vídeos" feature is entirely this: N-1 operations, one per additional clip.
 *
 * currentDurationSec (required by ffmpegOps.ts's concat_transition case for
 * any transition other than "cut", to time the crossfade offset) is
 * computed here from known clip durations rather than probed server-side:
 * starts at `firstClipTrimmedDurationSec` and, for each joined clip, adds
 * its own duration and subtracts the previous transition's duration when
 * it's a crossfade (a crossfade shortens the combined output; a cut does not).
 */
export function buildClipJoinOperations(clips: ClipItem[], firstClipTrimmedDurationSec: number): Record<string, unknown>[] {
  const ops: Record<string, unknown>[] = [];
  let running = firstClipTrimmedDurationSec;

  for (let i = 1; i < clips.length; i++) {
    const clip = clips[i];
    const prev = clips[i - 1];
    const transition = prev.transitionToNext ?? "cut";
    const transitionDuration = prev.transitionDurationSec ?? DEFAULT_TRANSITION_DURATION_SEC;
    const clipDuration = clip.type === "image" ? clip.durationSec ?? DEFAULT_IMAGE_DURATION_SEC : clip.durationSec ?? 0;

    const op: Record<string, unknown> = {
      type: "concat_transition",
      nextClipUrl: clip.url,
      transition,
    };
    if (transition !== "cut") {
      op.durationSec = transitionDuration;
      op.currentDurationSec = running;
    }
    if (clip.type === "image") {
      op.nextClipIsImage = true;
      op.nextClipImageDurationSec = clipDuration;
    }
    ops.push(op);

    running = transition === "cut" ? running + clipDuration : running + clipDuration - transitionDuration;
  }

  return ops;
}
