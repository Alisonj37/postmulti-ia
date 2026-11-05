// Text-to-speech com prioridade para o Google Gemini 3.8 TTS
// (`gemini-3.8-flash-lite-tts` / `gemini-3.8-flash-tts`), mantendo a OpenAI
// (`gpt-4o-mini-tts`) disponível como alternativa configurável.
// Usado pela página Talking Objects e ferramentas de voz do Estúdio de Vídeo.
// Rota: /api/text-to-speech

import { identificar, kvDoPedido } from "../../cf-shared/acesso";
import { chaveGeminiDaConta, chaveGuardada, type GeminiEnv } from "../../cf-shared/chavesDaConta";
import { geminiSpeechAudio } from "../../cf-shared/geminiNarration";

type Env = GeminiEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Expose-Headers": "X-TTS-Provider, X-TTS-Model, X-TTS-Voice",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

const EMOTION_INSTRUCTIONS: Record<string, string> = {
  happy: "Speak in a happy, cheerful and enthusiastic tone.",
  angry: "Speak in an angry, intense and serious tone.",
  excited: "Speak in an excited, energetic and animated tone.",
  funny: "Speak in a funny, playful and lighthearted tone, as if telling a joke.",
};

const OPENAI_VOICE_MAP: Record<string, string> = {
  francisca: "nova",
  antonio: "onyx",
  thalita: "shimmer",
  kore: "nova",
  charon: "onyx",
  zephyr: "shimmer",
  puck: "echo",
  fenrir: "fable",
  alloy: "alloy",
  nova: "nova",
  onyx: "onyx",
  shimmer: "shimmer",
  echo: "echo",
  fable: "fable",
};

const MAX_CHARS = 3000;

function pareceChaveGoogle(valor: string): boolean {
  const v = valor.trim();
  return v.startsWith("AIza") || v.startsWith("AQ.");
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const b = (await request.json().catch(() => ({}))) as {
      text?: string;
      emotion?: string;
      voice?: string;
      provider?: string;
      model?: string;
      style?: string;
    };
    const text: string = (b.text || "").trim();
    if (!text) return json({ error: "Digite o texto que deve ser falado" }, 400);
    if (text.length > MAX_CHARS) return json({ error: `Texto muito longo (máximo ${MAX_CHARS} caracteres)` }, 400);

    const kv = kvDoPedido(env, identidade);
    const rawOpenaiKey = (await chaveGuardada(kv, "openai")).trim();
    const openaiKey = pareceChaveGoogle(rawOpenaiKey) ? "" : rawOpenaiKey;
    const geminiKey = await chaveGeminiDaConta(env, kv, identidade);

    const requestedProviderRaw = String(b.provider || "").trim().toLowerCase();
    const requestedProvider: "gemini" | "openai" | "auto" =
      requestedProviderRaw === "gemini" || requestedProviderRaw === "openai" ? requestedProviderRaw : "auto";

    // Resolve o provedor efetivo com prioridade #1 para o Gemini 3.8 TTS,
    // sem fallback silencioso quando o usuário escolheu um provedor específico.
    let targetProvider: "gemini" | "openai";
    if (requestedProvider === "gemini") {
      if (!geminiKey) {
        return json(
          {
            error:
              "Provedor Google Gemini 3.8 TTS selecionado, mas a chave do Gemini não está configurada. Adicione em Configurações → Central de APIs ou escolha OpenAI.",
            code: "PROVIDER_KEY_MISSING",
            provider: "gemini",
          },
          400,
        );
      }
      targetProvider = "gemini";
    } else if (requestedProvider === "openai") {
      if (!openaiKey) {
        return json(
          {
            error:
              "Provedor OpenAI TTS selecionado, mas a chave da OpenAI não está configurada. Adicione em Configurações → Central de APIs ou escolha Gemini 3.8 TTS.",
            code: "PROVIDER_KEY_MISSING",
            provider: "openai",
          },
          400,
        );
      }
      targetProvider = "openai";
    } else if (geminiKey) {
      targetProvider = "gemini";
    } else if (openaiKey) {
      targetProvider = "openai";
    } else {
      return json(
        {
          error:
            "Nenhuma chave de voz configurada. Adicione sua chave do Google Gemini (prioridade principal) ou da OpenAI em Configurações → Central de APIs.",
        },
        400,
      );
    }

    if (targetProvider === "gemini") {
      try {
        const result = await geminiSpeechAudio({
          text,
          key: geminiKey,
          voice: b.voice || "francisca",
          emotion: b.emotion,
          style: b.style,
          model: b.model,
        });
        return new Response(result.bytes.buffer as ArrayBuffer, {
          status: 200,
          headers: {
            ...cors,
            "Content-Type": result.contentType,
            "X-TTS-Provider": "gemini",
            "X-TTS-Model": result.model,
            "X-TTS-Voice": result.voice,
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Falha na geração de áudio pelo Gemini 3.8 TTS.";
        const isQuota = /429|RESOURCE_EXHAUSTED|cota|limite/i.test(msg);
        return json(
          {
            error: msg,
            ...(isQuota ? { code: "PROVIDER_QUOTA_EXHAUSTED", provider: "gemini" } : {}),
          },
          isQuota ? 429 : 502,
        );
      }
    }

    // OpenAI TTS (alternativa mantida)
    const instructions = b.style?.trim() || (b.emotion ? EMOTION_INSTRUCTIONS[b.emotion] : undefined);
    const openaiVoice = OPENAI_VOICE_MAP[String(b.voice || "alloy").toLowerCase()] || "alloy";

    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: openaiVoice,
        input: text,
        response_format: "mp3",
        ...(instructions ? { instructions } : {}),
      }),
    });

    if (!res.ok) {
      const errText = (await res.text().catch(() => "")).slice(0, 240);
      const isQuota = res.status === 429 || /insufficient_quota|quota/i.test(errText);
      return json(
        {
          error: `Geração de áudio OpenAI falhou (${res.status}): ${errText}`,
          ...(isQuota ? { code: "PROVIDER_QUOTA_EXHAUSTED", provider: "openai" } : {}),
        },
        isQuota ? 429 : 502,
      );
    }

    return new Response(res.body, {
      status: 200,
      headers: {
        ...cors,
        "Content-Type": "audio/mpeg",
        "X-TTS-Provider": "openai",
        "X-TTS-Model": "gpt-4o-mini-tts",
        "X-TTS-Voice": openaiVoice,
      },
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
