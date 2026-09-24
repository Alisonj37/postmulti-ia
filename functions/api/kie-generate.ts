// Server-side entry point for every Kie.ai generation started from the app's
// own pages (Criar Post, Vídeo com IA, Talking Objects).
//
// Previously the browser called api.kie.ai directly with the key pulled from
// localStorage. That had three problems at once: it shipped the API key to
// the browser, it depended on api.kie.ai sending permissive CORS headers, and
// it used endpoints that don't exist in Kie.ai's current API. Routing through
// this function fixes all three — the key stays server-side (read from the
// same Cloudflare KV blob as the other integrations) and the request shape
// lives in one audited place (cf-shared/kieai.ts).
//
// Route: /api/kie-generate   POST { kind: "image" | "video" | "talking", ... }

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { type KVNamespace } from "../../cf-shared/kvStore";
import { readList, writeList } from "../../cf-shared/kvStore";
import {
  createKieImageTask,
  createKieVideoTask,
  createKieTalkingVideoTask,
  getKieTaskStatus,
  type KieFamily,
  type KieAspectRatio,
  type KieVideoAspectRatio,
} from "../../cf-shared/kieai";
import { generateFreeImage, FREE_ENGINE, type WorkersAiBinding } from "../../cf-shared/workersAi";
import { copyToBucket, putBase64ToBucket, type R2Bucket } from "../../cf-shared/mediaStore";
import { mediaSegura } from "../../cf-shared/hyperframesTemplates";
import { MEDIA_JOURNAL_PREFIX } from "../../cf-shared/mediaLibrary";
import { withTimeout } from "../../cf-shared/timeout";

/** O KV já no escopo da conta — é o que estas funções auxiliares recebem. */
type KVDoPedido =
  | {
      get(key: string): Promise<string | null>;
      put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
    }
  | undefined;

interface Env extends AcessoEnv {
  /** Workers AI binding — free image engine. Absent until it's added in the Pages dashboard. */
  AI?: WorkersAiBinding;
  PMIA_MEDIA?: R2Bucket;
}

type KieKind = "image" | "video" | "talking";
type KieJob = {
  id: string;
  kind: KieKind;
  prompt: string;
  providerTaskId?: string;
  family?: KieFamily;
  status: "queued" | "processing" | "completed" | "failed" | "cancelled";
  url?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
};

const JOB_TTL = 60 * 60 * 24 * 7;
const JOB_INDEX = "kie_jobs";
const jobKey = (id: string) => `kie_job:${id}`;

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

/** The app stores every provider key in one KV blob under "api_keys". */
async function getStoredKey(kv: KVDoPedido, name: string): Promise<string | null> {
  if (!kv) return null;
  try {
    const blob = await kv.get("api_keys");
    if (!blob) return null;
    return (JSON.parse(blob) as Record<string, string>)[name] || null;
  } catch {
    return null;
  }
}

async function getKieKey(kv: KVDoPedido): Promise<string | null> {
  return getStoredKey(kv, "kieai");
}

async function saveJob(kv: KVDoPedido, job: KieJob): Promise<void> {
  if (!kv) throw new Error("Armazenamento KV não configurado.");
  await kv.put(jobKey(job.id), JSON.stringify(job), { expirationTtl: JOB_TTL });
}

async function addJobToIndex(kv: KVDoPedido, id: string): Promise<void> {
  if (!kv) return;
  const ids = await readList<string>(kv as KVNamespace, JOB_INDEX);
  await writeList(kv as KVNamespace, JOB_INDEX, [id, ...ids.filter((item) => item !== id)].slice(0, 100));
}

async function persistResult(env: Env, kv: KVDoPedido, job: KieJob, source: string, origin: string): Promise<KieJob> {
  const isDataUrl = source.startsWith("data:");
  const safe = isDataUrl ? "" : mediaSegura(source);
  if (!isDataUrl && !safe) throw new Error("Kie.ai devolveu uma URL de resultado inválida.");
  if (isDataUrl && !env.PMIA_MEDIA) {
    throw new Error("A imagem gratuita precisa do bucket PMIA_MEDIA para ser conservada.");
  }
  let url = safe || source;
  let storedKey: string | undefined;
  if (env.PMIA_MEDIA) {
    const copied = isDataUrl
      ? await withTimeout(
          putBase64ToBucket(
            env.PMIA_MEDIA,
            source,
            /^data:([^;,]+)/.exec(source)?.[1] || "image/png",
            origin,
          ),
          90_000,
          "Cópia da imagem gratuita",
        )
      : await withTimeout(copyToBucket(env.PMIA_MEDIA, safe, origin), 90_000, "Cópia do resultado Kie.ai");
    url = copied.url;
    storedKey = copied.key;
  }
  job.url = url;
  job.status = "completed";
  job.error = undefined;
  job.updatedAt = Date.now();
  await saveJob(kv, job);
  if (kv) {
    await kv.put(`${MEDIA_JOURNAL_PREFIX}${job.id}`, JSON.stringify({
      id: job.id,
      url,
      kind: job.kind === "image" ? "image" : "video",
      title: job.prompt.slice(0, 120) || (job.kind === "talking" ? "Talking Objects" : "Geração Kie.ai"),
      source: "kieai",
      folder: job.kind === "talking" ? "Talking Objects" : "Estúdio de Vídeo",
      createdAt: new Date(job.createdAt).toISOString(),
      storedKey,
      storedUrl: storedKey ? url : undefined,
    }), { expirationTtl: JOB_TTL });
  }
  return job;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // A geração usa a chave da Kie.ai do cliente.
  const kv = kvDoPedido(env, identidade);

  try {
    const b = (await request.json()) as Record<string, unknown>;
    const kind = String(b.kind ?? "");
    const action = String(b.action || "create");

    if (action === "list") {
      const ids = kv ? await readList<string>(kv as KVNamespace, JOB_INDEX) : [];
      const jobs = (await Promise.all(ids.map(async (id) => {
        const raw = await kv?.get(jobKey(id));
        return raw ? JSON.parse(raw) as KieJob : null;
      }))).filter((job): job is KieJob => Boolean(job));
      return json({ jobs });
    }

    if (action === "cancel") {
      const id = String(b.jobId || "");
      const raw = await kv?.get(jobKey(id));
      if (!raw) return json({ error: "Geração não encontrada." }, 404);
      const job = JSON.parse(raw) as KieJob;
      if (!["completed", "failed", "cancelled"].includes(job.status)) {
        job.status = "cancelled";
        job.error = "Geração cancelada pelo usuário.";
        job.updatedAt = Date.now();
        await saveJob(kv, job);
      }
      return json({ job });
    }

    if (action === "status") {
      const id = String(b.jobId || "");
      const raw = await kv?.get(jobKey(id));
      if (!raw) return json({ error: "Geração não encontrada." }, 404);
      const job = JSON.parse(raw) as KieJob;
      if (["completed", "failed", "cancelled"].includes(job.status)) return json({ job });
      const apiKey = await getKieKey(kv);
      if (!apiKey) return json({ error: "Chave Kie.ai não configurada. Adicione em Configurações." }, 400);
      if (!job.providerTaskId || !job.family) return json({ error: "Job Kie.ai sem identificador do provedor." }, 500);
      const provider = await getKieTaskStatus(apiKey, { taskId: job.providerTaskId, family: job.family });
      if (provider.status === "completed" && provider.urls[0]) {
        await persistResult(env, kv, job, provider.urls[0], new URL(request.url).origin);
      } else if (provider.status === "failed") {
        job.status = "failed";
        job.error = provider.error || "Kie.ai não concluiu a geração.";
        job.updatedAt = Date.now();
        await saveJob(kv, job);
      } else {
        job.status = "processing";
        job.updatedAt = Date.now();
        await saveJob(kv, job);
      }
      return json({ job });
    }

    // The free engine runs on the Workers AI binding, so it needs no Kie.ai
    // key at all — this branch has to come before the key check below.
    if (kind === "image" && b.engine === FREE_ENGINE) {
      const prompt = String(b.prompt ?? "").trim();
      if (!prompt) return json({ error: "O prompt é obrigatório." }, 400);
      const [cloud, preset] = await Promise.all([
        getStoredKey(kv, "cloudinary_cloud"),
        getStoredKey(kv, "cloudinary_preset"),
      ]);
      const url = await generateFreeImage(env.AI, { cloud, preset }, {
        prompt,
        model: typeof b.model === "string" && b.model.startsWith("@cf/") ? b.model : undefined,
        aspectRatio: typeof b.aspectRatio === "string" ? b.aspectRatio : undefined,
      });
      const job: KieJob = { id: crypto.randomUUID(), kind: "image", prompt, status: "completed", url, createdAt: Date.now(), updatedAt: Date.now() };
      try {
        await persistResult(env, kv, job, url, new URL(request.url).origin);
        await addJobToIndex(kv, job.id);
      } catch (error) {
        // Sem R2, um data URL pode ser mostrado nesta resposta, mas nunca vai
        // para o KV: imagens grandes excedem o limite de valor e corromperiam
        // a listagem inteira. A mensagem deixa claro por que não foi guardada.
        if (!url.startsWith("data:")) {
          await saveJob(kv, job);
          await addJobToIndex(kv, job.id);
        }
        job.error = error instanceof Error ? error.message : "Não foi possível conservar a imagem.";
      }
      return json({ url: job.url || url, job });
    }

    const apiKey = await getKieKey(kv);
    if (!apiKey) {
      return json({ error: "Chave Kie.ai não configurada. Adicione em Configurações." }, 400);
    }

    let task: { taskId: string; family: KieFamily };
    let promptForJob = "";
    if (kind === "image") {
      const prompt = String(b.prompt ?? "").trim();
      if (!prompt) return json({ error: "O prompt é obrigatório." }, 400);
      promptForJob = prompt;
      task = await createKieImageTask(apiKey, {
        prompt,
        model: typeof b.model === "string" ? b.model : undefined,
        aspectRatio: typeof b.aspectRatio === "string" ? (b.aspectRatio as KieAspectRatio) : undefined,
        inputImage: typeof b.inputImage === "string" && b.inputImage.trim() ? b.inputImage.trim() : undefined,
        inputImages: Array.isArray(b.inputImages) ? b.inputImages.map((u) => String(u)) : undefined,
      });
    } else if (kind === "video") {
      const prompt = String(b.prompt ?? "").trim();
      if (!prompt) return json({ error: "O prompt é obrigatório." }, 400);
      promptForJob = prompt;
      task = await createKieVideoTask(apiKey, {
        prompt,
        model: typeof b.model === "string" ? b.model : undefined,
        aspectRatio: typeof b.aspectRatio === "string" ? (b.aspectRatio as KieVideoAspectRatio) : undefined,
        imageUrls: Array.isArray(b.imageUrls) ? b.imageUrls.map((u) => String(u)) : undefined,
        imageMode: b.imageMode === "first_last" ? "first_last" : "reference",
        duration: Number.isFinite(Number(b.duration)) ? Number(b.duration) : 5,
        generateAudio: b.generateAudio === true,
        characterIds: Array.isArray(b.characterIds) ? b.characterIds.map((value) => String(value)) : undefined,
        audioIds: Array.isArray(b.audioIds) ? b.audioIds.map((value) => String(value)) : undefined,
        referenceAudioUrls: Array.isArray(b.referenceAudioUrls) ? b.referenceAudioUrls.map((value) => String(value)) : undefined,
      });
    } else if (kind === "talking") {
      const imageUrl = String(b.imageUrl ?? "").trim();
      const audioUrl = String(b.audioUrl ?? "").trim();
      if (!imageUrl || !audioUrl) return json({ error: "imageUrl e audioUrl são obrigatórios." }, 400);
      promptForJob = typeof b.prompt === "string" && b.prompt.trim() ? b.prompt.trim() : "Talking Objects";
      task = await createKieTalkingVideoTask(apiKey, {
        imageUrl,
        audioUrl,
        prompt: typeof b.prompt === "string" ? b.prompt : undefined,
      });
    } else {
      return json({ error: `Tipo desconhecido: "${kind}". Use image, video ou talking.` }, 400);
    }
    const now = Date.now();
    const job: KieJob = {
      id: crypto.randomUUID(), kind: kind as KieKind, prompt: promptForJob,
      providerTaskId: task.taskId, family: task.family, status: "queued", createdAt: now, updatedAt: now,
    };
    await saveJob(kv, job);
    await addJobToIndex(kv, job.id);
    return json({ job }, 202);
  } catch (e) {
    // Kie.ai's own message is carried through verbatim — it names the model
    // when an id is wrong, which is the failure worth seeing.
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
