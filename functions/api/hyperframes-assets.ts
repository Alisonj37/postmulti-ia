import { hyperframesEnabled } from "../../cf-shared/hyperframes";
import { mediaSegura } from "../../cf-shared/hyperframesTemplates";
import { copyToBucket, type R2Bucket } from "../../cf-shared/mediaStore";
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { fetchWithTimeout, withTimeout } from "../../cf-shared/timeout";
import { translateSceneQueries } from "../../cf-shared/hyperframesQueries";

interface KvNamespace {
  get(key: string): Promise<string | null>;
}

interface Env extends AcessoEnv {
  HYPERFRAMES_ENABLED?: string;
  PMIA_MEDIA?: R2Bucket;
}

/**
 * As chaves de IA moram todas sob "api_keys"; sem elas a tradução é pulada.
 *
 * Recebe o KV JÁ NO ESCOPO DA CONTA, e não o `env`: buscar a chave direto do
 * env leria a do dono para qualquer cliente.
 */
async function chavesDeIa(kv: KvNamespace | undefined): Promise<{ openrouter: string | null; openai: string | null }> {
  const vazio = { openrouter: null, openai: null };
  if (!kv) return vazio;
  try {
    const blob = await kv.get("api_keys");
    if (!blob) return vazio;
    const map = JSON.parse(blob) as Record<string, string>;
    return { openrouter: map.openrouter || null, openai: map.openai || null };
  } catch {
    return vazio;
  }
}

interface OpenverseImage {
  id?: string;
  title?: string;
  url?: string;
  thumbnail?: string;
  foreign_landing_url?: string;
  creator?: string;
  license?: string;
  license_url?: string;
  width?: number;
  height?: number;
  filesize?: number;
  mature?: boolean;
  tags?: Array<{ name?: string }>;
}

interface SceneAsset {
  query: string;
  url: string;
  sourceUrl: string;
  sourcePage?: string;
  title?: string;
  creator?: string;
  license: string;
  licenseUrl?: string;
  width?: number;
  height?: number;
  stored: boolean;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

// PRAZOS. Esta rota faz até vinte chamadas a terceiros em sequência (duas
// buscas por cena, mais a cópia da foto). Sem prazo, uma única delas pendurada
// segura a tela do Studio para sempre — foi assim que o agente Max travava
// antes de existir cf-shared/timeout.
const BUSCA_TIMEOUT_MS = 15_000;
const COPIA_TIMEOUT_MS = 30_000;

// Orçamento do pedido inteiro. Estourado, as cenas restantes voltam vazias em
// vez de a tela ficar esperando: meia lista com aviso é melhor que uma
// requisição que nunca responde.
const ORCAMENTO_MS = 50_000;

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

function orientationScore(image: OpenverseImage, targetRatio: number): number {
  const width = Number(image.width || 0);
  const height = Number(image.height || 0);
  if (!width || !height) return 0;
  const ratio = width / height;
  const ratioScore = Math.max(0, 5 - Math.abs(Math.log(ratio / targetRatio)) * 5);
  const resolutionScore = Math.min(5, (width * height) / 2_000_000);
  return ratioScore + resolutionScore;
}

function relevanceScore(image: OpenverseImage, query: string): number {
  const haystack = `${image.title || ""} ${(image.tags || []).map((tag) => tag.name || "").join(" ")}`.toLowerCase();
  const tokens = query.toLowerCase().split(/\s+/).filter((token) => token.length > 2);
  return tokens.reduce((score, token) => score + (haystack.includes(token) ? 2.5 : 0), 0);
}

async function openverseResults(query: string, stockOnly: boolean): Promise<OpenverseImage[]> {
  const params = new URLSearchParams({
    q: query,
    license: stockOnly ? "cc0" : "cc0,pdm",
    categories: "photograph",
    mature: "false",
    page_size: "20",
    ...(stockOnly ? { source: "stocksnap" } : { excluded_source: "wikimedia" }),
  });
  const response = await fetchWithTimeout(
    `https://api.openverse.org/v1/images/?${params}`,
    { headers: { Accept: "application/json" } },
    BUSCA_TIMEOUT_MS,
  );
  if (!response.ok) throw new Error(`Openverse respondeu ${response.status}`);
  const payload = (await response.json()) as { results?: OpenverseImage[] };
  return payload.results || [];
}

/** Descarta o que não serve e ordena o resto por tema e proporção. */
function usaveis(results: OpenverseImage[], query: string, targetRatio: number, used: Set<string>): OpenverseImage[] {
  return results
    .filter((image) => image.mature !== true)
    .filter((image) => image.license === "cc0" || image.license === "pdm")
    .filter((image) => !!mediaSegura(image.url || image.thumbnail))
    .filter((image) => !used.has(image.id || image.url || ""))
    .filter((image) => !image.filesize || image.filesize <= 20 * 1024 * 1024)
    .sort(
      (a, b) =>
        relevanceScore(b, query) + orientationScore(b, targetRatio) -
        (relevanceScore(a, query) + orientationScore(a, targetRatio)),
    );
}

async function searchOne(query: string, targetRatio: number, used: Set<string>): Promise<OpenverseImage | null> {
  // StockSnap oferece fotografia editorial consistente. Só quando ele não tem
  // resultado suficiente abrimos para outras fontes, excluindo Wikimedia para
  // evitar pinturas, scans e cartazes que combinam por metadados mas não pelo tema.
  //
  // A CONDIÇÃO OLHA OS CANDIDATOS QUE SOBRAM, e não a lista crua: vinte fotos
  // que caem todas na licença ou na proteção de endereço davam lista cheia e
  // zero imagem — e a busca ampla, que resolveria, nunca chegava a acontecer.
  let candidates = usaveis(await openverseResults(query, true), query, targetRatio, used);
  if (candidates.length === 0) {
    candidates = usaveis(await openverseResults(query, false), query, targetRatio, used);
  }
  const chosen = candidates[0] || null;
  if (chosen) used.add(chosen.id || chosen.url || "");
  return chosen;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  if (!hyperframesEnabled(env.HYPERFRAMES_ENABLED)) return json({ error: "HyperFrames está desligado" }, 503);
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // As mídias buscadas vão para o acervo do cliente.
  const kv = kvDoPedido(env, identidade);

  const body = (await request.json().catch(() => ({}))) as {
    queries?: unknown;
    sceneTexts?: unknown;
    topic?: unknown;
    width?: unknown;
    height?: unknown;
  };
  const recebidas = Array.isArray(body.queries)
    ? body.queries.map((q) => String(q || "").trim().slice(0, 180)).filter(Boolean).slice(0, 10)
    : [];
  if (recebidas.length === 0) return json({ error: "Informe ao menos uma busca de cena." }, 400);

  // O TEXTO DAS CENAS MANDA MAIS QUE A BUSCA JÁ PRONTA.
  //
  // O que chega em `queries` é o corte determinístico feito no navegador, que
  // sai em português quando o assunto não está no dicionário fixo — e busca em
  // português num acervo indexado em inglês volta vazia. Quando o texto das
  // cenas vem junto, o modelo barato converte tudo numa chamada só. Falhou,
  // seguimos com o que veio: pior, mas nada quebra.
  const sceneTexts = Array.isArray(body.sceneTexts)
    ? body.sceneTexts.map((t) => String(t || "").trim()).slice(0, recebidas.length)
    : [];
  const topic = String(body.topic || "").trim();

  let queries = recebidas;
  let traduzidas = false;
  if (sceneTexts.filter(Boolean).length === recebidas.length && recebidas.length > 0) {
    const melhores = await translateSceneQueries(await chavesDeIa(kv), topic || sceneTexts[0], sceneTexts);
    if (melhores) {
      queries = melhores;
      traduzidas = true;
    }
  }

  const width = Math.max(2, Number(body.width) || 1080);
  const height = Math.max(2, Number(body.height) || 1920);
  const targetRatio = width / height;
  const used = new Set<string>();
  const found: Array<{ query: string; image: OpenverseImage | null }> = [];
  const comeco = Date.now();
  const dentroDoOrcamento = () => Date.now() - comeco < ORCAMENTO_MS;

  // Sequencial para a deduplicação ser determinística e para não atingir o
  // limite anônimo do Openverse com uma rajada de dez consultas.
  for (const query of queries) {
    if (!dentroDoOrcamento()) {
      found.push({ query, image: null });
      continue;
    }
    try {
      found.push({ query, image: await searchOne(query, targetRatio, used) });
    } catch {
      found.push({ query, image: null });
    }
  }

  const origin = new URL(request.url).origin;
  const assets: Array<SceneAsset | null> = [];
  for (const { query, image } of found) {
    const sourceUrl = mediaSegura(image?.url || image?.thumbnail);
    if (!image || !sourceUrl) {
      assets.push(null);
      continue;
    }

    let finalUrl = sourceUrl;
    let stored = false;
    if (env.PMIA_MEDIA && dentroDoOrcamento()) {
      try {
        const copy = await withTimeout(
          copyToBucket(env.PMIA_MEDIA, sourceUrl, origin),
          COPIA_TIMEOUT_MS,
          `A cópia da foto de "${query}"`,
        );
        finalUrl = copy.url;
        stored = true;
      } catch {
        // A imagem continua utilizável pela URL aberta; a cópia no R2 é uma
        // proteção contra link expirado, não motivo para perder toda a cena.
      }
    }

    assets.push({
      query,
      url: finalUrl,
      sourceUrl,
      sourcePage: mediaSegura(image.foreign_landing_url) || undefined,
      title: image.title,
      creator: image.creator,
      license: String(image.license || "cc0").toUpperCase(),
      licenseUrl: mediaSegura(image.license_url) || undefined,
      width: image.width,
      height: image.height,
      stored,
    });
  }

  return json({ assets, queries, traduzidas, provider: "openverse", paidCreditsRequired: false });
};
