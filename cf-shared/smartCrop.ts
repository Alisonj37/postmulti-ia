// Reformats an existing image to a different platform aspect ratio using
// Cloudinary's g_auto (content-aware gravity) — a standard transformation
// parameter, not a paid add-on, so this works on any Cloudinary plan.
//
// Uses the "fetch" delivery type instead of uploading the source image
// first: Cloudinary downloads the remote URL on demand, applies the
// transformation, and caches the result — one request, no upload step, no
// Cloudinary storage used for the original.

export interface SmartCropFormat {
  width: number;
  height: number;
  label: string;
}

export const SMART_CROP_FORMATS: Record<string, SmartCropFormat> = {
  feed: { width: 1080, height: 1080, label: "Feed (1:1)" },
  portrait: { width: 1080, height: 1350, label: "Retrato (4:5)" },
  story: { width: 1080, height: 1920, label: "Story/Reels (9:16)" },
  landscape: { width: 1200, height: 630, label: "Paisagem (16:9)" },
  pinterest: { width: 1000, height: 1500, label: "Pinterest (2:3)" },
};

/**
 * Builds a Cloudinary "fetch" URL that crops the source image to the given
 * format, letting Cloudinary's AI gravity detection (g_auto) pick what stays
 * in frame instead of always cutting from the center.
 */
export function buildSmartCropUrl(cloud: string, sourceUrl: string, format: string): string {
  const spec = SMART_CROP_FORMATS[format];
  if (!spec) {
    throw new Error(`Formato desconhecido: '${format}'. Use um de: ${Object.keys(SMART_CROP_FORMATS).join(", ")}.`);
  }
  const transform = `c_fill,g_auto,w_${spec.width},h_${spec.height},q_auto,f_auto`;
  return `https://res.cloudinary.com/${cloud}/image/fetch/${transform}/${encodeURIComponent(sourceUrl)}`;
}
