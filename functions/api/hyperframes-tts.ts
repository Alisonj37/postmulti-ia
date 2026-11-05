import { geminiNarration } from "../../cf-shared/geminiNarration";
import { openaiNarration } from "../../cf-shared/openaiNarration";
import { podeHerdarChaveDoDono, resolverChaveGeminiDoMapa } from "../../cf-shared/chavesDaConta";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { narrationResultError } from "../../cf-shared/narration";
// Narração prioritária pelo Google Gemini 3.8 TTS, com OpenAI e Edge disponíveis.
//
// O CAMINHO, E POR QUE ELE É ASSIM:
//
// 1. Quando o usuário escolhe ou tem configurado o Google Gemini 3.8 TTS
//    (`gemini-3.8-flash-lite-tts` / `gemini-3.8-flash-tts`), o áudio WAV e as
//    legendas sincronizadas saem direto pelo Gemini 3.8 TTS como prioridade #1.
// 2. A OpenAI continua disponível como opção explícita (ou quando apenas a chave
//    OpenAI estiver configurada no modo automático), sem fallback silencioso
//    cruzado entre provedores pagos quando um provedor específico foi escolhido.
// 3. O arquivo de áudio é gravado no bucket R2 (`PMIA_MEDIA`) e a rota devolve
//    a URL pública `/media/...` com as legendas já cortadas e cronometradas.

import { hyperframesEnabled } from "../../cf-shared/hyperframes";
import { contaDaIdentidade, identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { fetchWithTimeout } from "../../cf-shared/timeout";
import { timingSafeEqual } from "../../cf-shared/session";
import {
  contarPalavras,
  cortarTexto,
  orcamentoDePalavras,
  palavrasQueCabem,
  passouDoTempo,
  velocidadeParaPreencher,
  type PalavraCronometrada,
} from "../../cf-shared/encaixeDaNarracao";

interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
}

interface Env extends AcessoEnv {
  /** Mesmo token que autentica o MCP; permite que a ferramenta use a rota sem cookie. */
  MCP_ACCESS_TOKEN?: string;
  HYPERFRAMES_ENABLED?: string;
  HYPERFRAMES_WORKER_URL?: string;
  HYPERFRAMES_SECRET?: string;
  GEMINI_API_KEY?: string;
  PMIA_MEDIA?: R2Bucket;
}

export interface Caption {
  texto: string;
  inicio: number;
  fim: number;
}

/** As vozes de narração suportadas pelo Studio (mapeadas para Gemini 3.8 TTS, OpenAI e Edge). */
export const VOZES = [
  { id: "francisca", label: "Francisca (Gemini Kore — feminina)" },
  { id: "antonio", label: "Antônio (Gemini Charon — masculina)" },
  { id: "thalita", label: "Thalita (Gemini Zephyr — feminina)" },
  { id: "puck", label: "Puck (Gemini 3.8 — dinâmica)" },
  { id: "fenrir", label: "Fenrir (Gemini 3.8 — narrador)" },
  { id: "kore", label: "Kore (Gemini 3.8 — natural)" },
  { id: "charon", label: "Charon (Gemini 3.8 — grave)" },
  { id: "zephyr", label: "Zephyr (Gemini 3.8 — expressiva)" },
];

/** Falar uma frase leva segundos; o container ainda pode precisar acordar. */
const TTS_TIMEOUT_MS = 90_000;

/** Acima disto a narração passa de qualquer vídeo curto — e trava o pedido. */
const MAX_CARACTERES = 4000;

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const json = (payload: unknown, status = 200): Response =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

function bytesDeBase64(base64: string): Uint8Array {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

function pareceChaveGoogle(valor: string): boolean {
  const v = valor.trim();
  return v.startsWith("AIza") || v.startsWith("AQ.");
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  if (!hyperframesEnabled(env.HYPERFRAMES_ENABLED)) return json({ error: "HyperFrames está desligado" }, 503);

  // A tela usa sessão; o MCP usa o mesmo bearer token que protege todas as
  // demais ferramentas. Ambos passam pelo mesmo fluxo de TTS e R2.
  const bearer = request.headers.get("authorization") || "";
  const autorizadoPeloMcp =
    Boolean(env.MCP_ACCESS_TOKEN) && timingSafeEqual(bearer || "", `Bearer ${env.MCP_ACCESS_TOKEN}`);
  const identidade = await identificar(request, env);
  if (!autorizadoPeloMcp && !identidade) {
    return json({ error: "Não autorizado — faça login" }, 401);
  }
  const internalSecret = request.headers.get("x-pmia-internal-secret") || "";
  const requestedScope = request.headers.get("x-pmia-account-scope") || "";
  // Comparação em tempo constante, como em toda outra porta do aplicativo
  // (login, cron do Instagram, fila de comentários).
  const internalScope = autorizadoPeloMcp && !!env.HYPERFRAMES_SECRET && timingSafeEqual(internalSecret, env.HYPERFRAMES_SECRET)
    ? requestedScope.trim()
    : "";
  const tenantId = internalScope || contaDaIdentidade(identidade) || "owner";

  const corpo = (await request.json().catch(() => ({}))) as {
    text?: unknown;
    voice?: unknown;
    targetSeconds?: unknown;
    provider?: unknown;
    model?: unknown;
    geminiSlot?: unknown;
  };
  const textoOriginal = String(corpo.text || "").replace(/\s+/g, " ").trim();
  if (!textoOriginal) return json({ error: "Escreva o texto da narração." }, 400);
  if (textoOriginal.length > MAX_CARACTERES) {
    return json({ error: `O texto tem ${textoOriginal.length} caracteres; o limite é ${MAX_CARACTERES}.` }, 400);
  }
  const voz = String(corpo.voice || "francisca").toLowerCase();
  if (!VOZES.some((item) => item.id === voz)) return json({ error: "Escolha uma voz válida." }, 400);
  const alvo = Number(corpo.targetSeconds);
  const temAlvo = Number.isFinite(alvo) && alvo >= 1;

  const requestedProviderRaw = String(corpo.provider || "").trim().toLowerCase();
  const requestedProvider: "gemini" | "openai" | "edge" | "auto" =
    requestedProviderRaw === "gemini" || requestedProviderRaw === "openai" || requestedProviderRaw === "edge"
      ? requestedProviderRaw
      : "auto";
  const requestedModel = typeof corpo.model === "string" ? corpo.model.trim() : undefined;

  const keyScope = internalScope ? kvDaConta(env.PMIA_KV, internalScope === "owner" ? null : internalScope) : kvDoPedido(env, identidade);
  let keysMap: Record<string, string> = {};
  if (keyScope) {
    try {
      const blob = await keyScope.get("api_keys");
      if (blob) keysMap = JSON.parse(blob) as Record<string, string>;
    } catch {
      keysMap = {};
    }
  }
  const rawOpenaiKey = String(keysMap.openai || "").trim();
  const openaiKey = pareceChaveGoogle(rawOpenaiKey) ? "" : rawOpenaiKey;
  const geminiResolved = resolverChaveGeminiDoMapa(
    keysMap,
    env,
    podeHerdarChaveDoDono(env, identidade),
    corpo.geminiSlot,
  );
  const geminiKey = geminiResolved.key;

  type Resultado = {
    provider?: "gemini" | "edge" | "openai";
    model?: string;
    contentType?: string;
    fileExtension?: string;
    paidCreditsRequired?: boolean;
    audioBase64?: string;
    seconds?: number;
    voice?: string;
    captions?: Caption[];
    words?: PalavraCronometrada[];
  };

  /** Uma ida ao container Edge. Devolve a resposta de erro pronta quando falha. */
  const narrarEdge = async (texto: string, rate?: string): Promise<Resultado | Response> => {
    const edgeVoice = voz === "antonio" || voz === "thalita" ? voz : "francisca";
    let resposta: Response;
    try {
      resposta = await fetchWithTimeout(
        `${env.HYPERFRAMES_WORKER_URL!.replace(/\/$/, "")}/tts`,
        {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${env.HYPERFRAMES_SECRET}` },
          body: JSON.stringify({ text: texto, voice: edgeVoice, ...(rate ? { rate } : {}) }),
        },
        TTS_TIMEOUT_MS,
      );
    } catch (e) {
      return json({ error: `O renderer não respondeu: ${e instanceof Error ? e.message : "erro"}` }, 504);
    }
    if (!resposta.ok) {
      const detalhe = await resposta.text().catch(() => "");
      return json({ error: `A narração falhou (${resposta.status}): ${detalhe.slice(0, 300)}` }, 502);
    }
    try {
      const result = (await resposta.json()) as Resultado;
      const problem = narrationResultError(result);
      return problem ? json({ error: problem }, 502) : result;
    } catch {
      return json({ error: "O renderer devolveu uma resposta de voz inválida." }, 502);
    }
  };

  // Prioridade de provedor:
  // 1. Quando o usuário escolhe explicitamente "gemini" ou "openai", usa
  //    estritamente o provedor escolhido (sem fallback silencioso entre provedores pagos).
  // 2. No modo automático ("auto"), prioriza Gemini 3.8 TTS em 1º lugar,
  //    seguido de OpenAI em 2º lugar e Edge em 3º lugar.
  const narrar = async (texto: string, rate?: string): Promise<Resultado | Response> => {
    if (requestedProvider === "gemini") {
      if (!geminiKey) {
        return json(
          {
            error:
              "Provedor Google Gemini 3.8 TTS selecionado, mas nenhuma chave do Gemini está configurada. Adicione sua chave em Configurações → Central de APIs ou selecione OpenAI como provedor de voz.",
            code: "PROVIDER_KEY_MISSING",
            provider: "gemini",
          },
          503,
        );
      }
      try {
        return await geminiNarration(texto, voz, geminiKey, {
          rate,
          targetSeconds: temAlvo ? alvo : undefined,
          model: requestedModel,
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Não foi possível gerar a narração pelo Gemini 3.8 TTS.";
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

    if (requestedProvider === "openai") {
      if (!openaiKey) {
        return json(
          {
            error:
              "Provedor OpenAI TTS selecionado, mas nenhuma chave da OpenAI está configurada. Adicione sua chave em Configurações → Central de APIs ou selecione Gemini 3.8 TTS.",
            code: "PROVIDER_KEY_MISSING",
            provider: "openai",
          },
          503,
        );
      }
      try {
        return await openaiNarration(texto, voz, openaiKey, rate);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Não foi possível gerar a narração pela OpenAI.";
        const isQuota = /429|quota|insufficient_quota/i.test(msg);
        return json(
          {
            error: msg,
            ...(isQuota ? { code: "PROVIDER_QUOTA_EXHAUSTED", provider: "openai" } : {}),
          },
          isQuota ? 429 : 502,
        );
      }
    }

    if (requestedProvider === "edge") {
      if (!env.HYPERFRAMES_WORKER_URL || !env.HYPERFRAMES_SECRET) {
        return json({ error: "O servidor Edge TTS não está configurado neste ambiente." }, 503);
      }
      const edge = await narrarEdge(texto, rate);
      if (!(edge instanceof Response)) return { ...edge, provider: "edge", paidCreditsRequired: false };
      return edge;
    }

    // Modo automático: 1º Gemini 3.8 TTS (prioridade principal) -> 2º OpenAI -> 3º Edge
    if (geminiKey) {
      try {
        return await geminiNarration(texto, voz, geminiKey, {
          rate,
          targetSeconds: temAlvo ? alvo : undefined,
          model: requestedModel,
        });
      } catch (error) {
        return json(
          { error: error instanceof Error ? error.message : "Não foi possível gerar a narração pelo Gemini 3.8 TTS." },
          502,
        );
      }
    }

    if (openaiKey) {
      try {
        return await openaiNarration(texto, voz, openaiKey, rate);
      } catch (error) {
        return json(
          { error: error instanceof Error ? error.message : "Não foi possível gerar a narração pela OpenAI." },
          502,
        );
      }
    }

    if (env.HYPERFRAMES_WORKER_URL && env.HYPERFRAMES_SECRET) {
      const edge = await narrarEdge(texto, rate);
      if (!(edge instanceof Response)) return { ...edge, provider: "edge", paidCreditsRequired: false };
      return edge;
    }

    return json(
      {
        error:
          "Configure a chave do Google Gemini (prioridade principal) ou da OpenAI em Configurações → Central de APIs para gerar voz e legendas sincronizadas.",
      },
      503,
    );
  };

  // ── O TEMPO ESCOLHIDO É A LEI ─────────────────────────────────────────
  //
  // Sem `targetSeconds` (chamadas antigas), a fala sai do tamanho do texto,
  // como sempre. Com ele, quem se ajusta é o TEXTO — ver
  // cf-shared/encaixeDaNarracao.ts.
  //
  // 1. Corte grosso pela média de palavras por segundo, com folga: evita
  //    mandar um roteiro de dois minutos para caber em quatro segundos.
  // 2. Narra e MEDE. Se passou do tempo, corta exatamente na palavra em que o
  //    tempo acabou — pelo relógio da própria voz — e narra de novo.
  // 3. Se ficou curta demais, tenta desacelerar a voz um pouco.
  let texto = temAlvo ? cortarTexto(textoOriginal, Math.ceil(orcamentoDePalavras(alvo) * 1.15)) : textoOriginal;
  let dados = await narrar(texto);
  if (dados instanceof Response) return dados;

  if (temAlvo) {
    for (let passo = 0; passo < 3 && passouDoTempo(Number(dados.seconds) || 0, alvo); passo++) {
      const cabem = palavrasQueCabem(dados.words || [], alvo);
      // Sem a marcação de palavras, cai para a média; e cada volta tira ao
      // menos uma palavra, para o laço nunca repetir o mesmo texto.
      const atual = contarPalavras(texto);
      const limite = Math.max(1, Math.min(atual - 1, cabem > 0 ? cabem : orcamentoDePalavras(alvo)));
      const menor = cortarTexto(texto, limite);
      if (menor === texto) break;
      const nova = await narrar(menor);
      if (nova instanceof Response) return nova;
      texto = menor;
      dados = nova;
    }

    const devagar = velocidadeParaPreencher(Number(dados.seconds) || 0, alvo);
    if (devagar) {
      const lenta = await narrar(texto, devagar);
      // Só fica com a versão lenta se ela de fato encheu mais E coube.
      if (
        !(lenta instanceof Response) &&
        lenta.audioBase64 &&
        (Number(lenta.seconds) || 0) > (Number(dados.seconds) || 0) &&
        !passouDoTempo(Number(lenta.seconds) || 0, alvo)
      ) {
        dados = lenta;
      }
    }
  }

  const validationError = narrationResultError(dados, temAlvo ? alvo : undefined);
  if (validationError) return json({ error: validationError }, 502);
  if (!dados.audioBase64) return json({ error: "O renderer devolveu narração sem áudio." }, 502);
  if (!env.PMIA_MEDIA) {
    return json({ error: "O bucket de mídia não está ligado; não tenho onde guardar a narração." }, 503);
  }

  let bytes: Uint8Array;
  try { bytes = bytesDeBase64(dados.audioBase64); }
  catch { return json({ error: "O renderer devolveu áudio corrompido." }, 502); }
  if (bytes.byteLength === 0) return json({ error: "O renderer devolveu áudio vazio." }, 502);
  const tenantPath = tenantId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 100) || "owner";
  const ext = dados.fileExtension || (dados.provider === "gemini" ? "wav" : "mp3");
  const contentType = dados.contentType || (dados.provider === "gemini" ? "audio/wav" : "audio/mpeg");
  const chave = `hyperframes/tenants/${tenantPath}/narracao/${crypto.randomUUID()}.${ext}`;
  try {
    await env.PMIA_MEDIA.put(chave, bytes, { httpMetadata: { contentType } });
  } catch (e) {
    return json({ error: `Não consegui guardar a narração: ${e instanceof Error ? e.message : "erro"}` }, 502);
  }

  return json({
    url: `${new URL(request.url).origin}/media/${chave}`,
    seconds: Number(dados.seconds) || 0,
    voice: dados.voice,
    captions: dados.captions || [],
    bytes: bytes.byteLength,
    provider: dados.provider || "edge",
    ...(dados.model ? { model: dados.model } : {}),
    paidCreditsRequired: dados.paidCreditsRequired === true,
    // O texto que de fato foi falado. Quando o encaixe cortou, a tela mostra
    // isto no lugar do roteiro — a legenda e o campo não podem discordar.
    textUsed: texto,
    trimmed: texto !== textoOriginal,
    wordsOriginal: contarPalavras(textoOriginal),
    wordsUsed: contarPalavras(texto),
    ...(temAlvo ? { targetSeconds: alvo } : {}),
  });
};
