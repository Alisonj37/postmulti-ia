// Frontend client for the Central de Scraping (/api/scrape) — extracts clean
// content from a URL, or searches the web, via Jina AI, Firecrawl, Tavily or
// Exa. Keys are read from Settings (synced via apiKeyService) and sent to the
// server per-call, same pattern used by image/video generation.
import { apiFetch } from "@/lib/apiClient";
import { getAllApiKeys, syncApiKeysFromServer } from "./apiKeyService";

export type ScrapeProvider = "auto" | "jina" | "firecrawl" | "tavily" | "exa";

export interface ScrapeResult {
  provider: string;
  title?: string;
  url: string;
  content: string;
}

export interface SearchResultItem {
  title?: string;
  url: string;
  content: string;
}

interface ScrapeKeys {
  jina?: string;
  tavily?: string;
  firecrawl?: string;
  exa?: string;
}

async function gatherKeys(): Promise<ScrapeKeys> {
  await syncApiKeysFromServer();
  const configured = getAllApiKeys();
  return {
    jina: configured.jina ? "configured" : undefined,
    tavily: configured.tavily ? "configured" : undefined,
    firecrawl: configured.firecrawl ? "configured" : undefined,
    exa: configured.exa ? "configured" : undefined,
  };
}

/**
 * Which providers currently have a key configured. Note: Jina AI's *extract*
 * (Reader) works without a key — just rate-limited harder — but its
 * *search* endpoint always requires one, unlike the others which need a key
 * for both modes. Callers should treat "jina" as always-usable for extract
 * regardless of this flag.
 */
export async function configuredProviders(): Promise<Record<Exclude<ScrapeProvider, "auto">, boolean>> {
  const keys = await gatherKeys();
  return { jina: !!keys.jina, firecrawl: !!keys.firecrawl, tavily: !!keys.tavily, exa: !!keys.exa };
}

export type SearchTopic = "web" | "news" | "finance";

async function callScrape<T>(mode: "extract" | "search", provider: ScrapeProvider, target: string, topic?: SearchTopic): Promise<T> {
  const res = await apiFetch("/api/scrape", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, provider: provider === "auto" ? undefined : provider, target, topic }),
  });
  const raw = await res.text();
  let data: { error?: string } & Record<string, unknown> = {};
  if (raw.trim()) {
    try {
      data = JSON.parse(raw) as { error?: string } & Record<string, unknown>;
    } catch {
      if (!res.ok) throw new Error(`Erro ${res.status} ao consultar o servidor de scraping`);
      throw new Error("Resposta inválida do servidor de scraping");
    }
  }
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data as T;
}

/** Prepend https:// when the user pastes a bare domain (e.g. "example.com/post"). */
export function normalizeUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

export async function extractFromUrl(url: string, provider: ScrapeProvider = "auto"): Promise<ScrapeResult> {
  const data = await callScrape<{ result: ScrapeResult }>("extract", provider, normalizeUrl(url));
  return data.result;
}

export async function searchWeb(
  query: string,
  provider: ScrapeProvider = "auto",
  topic: SearchTopic = "web"
): Promise<SearchResultItem[]> {
  const data = await callScrape<{ results: SearchResultItem[] }>("search", provider, query, topic);
  return data.results;
}
