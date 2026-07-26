// Free image generation through the Cloudflare Workers AI binding.
//
// Why this exists: the app already runs on Cloudflare Pages, and Workers AI
// ships a free daily allocation (10k Neurons/day, roughly 20-50 images) shared
// across every model. That makes it the only genuinely free image engine here
// that needs no extra account, no API key and no new dependency — it's a
// runtime binding, not an HTTP call, so there is nothing to authenticate.
//
// What it deliberately does NOT replace:
//   - Kie.ai, which stays the paid/high-quality path (GPT Image 2 and friends);
//   - video, which is orders of magnitude heavier than the free Neuron budget.
//
// Workers AI hands back raw image bytes, but the social platforms need a
// public URL — a data: URI is not fetchable by Instagram or LinkedIn. So the
// result is pushed to the same Cloudinary account the subtitle pipeline
// already uses, and the caller gets a normal https URL back.

const CLOUDINARY_API = "https://api.cloudinary.com/v1_1";

/** The subset of the Workers AI binding this module uses. */
export interface WorkersAiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

/**
 * FLUX.1 [schnell] stays the default because it is the one verified working
 * in production. The two Leonardo models are the quality options: they are
 * slower and cost more of the daily allocation, which is the trade the user
 * makes when picking them.
 */
export const WORKERS_AI_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

export interface WorkersAiModel {
  id: string;
  label: string;
  desc: string;
}

export const WORKERS_AI_IMAGE_MODELS: WorkersAiModel[] = [
  { id: WORKERS_AI_IMAGE_MODEL, label: "FLUX.1 schnell", desc: "Rápido — gasta menos da cota diária" },
  { id: "@cf/leonardo/lucid-origin", label: "Lucid Origin", desc: "Melhor qualidade — design gráfico nítido, full-HD" },
  { id: "@cf/leonardo/phoenix-1.0", label: "Phoenix 1.0", desc: "Segue o prompt à risca e escreve texto legível" },
];

/** Marker the app and the MCP use to pick this engine over Kie.ai. */
export const FREE_ENGINE = "workers-ai";

/**
 * Pixel sizes per aspect ratio. Kept to multiples of 64 because diffusion
 * models are trained on that grid and reject or distort odd dimensions.
 */
const ASPECT_TO_SIZE: Record<string, { width: number; height: number }> = {
  "1:1": { width: 1024, height: 1024 },
  "16:9": { width: 1344, height: 768 },
  "9:16": { width: 768, height: 1344 },
  "1.91:1": { width: 1344, height: 704 },
  "4:3": { width: 1152, height: 896 },
  "3:4": { width: 896, height: 1152 },
  "3:2": { width: 1216, height: 832 },
  "2:3": { width: 832, height: 1216 },
  "4:5": { width: 896, height: 1152 },
  "5:4": { width: 1152, height: 896 },
};

export function sizeForAspect(aspectRatio?: string): { width: number; height: number } {
  return ASPECT_TO_SIZE[aspectRatio || "1:1"] || ASPECT_TO_SIZE["1:1"];
}

/** btoa() on a whole image would blow the argument limit — walk it in chunks. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function toBase64(result: unknown): Promise<string> {
  // flux-1-schnell answers with JSON carrying an already-base64 image.
  if (result && typeof result === "object" && "image" in result) {
    const image = (result as { image?: unknown }).image;
    if (typeof image === "string" && image) return image;
  }
  // Other image models stream raw bytes instead.
  if (result instanceof ReadableStream) {
    return bytesToBase64(new Uint8Array(await new Response(result).arrayBuffer()));
  }
  if (result instanceof ArrayBuffer) return bytesToBase64(new Uint8Array(result));
  if (result instanceof Uint8Array) return bytesToBase64(result);
  throw new Error("O Workers AI devolveu um formato de imagem inesperado.");
}

export interface FreeImageOptions {
  prompt: string;
  aspectRatio?: string;
  /** Denoising steps. flux-1-schnell is distilled for very few — 4 is its sweet spot. */
  steps?: number;
  model?: string;
}

/** Generates an image and returns it as a `data:image/jpeg;base64,...` URI. */
export async function generateWorkersAiImage(ai: WorkersAiBinding, opts: FreeImageOptions): Promise<string> {
  const prompt = opts.prompt.trim();
  if (!prompt) throw new Error("O prompt é obrigatório.");

  const model = opts.model || WORKERS_AI_IMAGE_MODEL;
  const { width, height } = sizeForAspect(opts.aspectRatio);
  const steps = Math.min(Math.max(opts.steps ?? 4, 1), 8);

  let result: unknown;
  try {
    result = await ai.run(model, { prompt, steps, width, height });
  } catch (err) {
    // Workers AI validates inputs against each model's schema and throws on
    // fields the model doesn't declare, and the catalogue is not uniform —
    // steps and the size fields are not accepted everywhere. The retry drops
    // everything optional rather than guessing which field offended: a
    // default-sized image beats no image at all.
    try {
      result = await ai.run(model, { prompt });
    } catch {
      throw new Error(
        `Workers AI falhou ao gerar a imagem com ${model}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return `data:image/jpeg;base64,${await toBase64(result)}`;
}

/**
 * Uploads a data: URI (or any URL Cloudinary can fetch) and returns the hosted
 * https URL. Unsigned preset — the same one the subtitle pipeline uses.
 */
export async function uploadImageToCloudinary(cloud: string, preset: string, file: string): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  form.append("upload_preset", preset);
  const res = await fetch(`${CLOUDINARY_API}/${cloud}/image/upload`, { method: "POST", body: form });
  const data = (await res.json()) as { secure_url?: string; url?: string; error?: { message?: string } };
  const url = data.secure_url || data.url;
  if (!res.ok || !url) {
    throw new Error(`Cloudinary não conseguiu hospedar a imagem: ${data.error?.message || res.status}`);
  }
  return url;
}

export interface CloudinaryConfig {
  cloud: string | null;
  preset: string | null;
}

/**
 * The whole free path: generate on Workers AI, host on Cloudinary, return a
 * public URL ready for create_post / media_urls.
 */
export async function generateFreeImage(
  ai: WorkersAiBinding | undefined,
  cloudinary: CloudinaryConfig,
  opts: FreeImageOptions
): Promise<string> {
  if (!ai) {
    // Two distinct causes produce an undefined binding, and the second one
    // catches people out: a Pages binding only reaches deployments created
    // AFTER it was added, so adding it without redeploying changes nothing.
    throw new Error(
      "Workers AI não está ativo nesta implantação. 1) No painel da Cloudflare: Pages → o projeto → Configurações (Settings) → Associações (Bindings) → adicione um do tipo Workers AI com o nome AI. 2) Se você já fez isso, refaça o deploy: uma associação só vale para implantações criadas DEPOIS dela — vá em Implantações e use 'Repetir implantação' na mais recente."
    );
  }
  if (!cloudinary.cloud || !cloudinary.preset) {
    throw new Error(
      "Cloudinary não configurado. A geração grátis precisa dele para hospedar a imagem — preencha Cloudinary Cloud e Preset em Configurações."
    );
  }
  const dataUri = await generateWorkersAiImage(ai, opts);
  return uploadImageToCloudinary(cloudinary.cloud, cloudinary.preset, dataUri);
}
