// Economia de crédito nas APIs de busca (Jina, Firecrawl, Tavily, Exa).
//
// POR QUE ISTO EXISTE:
//
// As cinco chaves do dono ficaram sem crédito. Duas coisas gastavam à toa:
//
// 1. A MESMA pesquisa repetida. A automação do Content Studio pesquisa sempre
//    a mesma frase (nicho + palavras-chave) e, quando falhava, repetia a cada
//    5 minutos. Resultado de busca não muda em minutos: guardar por uma hora
//    devolve a mesma resposta sem gastar nada.
// 2. API SEM CRÉDITO continuando no rodízio. O modo automático tenta uma API
//    atrás da outra; uma chave zerada respondia erro de novo a cada pesquisa,
//    e o rodízio seguia para a próxima — gastando as que ainda tinham saldo.
//    Uma API que responde "sem crédito"/"chave inválida"/"limite" sai do
//    rodízio automático por 24 horas.
//
// A escolha manual de uma API na Central de Scraping não passa por aqui: se a
// pessoa pediu aquela, é aquela que é chamada.

import type { KVNamespace } from "./kvStore";
import {
  PROVIDERS,
  extractAuto,
  searchAuto,
  type Provider,
  type ScrapeKeys,
  type ScrapeResult,
  type SearchResultItem,
  type SearchTopic,
} from "./scraping";

export const BLOQUEIOS_KEY = "scraping:bloqueios:v1";
export const CACHE_PREFIX = "scraping:cache:v1:";
export const CACHE_SEGUNDOS = 60 * 60;
export const BLOQUEIO_MS = 24 * 60 * 60 * 1000;

type Bloqueios = Partial<Record<Provider, { ate: string; motivo: string }>>;

/** Erro que não se resolve tentando de novo: falta de crédito, chave ruim ou limite. */
export function erroDeCredito(erro: unknown): boolean {
  const texto = erro instanceof Error ? erro.message : String(erro);
  return /\b(401|402|403|429)\b|credits?\b|cr[eé]ditos?\b|quota|insufficient|payment required|billing|rate.?limit|usage limit|limit (reached|exceeded)|exceeded your|unauthori[sz]ed|invalid api key|api key (is )?(invalid|expired|missing)/i.test(
    texto,
  );
}

/** Limite de velocidade (429) passa logo: 1 h. Sem crédito ou chave ruim: 24 h. */
export function duracaoDoBloqueio(erro: unknown): number {
  const texto = erro instanceof Error ? erro.message : String(erro);
  return /\b429\b|rate.?limit/i.test(texto) && !/credits?\b|cr[eé]ditos?\b|quota|payment|billing/i.test(texto)
    ? 60 * 60 * 1000
    : BLOQUEIO_MS;
}

export async function lerBloqueios(kv: KVNamespace | undefined, agora = new Date()): Promise<Bloqueios> {
  if (!kv) return {};
  try {
    const bruto = JSON.parse((await kv.get(BLOQUEIOS_KEY)) || "{}") as Bloqueios;
    const ativos: Bloqueios = {};
    for (const p of PROVIDERS) {
      const b = bruto[p];
      if (b && new Date(b.ate).getTime() > agora.getTime()) ativos[p] = b;
    }
    return ativos;
  } catch {
    return {};
  }
}

async function bloquear(kv: KVNamespace | undefined, provider: Provider, erro: unknown, agora: Date): Promise<void> {
  if (!kv) return;
  const atuais = await lerBloqueios(kv, agora);
  atuais[provider] = {
    ate: new Date(agora.getTime() + duracaoDoBloqueio(erro)).toISOString(),
    motivo: (erro instanceof Error ? erro.message : String(erro)).slice(0, 200),
  };
  await kv.put(BLOQUEIOS_KEY, JSON.stringify(atuais));
}

/** As chaves sem as APIs bloqueadas — o rodízio automático nem tenta as sem crédito. */
export function chavesDisponiveis(keys: ScrapeKeys, bloqueios: Bloqueios): ScrapeKeys {
  const saida: ScrapeKeys = { ...keys };
  for (const p of PROVIDERS) if (bloqueios[p]) delete saida[p];
  return saida;
}

async function chaveDoCache(query: string, topic: SearchTopic): Promise<string> {
  const normal = `${topic}|${query.trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ")}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normal));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return CACHE_PREFIX + hex.slice(0, 40);
}

/**
 * Pesquisa no modo automático com cache de 1 hora e rodízio sem as APIs
 * bloqueadas. Uma API que falha por crédito entra no bloqueio de 24 h.
 */
export async function pesquisarEconomizando(
  kv: KVNamespace | undefined,
  query: string,
  keys: ScrapeKeys,
  topic: SearchTopic = "web",
  agora = new Date(),
): Promise<{ results: SearchResultItem[]; fromCache: boolean }> {
  const chave = await chaveDoCache(query, topic);
  const guardado = kv ? await kv.get(chave) : null;
  if (guardado) {
    try {
      return { results: JSON.parse(guardado) as SearchResultItem[], fromCache: true };
    } catch {
      // cache corrompido: segue para a pesquisa
    }
  }
  const bloqueios = await lerBloqueios(kv, agora);
  const disponiveis = chavesDisponiveis(keys, bloqueios);
  if (!PROVIDERS.some((p) => disponiveis[p])) {
    const nomes = Object.keys(bloqueios).join(", ");
    throw new Error(
      nomes
        ? `Todas as APIs de busca configuradas estão sem crédito ou bloqueadas (${nomes}). Elas voltam ao rodízio em até 24 h, ou recarregue os créditos.`
        : "Nenhum provedor de busca configurado. Adicione ao menos uma chave (Jina, Firecrawl, Tavily ou Exa) em Configurações.",
    );
  }
  const falhas: Array<{ provider: Provider; erro: unknown }> = [];
  const results = await searchAuto(query, disponiveis, topic, (provider, erro) => falhas.push({ provider, erro }));
  for (const f of falhas) if (erroDeCredito(f.erro)) await bloquear(kv, f.provider, f.erro, agora);
  if (kv) await kv.put(chave, JSON.stringify(results), { expirationTtl: CACHE_SEGUNDOS });
  return { results, fromCache: false };
}

/** Extração no modo automático, pulando as APIs bloqueadas (Jina sem chave continua valendo). */
export async function extrairEconomizando(
  kv: KVNamespace | undefined,
  url: string,
  keys: ScrapeKeys,
  agora = new Date(),
): Promise<ScrapeResult> {
  const disponiveis = chavesDisponiveis(keys, await lerBloqueios(kv, agora));
  const falhas: Array<{ provider: Provider; erro: unknown }> = [];
  try {
    return await extractAuto(url, disponiveis, (provider, erro) => falhas.push({ provider, erro }));
  } finally {
    for (const f of falhas) if (erroDeCredito(f.erro) && f.provider !== "jina") await bloquear(kv, f.provider, f.erro, agora);
  }
}
