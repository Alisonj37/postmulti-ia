// Trilha sonora gratuita para o vídeo, do mesmo acervo das fotografias.
//
// POR QUE ISTO EXISTE:
//
// O vídeo saía mudo, e a pergunta que veio foi direta: "onde eu vou achar a
// música?". Mandar o dono procurar trilha por fora, conferir licença de cada
// faixa e subir arquivo à mão é justamente o trabalho que o aplicativo existe
// para tirar dele — e é onde nasce problema de direito autoral, que numa conta
// com alcance é bem pior que um vídeo mudo.
//
// O Openverse, que já serve as fotos, também indexa ÁUDIO. Mesma casa, mesma
// licença, mesma ausência de chave e de custo.
//
// SÓ CC0 E DOMÍNIO PÚBLICO, e a razão é prática, não jurídica de gabinete:
// licença com atribuição obrigatória exige o crédito visível no vídeo, e um
// Reels não tem onde colocar isso sem estragar a peça. Faixa que exigiria
// crédito é descartada aqui, e não deixada para o dono descobrir depois de
// publicar.

import { hyperframesEnabled } from "../../cf-shared/hyperframes";
import { mediaSegura } from "../../cf-shared/hyperframesTemplates";
import { copyToBucket, type R2Bucket } from "../../cf-shared/mediaStore";
import { requireSession } from "../../cf-shared/session";
import { fetchWithTimeout, withTimeout } from "../../cf-shared/timeout";

interface Env {
  APP_PASSWORD?: string;
  HYPERFRAMES_ENABLED?: string;
  PMIA_MEDIA?: R2Bucket;
}

interface OpenverseAudio {
  id?: string;
  title?: string;
  url?: string;
  foreign_landing_url?: string;
  creator?: string;
  license?: string;
  license_url?: string;
  /** Milissegundos, quando o acervo conhece. */
  duration?: number;
  filesize?: number;
  genres?: string[];
  mature?: boolean;
}

export interface MusicTrack {
  url: string;
  sourceUrl: string;
  sourcePage?: string;
  title: string;
  creator?: string;
  license: string;
  licenseUrl?: string;
  /** Segundos. 0 quando o acervo não informa. */
  seconds: number;
  stored: boolean;
}

const BUSCA_TIMEOUT_MS = 15_000;
const COPIA_TIMEOUT_MS = 45_000;

/** Teto de arquivo. Trilha é fundo: não justifica baixar dezenas de MB. */
const MAX_BYTES = 25 * 1024 * 1024;

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const json = (payload: unknown, status = 200): Response =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

/**
 * Clima em vez de gênero.
 *
 * Ninguém escrevendo uma legenda pensa "lo-fi hip hop instrumental"; pensa
 * "algo calmo". A tabela traduz o que a pessoa quer sentir para o que o acervo
 * sabe procurar, em inglês, que é como ele está indexado.
 */
const CLIMAS: Record<string, string> = {
  calmo: "calm ambient soft instrumental",
  alegre: "happy upbeat cheerful instrumental",
  energetico: "energetic driving upbeat instrumental",
  epico: "epic cinematic orchestral instrumental",
  suave: "gentle piano soft instrumental",
  eletronico: "electronic chill beat instrumental",
};

export const CLIMAS_DISPONIVEIS = Object.keys(CLIMAS);

/**
 * Faixa boa para fundo de vídeo curto.
 *
 * Duração manda mais que qualquer outra coisa: uma faixa mais curta que o vídeo
 * entrega silêncio no fim, que soa como defeito. Entre as que cobrem, a mais
 * próxima ganha — sobra menos corte no meio de uma frase musical.
 */
function pontuar(faixa: OpenverseAudio, alvoSegundos: number): number {
  const seg = Math.round((Number(faixa.duration) || 0) / 1000);
  if (!seg) return 0.5;
  if (seg < alvoSegundos) return 0.1;
  const sobra = seg - alvoSegundos;
  return 10 - Math.min(9, sobra / 30);
}

async function buscar(consulta: string): Promise<OpenverseAudio[]> {
  const params = new URLSearchParams({
    q: consulta,
    license: "cc0,pdm",
    mature: "false",
    page_size: "20",
  });
  const resposta = await fetchWithTimeout(
    `https://api.openverse.org/v1/audio/?${params}`,
    { headers: { Accept: "application/json" } },
    BUSCA_TIMEOUT_MS,
  );
  if (!resposta.ok) throw new Error(`Openverse respondeu ${resposta.status}`);
  const corpo = (await resposta.json()) as { results?: OpenverseAudio[] };
  return corpo.results || [];
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  if (!hyperframesEnabled(env.HYPERFRAMES_ENABLED)) return json({ error: "HyperFrames está desligado" }, 503);
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const corpo = (await request.json().catch(() => ({}))) as { mood?: unknown; seconds?: unknown };
  const clima = String(corpo.mood || "calmo").trim().toLowerCase();
  const consulta = CLIMAS[clima] || CLIMAS.calmo;
  const alvo = Math.min(60, Math.max(2, Number(corpo.seconds) || 10));

  let resultados: OpenverseAudio[];
  try {
    resultados = await buscar(consulta);
  } catch (e) {
    return json({ error: `Não consegui buscar trilha agora: ${e instanceof Error ? e.message : "erro"}` }, 502);
  }

  const candidatas = resultados
    .filter((f) => f.mature !== true)
    .filter((f) => f.license === "cc0" || f.license === "pdm")
    .filter((f) => !!mediaSegura(f.url))
    .filter((f) => !f.filesize || f.filesize <= MAX_BYTES)
    .sort((a, b) => pontuar(b, alvo) - pontuar(a, alvo));

  const escolhida = candidatas[0];
  const origem = escolhida ? mediaSegura(escolhida.url) : null;
  if (!escolhida || !origem) {
    return json({ error: `Não encontrei trilha CC0 ou de domínio público para o clima "${clima}".` }, 404);
  }

  // A faixa passa a morar no nosso bucket. Link de terceiro que expira depois
  // de o projeto estar salvo transforma um vídeo pronto em erro no render.
  let url = origem;
  let stored = false;
  if (env.PMIA_MEDIA) {
    try {
      const copia = await withTimeout(
        copyToBucket(env.PMIA_MEDIA, origem, new URL(request.url).origin),
        COPIA_TIMEOUT_MS,
        "A cópia da trilha",
      );
      url = copia.url;
      stored = true;
    } catch {
      // Continua utilizável pela URL aberta; a cópia é proteção, não requisito.
    }
  }

  const track: MusicTrack = {
    url,
    sourceUrl: origem,
    sourcePage: mediaSegura(escolhida.foreign_landing_url) || undefined,
    title: escolhida.title || "Trilha sem título",
    creator: escolhida.creator,
    license: String(escolhida.license || "cc0").toUpperCase(),
    licenseUrl: mediaSegura(escolhida.license_url) || undefined,
    seconds: Math.round((Number(escolhida.duration) || 0) / 1000),
    stored,
  };

  return json({ track, mood: clima, provider: "openverse", paidCreditsRequired: false });
};
