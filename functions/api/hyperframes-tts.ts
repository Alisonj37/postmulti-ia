import { openaiNarration } from "../../cf-shared/openaiNarration";
import { chaveGuardada } from "../../cf-shared/chavesDaConta";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { narrationResultError } from "../../cf-shared/narration";
// Narração pelo Edge, com alternativa OpenAI configurada por conta.
//
// O CAMINHO, E POR QUE ELE É ASSIM:
//
// O cliente do Edge fala por WebSocket com um token calculado na hora — código
// de Node, que não vive num Worker. Ele mora no container do renderer. Esta
// rota é a ponta que a tela conhece: recebe o texto, pede a narração ao
// renderer, guarda o MP3 no nosso bucket e devolve a URL com as legendas já
// cortadas e cronometradas.
//
// O MP3 NÃO VOLTA PARA A TELA. O container devolve base64, que é prático para
// uma resposta interna e péssimo para o navegador: inflaria a resposta em um
// terço e, principalmente, a composição precisa de uma URL que o renderizador
// consiga buscar depois. Guardar no R2 aqui resolve as duas coisas de uma vez.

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
  PMIA_MEDIA?: R2Bucket;
}

export interface Caption {
  texto: string;
  inicio: number;
  fim: number;
}

/** As vozes de pt-BR confirmadas contra o serviço, não copiadas de uma lista. */
export const VOZES = [
  { id: "francisca", label: "Francisca (feminina)" },
  { id: "antonio", label: "Antônio (masculina)" },
  { id: "thalita", label: "Thalita (feminina)" },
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
  // (login, cron do Instagram, fila de comentários). `===` sai no primeiro
  // byte diferente, e essa diferença de tempo, medida muitas vezes, entrega
  // o segredo byte a byte. Estas três rotas eram as únicas fora do padrão.
  const internalScope = autorizadoPeloMcp && !!env.HYPERFRAMES_SECRET && timingSafeEqual(internalSecret, env.HYPERFRAMES_SECRET)
    ? requestedScope.trim()
    : "";
  const tenantId = internalScope || contaDaIdentidade(identidade) || "owner";


  const corpo = (await request.json().catch(() => ({}))) as { text?: unknown; voice?: unknown; targetSeconds?: unknown };
  const textoOriginal = String(corpo.text || "").replace(/\s+/g, " ").trim();
  if (!textoOriginal) return json({ error: "Escreva o texto da narração." }, 400);
  if (textoOriginal.length > MAX_CARACTERES) {
    return json({ error: `O texto tem ${textoOriginal.length} caracteres; o limite é ${MAX_CARACTERES}.` }, 400);
  }
  const voz = String(corpo.voice || "francisca");
  if (!VOZES.some((item) => item.id === voz)) return json({ error: "Escolha uma voz válida." }, 400);
  const alvo = Number(corpo.targetSeconds);
  const temAlvo = Number.isFinite(alvo) && alvo >= 1;

  const keyScope = internalScope ? kvDaConta(env.PMIA_KV, internalScope === "owner" ? null : internalScope) : kvDoPedido(env, identidade);
  const openaiKey = (await chaveGuardada(keyScope, "openai")).trim();
  let useOpenai = Boolean(openaiKey) || !env.HYPERFRAMES_WORKER_URL || !env.HYPERFRAMES_SECRET;

  type Resultado = { provider?: "edge" | "openai"; paidCreditsRequired?: boolean; audioBase64?: string; seconds?: number; voice?: string; captions?: Caption[]; words?: PalavraCronometrada[] };

  /** Uma ida ao container. Devolve a resposta de erro pronta quando falha. */
  const narrarEdge = async (texto: string, rate?: string): Promise<Resultado | Response> => {
    let resposta: Response;
    try {
      resposta = await fetchWithTimeout(
        `${env.HYPERFRAMES_WORKER_URL!.replace(/\/$/, "")}/tts`,
        {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${env.HYPERFRAMES_SECRET}` },
          body: JSON.stringify({ text: texto, voice: voz, ...(rate ? { rate } : {}) }),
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

  const narrar = async (texto: string, rate?: string): Promise<Resultado | Response> => {
    if (!useOpenai) {
      const edge = await narrarEdge(texto, rate);
      if (!(edge instanceof Response)) return { ...edge, provider: "edge", paidCreditsRequired: false };
      if (!openaiKey) return edge;
      useOpenai = true;
    }
    if (!openaiKey) return json({ error: "Configure a chave OpenAI em Configurações para gerar voz e legendas quando o Edge estiver indisponível." }, 503);
    try { return await openaiNarration(texto, voz, openaiKey, rate); }
    catch (error) { return json({ error: error instanceof Error ? error.message : "Não foi possível gerar a narração pela OpenAI." }, 502); }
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
  const chave = `hyperframes/tenants/${tenantPath}/narracao/${crypto.randomUUID()}.mp3`;
  try {
    await env.PMIA_MEDIA.put(chave, bytes, { httpMetadata: { contentType: "audio/mpeg" } });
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
