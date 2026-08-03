// Reformats an existing image to a different platform aspect ratio using
// Cloudinary's g_auto (content-aware gravity) — a standard transformation
// parameter, not a paid add-on, so this works on any Cloudinary plan.
//
// Uploads the source image once via the same unsigned-upload endpoint the
// video pipeline already uses (cf-shared/subtitles.ts's
// uploadVideoToCloudinary), then builds one image/upload transformation URL
// per format from that single public_id. An earlier version used
// Cloudinary's "fetch" delivery type (transform a remote URL on demand, no
// upload) instead — simpler, but Cloudinary's fetch delivery is gated by a
// "Allowed fetch domains" security setting that's off by default on many
// accounts, and a live test showed exactly that: every reformatted image
// came back "unavailable at the source". Uploading first sidesteps that
// gate entirely, using a path already proven to work in this codebase.

const CLOUDINARY_API = "https://api.cloudinary.com/v1_1";
const CLOUDINARY_CDN = "https://res.cloudinary.com";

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

export async function uploadImageToCloudinary(cloud: string, preset: string, imageUrl: string): Promise<string> {
  const form = new FormData();
  form.append("file", imageUrl);
  form.append("upload_preset", preset);
  const res = await fetch(`${CLOUDINARY_API}/${cloud}/image/upload`, { method: "POST", body: form });
  const data = (await res.json()) as { public_id?: string; error?: { message?: string } };
  if (!res.ok || !data.public_id) {
    throw new Error(`Cloudinary não conseguiu carregar a imagem: ${data.error?.message || res.status}`);
  }
  return data.public_id;
}

/** Builds the delivery URL that crops an ALREADY-UPLOADED image to the given format via g_auto. */
export function buildSmartCropUrl(cloud: string, publicId: string, format: string): string {
  const spec = SMART_CROP_FORMATS[format];
  if (!spec) {
    throw new Error(`Formato desconhecido: '${format}'. Use um de: ${Object.keys(SMART_CROP_FORMATS).join(", ")}.`);
  }
  const transform = `c_fill,g_auto,w_${spec.width},h_${spec.height},q_auto,f_auto`;
  return `${CLOUDINARY_CDN}/${cloud}/image/upload/${transform}/${publicId}`;
}

export interface ReformattedImage {
  format: string;
  label: string;
  width: number;
  height: number;
  url: string;
}

/** Uploads the source image once, then builds one smart-cropped URL per requested format. */
export async function reformatImage(cloud: string, preset: string, imageUrl: string, formats: string[]): Promise<ReformattedImage[]> {
  const badFormat = formats.filter((id) => !SMART_CROP_FORMATS[id]);
  if (badFormat.length > 0) {
    throw new Error(`Formato desconhecido: ${badFormat.join(", ")}. Opções: ${Object.keys(SMART_CROP_FORMATS).join(", ")}.`);
  }
  const publicId = await uploadImageToCloudinary(cloud, preset, imageUrl);
  return formats.map((id) => {
    const spec = SMART_CROP_FORMATS[id];
    return { format: id, label: spec.label, width: spec.width, height: spec.height, url: buildSmartCropUrl(cloud, publicId, id) };
  });
}
