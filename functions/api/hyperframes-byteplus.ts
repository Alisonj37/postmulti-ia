import { hyperframesEnabled } from "../../cf-shared/hyperframes";
import { mediaSegura } from "../../cf-shared/hyperframesTemplates";
import { copyToBucket, type R2Bucket } from "../../cf-shared/mediaStore";
import { contaDaIdentidade, identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { podeHerdarChaveDoDono, resolverChaveGeminiDoMapa } from "../../cf-shared/chavesDaConta";
import { fetchWithTimeout, withTimeout } from "../../cf-shared/timeout";
import { MEDIA_JOURNAL_PREFIX, MEDIA_KEY, addItems, type MediaItem } from "../../cf-shared/mediaLibrary";
import { readList, writeList } from "../../cf-shared/kvStore";
import { timingSafeEqual } from "../../cf-shared/session";
import { byteplusAudioReferences, byteplusReferences, type BytePlusVideoRole } from "../../cf-shared/byteplusReferences";
import {
  generateGeminiImageBytes,
  generateOmniFlashVideo,
  isGeminiImageModel,
  isGeminiOmniVideoModel,
  sanitizeOmniReferenceImages,
} from "../../cf-shared/geminiOmniVideo";

interface KvNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface Env extends AcessoEnv {
  HYPERFRAMES_ENABLED?: string;
  MCP_ACCESS_TOKEN?: string;
  HYPERFRAMES_SECRET?: string;
  GEMINI_API_KEY?: string;
  BYTEPLUS_API_KEY?: string;
  BYTEPLUS_API_BASE_URL?: string;
  BYTEPLUS_IMAGE_MODEL?: string;
  BYTEPLUS_VIDEO_MODEL?: string;
  PMIA_MEDIA?: R2Bucket;
}

type MediaKind = "image" | "video";
type BytePlusJob = {
  id: string;
  kind: MediaKind;
  providerTaskId?: string;
  status: "queued" | "processing" | "completed" | "failed" | "cancelled";
  prompt: string;
  url?: string;
  error?: string;
  pollFailures?: number;
  /** Passou do prazo sem o BytePlus entregar. Continua consultável: se ele entregar depois, o vídeo é recuperado. */
  expirou?: boolean;
  createdAt: number;
  updatedAt: number;
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const API_TIMEOUT_MS = 45_000;
const COPY_TIMEOUT_MS = 60_000;
const JOB_TTL = 60 * 60 * 24;
/**
 * Quanto um vídeo pode ficar "processando" antes de a tela desistir de esperar.
 *
 * Uma cena do Seedance costuma sair em poucos minutos. Sem prazo nenhum, uma
 * tarefa presa na fila do BytePlus ficava "processando" para sempre: a tela (ou
 * o agente pelo MCP) seguia perguntando sem fim, sem aviso e sem saída.
 */
export const PRAZO_DO_VIDEO_MS = 20 * 60_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const jobKey = (id: string) => `hf_byteplus:${id}`;

function baseUrl(env: Env): string {
  return (env.BYTEPLUS_API_BASE_URL || "https://ark.ap-southeast.bytepluses.com/api/v3").replace(/\/$/, "");
}

/**
 * `herdar` é falso para cliente: a variável de ambiente é a chave PAGA do dono,
 * e um cliente caindo nela geraria vídeo com o crédito de outra pessoa.
 */
async function appBytePlusConfig(env: Env, herdar: boolean): Promise<Env> {
  const doAmbiente = herdar
    ? {
        BYTEPLUS_API_KEY: env.BYTEPLUS_API_KEY,
        BYTEPLUS_API_BASE_URL: env.BYTEPLUS_API_BASE_URL,
        BYTEPLUS_IMAGE_MODEL: env.BYTEPLUS_IMAGE_MODEL,
        BYTEPLUS_VIDEO_MODEL: env.BYTEPLUS_VIDEO_MODEL,
      }
    : { BYTEPLUS_API_KEY: "", BYTEPLUS_API_BASE_URL: undefined, BYTEPLUS_IMAGE_MODEL: undefined, BYTEPLUS_VIDEO_MODEL: undefined };

  if (!env.PMIA_KV) return { ...env, ...doAmbiente };
  try {
    const raw = await env.PMIA_KV.get("api_keys");
    const keys = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    // A Central de APIs é a fonte principal; o ambiente só entra para quem pode
    // herdá-lo.
    return {
      ...env,
      BYTEPLUS_API_KEY: keys.byteplus || doAmbiente.BYTEPLUS_API_KEY,
      BYTEPLUS_API_BASE_URL: keys.byteplus_base_url || doAmbiente.BYTEPLUS_API_BASE_URL,
      BYTEPLUS_IMAGE_MODEL: keys.byteplus_image_model || doAmbiente.BYTEPLUS_IMAGE_MODEL,
      BYTEPLUS_VIDEO_MODEL: keys.byteplus_video_model || doAmbiente.BYTEPLUS_VIDEO_MODEL,
    };
  } catch {
    return { ...env, ...doAmbiente };
  }
}

const DISPLAY_MODEL_IDS: Record<string, string> = {
  "bytedance-seedream-4.5": "seedream-4-5-251128",
  "bytedance-seedream-4.0": "seedream-4-0-250828",
  "bytedance-seedance-1.5-pro": "seedance-1-5-pro-251215",
  "bytedance-seedance-1.0-pro": "seedance-1-0-pro-250528",
  "bytedance-seedance-1.0-pro-fast": "seedance-1-0-pro-fast-251015",
  "bytedance-seedance-2.5": "dreamina-seedance-2-5-260628",
  "bytedance-seedance-2.0": "dreamina-seedance-2-0-260128",
  "bytedance-seedance-2.0-fast": "dreamina-seedance-2-0-fast-260128",
  "bytedance-seedance-2.0-mini": "dreamina-seedance-2-0-mini-260615",
};

const BYTEPLUS_NATIVE_AUDIO_MODELS = new Set([
  "seedance-1-5-pro-251215",
  "dreamina-seedance-2-5-260628",
  "dreamina-seedance-2-0-260128",
  "dreamina-seedance-2-0-fast-260128",
  "dreamina-seedance-2-0-mini-260615",
]);
/** Seedance 2.x aceita fotos do elenco como referência (role reference_image). */
const BYTEPLUS_REFERENCE_MODELS = new Set([
  "dreamina-seedance-2-5-260628",
  "dreamina-seedance-2-0-260128",
  "dreamina-seedance-2-0-fast-260128",
  "dreamina-seedance-2-0-mini-260615",
]);
const BYTEPLUS_MAX_SECONDS: Record<string, number> = { "dreamina-seedance-2-5-260628": 30 };
function maxSegundos(model: string): number {
  return BYTEPLUS_MAX_SECONDS[model] ?? (BYTEPLUS_REFERENCE_MODELS.has(model) ? 15 : 12);
}

function technicalModelId(value: string | undefined, fallback: string): string {
  return DISPLAY_MODEL_IDS[(value || "").trim().toLowerCase()] || value?.trim() || fallback;
}

function configured(env: Env): string | null {
  if (!env.BYTEPLUS_API_KEY) return "Adicione sua chave do BytePlus em Configurações → APIs de IA.";
  return null;
}

async function byteplus(env: Env, path: string, init: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetchWithTimeout(
    `${baseUrl(env)}${path}`,
    {
      ...init,
      headers: {
        Authorization: `Bearer ${env.BYTEPLUS_API_KEY}`,
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
    },
    API_TIMEOUT_MS,
  );
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const raw = payload.message || payload.error || payload.detail || payload;
    const message = typeof raw === "string" ? raw : JSON.stringify(raw);
    throw new Error(`BytePlus ${response.status}: ${message}`);
  }
  return payload;
}

function taskId(payload: Record<string, unknown>): string | undefined {
  const data = payload.data as Record<string, unknown> | undefined;
  return String(data?.id || payload.id || "").trim() || undefined;
}

function resultUrl(payload: Record<string, unknown>): string | undefined {
  const seen = new Set<unknown>();
  const visit = (value: unknown): string | undefined => {
    if (!value || typeof value !== "object" || seen.has(value)) return undefined;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) { const found = visit(item); if (found) return found; }
      return undefined;
    }
    const item = value as Record<string, unknown>;
    for (const key of ["url", "video_url", "image_url", "download_url"]) {
      if (typeof item[key] === "string" && item[key].length > 0) return item[key] as string;
    }
    for (const child of Object.values(item)) { const found = visit(child); if (found) return found; }
    return undefined;
  };
  return visit(payload.data) || visit(payload);
}

function providerStatus(payload: Record<string, unknown>): string {
  const data = payload.data as Record<string, unknown> | undefined;
  return String(data?.status || payload.status || "").toLowerCase();
}

async function save(env: Env, job: BytePlusJob): Promise<void> {
  await env.PMIA_KV?.put(jobKey(job.id), JSON.stringify(job), { expirationTtl: JOB_TTL });
}

async function downloadToR2(env: Env, source: string, kind: MediaKind, origin: string, id: string): Promise<string> {
  const safe = mediaSegura(source);
  if (!safe) throw new Error("BytePlus devolveu uma URL de mídia inválida.");
  if (!env.PMIA_MEDIA) return safe;
  const copied = await withTimeout(copyToBucket(env.PMIA_MEDIA, safe, origin), COPY_TIMEOUT_MS, "Download do resultado BytePlus");
  return copied.url;
}

function titleForLibrary(job: BytePlusJob): string {
  const provider = job.kind === "image" ? "Seedream" : "Seedance";
  const summary = job.prompt.replace(/\s+/g, " ").trim().slice(0, 100);
  return summary ? `${provider} — ${summary}` : `${provider} — geração do HyperFrames Studio`;
}

/**
 * Uma geração BytePlus só fica reaproveitável quando também entra no acervo.
 * O registro é idempotente por URL e falhar aqui nunca invalida a mídia já
 * entregue ao usuário.
 */
async function registerCompletedMedia(env: Env, job: BytePlusJob, origin: string): Promise<void> {
  if (!env.PMIA_KV || job.status !== "completed" || !job.url) return;
  try {
    const mediaPrefix = `${origin.replace(/\/$/, "")}/media/`;
    const isStoredCopy = job.url.startsWith(mediaPrefix);
    await env.PMIA_KV.put(`${MEDIA_JOURNAL_PREFIX}${job.id}`, JSON.stringify({
      id: job.id, url: job.url, kind: job.kind, title: job.prompt.slice(0, 120), source: "byteplus",
      folder: "HyperFrames Studio", createdAt: new Date(job.createdAt).toISOString(),
      storedKey: isStoredCopy ? job.url.slice(mediaPrefix.length) : undefined,
      storedUrl: isStoredCopy ? job.url : undefined,
    }), { expirationTtl: JOB_TTL });
    const current = await readList<MediaItem>(env.PMIA_KV, MEDIA_KEY);
    const next = addItems(current, [{
      url: job.url,
      kind: job.kind,
      title: titleForLibrary(job),
      source: job.kind === "image" ? "BytePlus / Seedream" : "BytePlus / Seedance",
      folder: "HyperFrames Studio",
      storedUrl: isStoredCopy ? job.url : undefined,
      storedKey: isStoredCopy ? job.url.slice(mediaPrefix.length) : undefined,
    }]);
    if (next !== current) await writeList(env.PMIA_KV, MEDIA_KEY, next);
  } catch (error) {
    // A Biblioteca é um passo de conveniência; não pode transformar uma geração
    // válida em erro para quem está criando a mídia.
    console.warn("Não foi possível registrar a mídia BytePlus na Biblioteca.", error);
  }
}

async function createImage(env: Env, prompt: string, ratio: string, model?: string, imageUrls: string[] = []): Promise<BytePlusJob> {
  const size = ratio === "16:9" ? "2560x1440" : ratio === "1:1" ? "1920x1920" : ratio === "4:5" ? "1728x2160" : "1440x2560";
  const payload = await byteplus(env, "/images/generations", {
    method: "POST",
    body: JSON.stringify({ model: technicalModelId(model || env.BYTEPLUS_IMAGE_MODEL, "seedream-4-5-251128"), prompt, size, response_format: "url", ...(imageUrls.length ? { image: imageUrls } : {}) }),
  });
  const url = resultUrl(payload);
  if (!url) throw new Error("BytePlus não devolveu a imagem gerada.");
  return { id: crypto.randomUUID(), kind: "image", status: "completed", prompt, url, createdAt: Date.now(), updatedAt: Date.now() };
}

async function createVideo(
  env: Env,
  prompt: string,
  ratio: string,
  duration: number,
  model?: string,
  imageUrls: string[] = [],
  generateAudio = false,
  imageRole: BytePlusVideoRole = "first_frame",
  audioUrls: string[] = [],
): Promise<BytePlusJob> {
  const selectedModel = technicalModelId(model || env.BYTEPLUS_VIDEO_MODEL, "seedance-1-5-pro-251215");
  if (generateAudio && !BYTEPLUS_NATIVE_AUDIO_MODELS.has(selectedModel)) {
    throw new Error("Este modelo Seedance 1.0 cria vídeo mudo. Para personagens falando, escolha Seedance 1.5, 2.0 ou 2.5.");
  }
  if (imageRole === "reference_image" && !BYTEPLUS_REFERENCE_MODELS.has(selectedModel)) {
    throw new Error("Só o Seedance 2.0/2.5 aceita fotos do elenco como referência. No Seedance 1.x, anime o quadro revisado.");
  }
  if (audioUrls.length && (imageRole !== "reference_image" || !imageUrls.length)) {
    throw new Error("A voz de referência só funciona no modo referência, junto com as fotos do elenco.");
  }
  const payload = await byteplus(env, "/contents/generations/tasks", {
    method: "POST",
    body: JSON.stringify({
      model: selectedModel,
      content: [
        { type: "text", text: prompt },
        ...imageUrls.map((url) => ({ type: "image_url", image_url: { url }, role: imageRole })),
        ...audioUrls.map((url) => ({ type: "audio_url", audio_url: { url }, role: "reference_audio" })),
      ],
      ratio,
      duration: Math.max(2, Math.min(maxSegundos(selectedModel), duration)),
      ...(BYTEPLUS_NATIVE_AUDIO_MODELS.has(selectedModel) ? { generate_audio: generateAudio } : {}),
    }),
  });
  const providerTaskId = taskId(payload);
  if (!providerTaskId) throw new Error("BytePlus não devolveu o identificador do vídeo.");
  return { id: crypto.randomUUID(), kind: "video", providerTaskId, status: "queued", prompt, createdAt: Date.now(), updatedAt: Date.now() };
}

async function refreshVideo(env: Env, job: BytePlusJob, origin: string): Promise<BytePlusJob> {
  if (!job.providerTaskId || ["completed", "cancelled"].includes(job.status)) return job;
  // A falha por prazo continua consultável: o BytePlus às vezes entrega tarde,
  // e o vídeo (já cobrado) não pode se perder por a tela ter desistido antes.
  if (job.status === "failed" && !job.expirou) return job;
  try {
    const payload = await byteplus(env, `/contents/generations/tasks/${encodeURIComponent(job.providerTaskId)}`, { method: "GET" });
    const status = providerStatus(payload);
    const source = resultUrl(payload);
    if (source && /succeed|success|complete|done/.test(status)) {
      job.url = await downloadToR2(env, source, "video", origin, job.id);
      job.status = "completed";
      delete job.expirou;
      delete job.error;
    } else if (/fail|error|cancel/.test(status)) {
      job.status = "failed";
      job.error = String((payload.data as Record<string, unknown> | undefined)?.error || "BytePlus não concluiu o vídeo.");
    } else if (Date.now() - job.createdAt > PRAZO_DO_VIDEO_MS) {
      job.status = "failed";
      job.expirou = true;
      job.error =
        `O BytePlus não entregou o vídeo em ${PRAZO_DO_VIDEO_MS / 60_000} minutos (a fila deles está lenta). ` +
        "Tente gerar de novo, de preferência com o Seedance 1.0 Pro Fast. Se este vídeo ficar pronto depois, ele ainda aparece ao consultar de novo.";
    } else {
      job.status = "processing";
    }
    job.pollFailures = 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao consultar o BytePlus.";
    const transient = /timeout|tempo limite|\b408\b|\b409\b|\b425\b|\b429\b|\b5\d\d\b|network|fetch/i.test(message);
    job.pollFailures = (job.pollFailures || 0) + 1;
    // Uma oscilação da BytePlus ou da rede não pode destruir um vídeo que
    // continua sendo processado no provedor. Só encerramos erros transitórios
    // depois de três consultas consecutivas; erros de parâmetro/acesso são
    // definitivos e aparecem imediatamente.
    if (!transient || job.pollFailures >= 3) {
      job.status = "failed";
      job.error = message;
    } else {
      job.status = "processing";
      job.error = `Consulta temporariamente indisponível (${job.pollFailures}/3). Tentando novamente.`;
    }
  }
  job.updatedAt = Date.now();
  await save(env, job);
  return job;
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  if (!hyperframesEnabled(env.HYPERFRAMES_ENABLED)) return json({ error: "HyperFrames está desligado" }, 503);
  const bearer = request.headers.get("authorization");
  const peloMcp = !!env.MCP_ACCESS_TOKEN && timingSafeEqual(bearer || "", `Bearer ${env.MCP_ACCESS_TOKEN}`);
  const identidade = await identificar(request, env);
  if (!peloMcp && !identidade) return json({ error: "Não autorizado — faça login" }, 401);

  const internalSecret = request.headers.get("x-pmia-internal-secret") || "";
  const requestedScope = request.headers.get("x-pmia-account-scope") || "";
  // Comparação em tempo constante, como em toda outra porta do aplicativo
  // (login, cron do Instagram, fila de comentários). `===` sai no primeiro
  // byte diferente, e essa diferença de tempo, medida muitas vezes, entrega
  // o segredo byte a byte. Estas três rotas eram as únicas fora do padrão.
  const internalScope = peloMcp && !!env.HYPERFRAMES_SECRET && timingSafeEqual(internalSecret, env.HYPERFRAMES_SECRET)
    ? requestedScope.trim()
    : "";
  const tenantId = internalScope || contaDaIdentidade(identidade) || undefined;
  const scopedKv = tenantId ? kvDaConta(env.PMIA_KV, tenantId, { herdarGlobais: identidade?.dono }) : kvDoPedido(env, identidade);
  const envDaConta: Env = { ...env, PMIA_KV: scopedKv };
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || "create");
  const configuredEnv = await appBytePlusConfig(envDaConta, !internalScope && podeHerdarChaveDoDono(env, identidade));

  if (action === "cancel") {
    const id = String(body.jobId || "");
    const raw = await configuredEnv.PMIA_KV?.get(jobKey(id));
    if (!raw) return json({ error: "Geração não encontrada." }, 404);
    const job = JSON.parse(raw) as BytePlusJob;
    if (!["completed", "failed", "cancelled"].includes(job.status)) {
      job.status = "cancelled";
      job.error = "Geração cancelada pelo usuário.";
      job.updatedAt = Date.now();
      await save(configuredEnv, job);
    }
    return json({ job });
  }

  if (action === "status") {
    const id = String(body.jobId || "");
    const raw = await configuredEnv.PMIA_KV?.get(jobKey(id));
    if (!raw) return json({ error: "Geração não encontrada." }, 404);
    const origin = new URL(request.url).origin;
    const job = await refreshVideo(configuredEnv, JSON.parse(raw) as BytePlusJob, origin);
    await registerCompletedMedia(configuredEnv, job, origin);
    return json({ job });
  }

  const kind = body.kind === "video" ? "video" : "image";
  const prompt = String(body.prompt || "").trim();
  if (!prompt) return json({ error: "Informe o prompt da mídia." }, 400);
  if (prompt.length > 12000) return json({ error: "O prompt ultrapassa 12.000 caracteres. Reduza o texto antes de gerar." }, 400);
  const ratio = ["9:16", "16:9", "1:1", "4:5"].includes(String(body.ratio)) ? String(body.ratio) : "9:16";
  const requestedModel = String(body.model || "").trim();

  // ── CAMINHO GOOGLE GEMINI (Omni Flash 1.1 Vídeo / Gemini Image) ────────
  const useGeminiOmniVideo = kind === "video" && isGeminiOmniVideoModel(requestedModel);
  const useGeminiImage = kind === "image" && isGeminiImageModel(requestedModel);

  if (useGeminiOmniVideo || useGeminiImage) {
    const geminiRefImages = sanitizeOmniReferenceImages(body.imageUrls);
    let keysMap: Record<string, string> = {};
    if (configuredEnv.PMIA_KV) {
      try {
        const rawKeys = await configuredEnv.PMIA_KV.get("api_keys");
        if (rawKeys) keysMap = JSON.parse(rawKeys) as Record<string, string>;
      } catch {
        keysMap = {};
      }
    }
    const herdar = !internalScope && podeHerdarChaveDoDono(env, identidade);
    const geminiResolved = resolverChaveGeminiDoMapa(keysMap, configuredEnv, herdar, body.geminiSlot);
    if (!geminiResolved.key) {
      return json(
        {
          error: `Adicione sua chave do ${geminiResolved.slotLabel} em Configurações → Central de APIs (ou alterne entre Gemini 1 e Gemini 2) para gerar ${kind === "video" ? "vídeo com o Gemini Omni Flash 1.1" : "imagem com o Google Gemini"}.`,
          code: "PROVIDER_KEY_MISSING",
          provider: "gemini",
        },
        503,
      );
    }

    const origin = new URL(request.url).origin;
    const jobId = crypto.randomUUID();
    try {
      if (useGeminiOmniVideo) {
        const videoResult = await generateOmniFlashVideo({
          prompt,
          key: geminiResolved.key,
          slotLabel: geminiResolved.slotLabel,
          aspectRatio: ratio,
          durationSeconds: Number(body.duration) || 5,
          imageUrls: geminiRefImages,
          origin,
        });
        let url: string;
        if (configuredEnv.PMIA_MEDIA) {
          const storageKey = `hyperframes/omni/${jobId}.mp4`;
          await configuredEnv.PMIA_MEDIA.put(storageKey, videoResult.bytes.buffer as ArrayBuffer, {
            httpMetadata: { contentType: videoResult.mimeType || "video/mp4" },
          });
          url = `${origin}/media/${storageKey}`;
        } else {
          let bin = "";
          const chunk = 0x8000;
          for (let i = 0; i < videoResult.bytes.length; i += chunk) {
            const sub = videoResult.bytes.subarray(i, i + chunk);
            for (let j = 0; j < sub.length; j++) bin += String.fromCharCode(sub[j]);
          }
          url = `data:${videoResult.mimeType || "video/mp4"};base64,${btoa(bin)}`;
        }
        const job: BytePlusJob = {
          id: jobId,
          kind: "video",
          status: "completed",
          prompt,
          url,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await save(configuredEnv, job);
        await registerCompletedMedia(configuredEnv, job, origin);
        return json({ job }, 201);
      } else {
        const imgResult = await generateGeminiImageBytes({
          prompt,
          key: geminiResolved.key,
          slotLabel: geminiResolved.slotLabel,
          model: requestedModel,
          aspectRatio: ratio,
          imageUrls: geminiRefImages,
          origin,
        });
        let url: string;
        if (configuredEnv.PMIA_MEDIA) {
          const ext = imgResult.mimeType.includes("jpeg") ? "jpg" : "png";
          const storageKey = `hyperframes/gemini-img/${jobId}.${ext}`;
          await configuredEnv.PMIA_MEDIA.put(storageKey, imgResult.bytes.buffer as ArrayBuffer, {
            httpMetadata: { contentType: imgResult.mimeType || "image/png" },
          });
          url = `${origin}/media/${storageKey}`;
        } else {
          url = `data:${imgResult.mimeType || "image/png"};base64,${imgResult.base64}`;
        }
        const job: BytePlusJob = {
          id: jobId,
          kind: "image",
          status: "completed",
          prompt,
          url,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        await save(configuredEnv, job);
        await registerCompletedMedia(configuredEnv, job, origin);
        return json({ job }, 201);
      }
    } catch (error) {
      return json(
        {
          error: error instanceof Error ? error.message : "Não foi possível gerar a mídia pelo Google Gemini.",
          provider: "gemini",
        },
        502,
      );
    }
  }

  // ── CAMINHO BYTEPLUS (Seedream / Seedance) ────────────────────────────
  const imageRole: BytePlusVideoRole = kind === "video" && body.imageRole === "reference_image" ? "reference_image" : "first_frame";
  let imageUrls: string[];
  let audioUrls: string[];
  try {
    imageUrls = byteplusReferences(body.imageUrls, kind, imageRole);
    audioUrls = kind === "video" ? byteplusAudioReferences(body.audioUrls) : [];
  } catch (error) { return json({ error: (error as Error).message }, 400); }

  const missing = configured(configuredEnv);
  if (missing) return json({ error: missing }, 503);

  const allowedModels = kind === "image" ? ["seedream-4-5-251128", "seedream-4-0-250828"] : [
    "dreamina-seedance-2-5-260628", "dreamina-seedance-2-0-260128",
    "dreamina-seedance-2-0-fast-260128", "dreamina-seedance-2-0-mini-260615",
    "seedance-1-5-pro-251215", "seedance-1-0-pro-250528", "seedance-1-0-pro-fast-251015",
  ];
  if (requestedModel && !allowedModels.includes(requestedModel)) return json({ error: "Modelo BytePlus não permitido." }, 400);
  try {
    const job = kind === "image"
      ? await createImage(configuredEnv, prompt, ratio, requestedModel || undefined, imageUrls)
      : await createVideo(
          configuredEnv,
          prompt,
          ratio,
          Number(body.duration) || 5,
          requestedModel || undefined,
          imageUrls,
          body.generateAudio === true,
          imageRole,
          audioUrls,
        );
    if (job.url) job.url = await downloadToR2(configuredEnv, job.url, kind, new URL(request.url).origin, job.id);
    job.updatedAt = Date.now();
    await save(configuredEnv, job);
    await registerCompletedMedia(configuredEnv, job, new URL(request.url).origin);
    return json({ job }, kind === "video" ? 202 : 201);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Não foi possível gerar a mídia no BytePlus." }, 502);
  }
};
