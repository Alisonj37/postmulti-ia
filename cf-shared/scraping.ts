// Shared "Central de Scraping" logic — extract clean content from a URL, or
// search the web — via Jina AI, Firecrawl, Tavily or Exa. Used by both
// functions/api/scrape.ts (keys passed from the client) and the MCP tools in
// _middleware.ts (keys read from the server-side KV store).

import { fetchWithTimeout } from "./timeout";
import { publicHttpUrl } from "./mediaStore";
export interface ScrapeKeys {
  jina?: string;
  tavily?: string;
  firecrawl?: string;
  exa?: string;
}

export interface ScrapeResult {
  provider: string;
  title?: string;
  url: string;
  content: string;
}

/** Search focus, mirroring the three modes offered in the app's Central de Scraping. */
export type SearchTopic = "web" | "news" | "finance";

/**
 * Tavily and Exa can filter by topic natively; Jina and Firecrawl can't, so
 * for those the intent is folded into the query itself. That's weaker than a
 * real filter, but better than silently ignoring the mode the user picked.
 */
const TOPIC_QUERY_HINT: Record<SearchTopic, string> = {
  web: "",
  news: "últimas notícias",
  finance: "cotação mercado financeiro dados",
};

function applyTopicHint(query: string, topic: SearchTopic): string {
  const hint = TOPIC_QUERY_HINT[topic];
  return hint ? `${query} ${hint}` : query;
}

export interface SearchResultItem {
  title?: string;
  url: string;
  content: string;
}

export const PROVIDERS = ["jina", "firecrawl", "tavily", "exa"] as const;
export type Provider = (typeof PROVIDERS)[number];

function requireKey(keys: ScrapeKeys, provider: Provider, label: string): string {
  const key = keys[provider]?.trim();
  if (!key) throw new Error(`Configure a chave do ${label} em Configurações`);
  return key;
}

async function parseJsonSafe<T>(res: Response, providerLabel: string): Promise<T> {
  const raw = await res.text();
  if (!raw.trim()) {
    if (!res.ok) throw new Error(`${providerLabel} erro ${res.status}`);
    return {} as T;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    const clean = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
    throw new Error(`${providerLabel} erro ${res.status}${clean ? `: ${clean}` : ""}`);
  }
}

// ---- Jina AI ----
// r.jina.ai (Reader/extract): works without a key, just rate-limited harder
// (~20 requests/min per IP vs 500 with a free key).
// s.jina.ai (Search): unlike Reader, Jina's Search endpoint always requires
// an API key (even the free tier) — there is no keyless path for search.

async function extractJina(url: string, key?: string): Promise<ScrapeResult> {
  const res = await fetchWithTimeout(`https://r.jina.ai/${url}`, {
    headers: { Accept: "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
  });
  if (res.status === 429) {
    throw new Error(
      key
        ? "429: Limite de uso do Jina AI atingido. Tente novamente em instantes."
        : "429: Limite gratuito do Jina AI atingido (sem chave, o limite é baixo — ~20 req/min). Adicione uma chave gratuita do Jina em Configurações para um limite bem maior, ou tente de novo em instantes."
    );
  }
  const data = await parseJsonSafe<{
    code?: number;
    data?: { title?: string; url?: string; content?: string };
    message?: string;
  }>(res, "Jina AI");
  if (!res.ok || (data.code && data.code >= 400)) {
    throw new Error(data.message || `Jina AI erro ${data.code || res.status}`);
  }
  const d = data.data || {};
  return { provider: "jina", title: d.title, url: d.url || url, content: d.content || "" };
}

async function searchJina(query: string, key: string, topic: SearchTopic): Promise<SearchResultItem[]> {
  query = applyTopicHint(query, topic);
  const res = await fetchWithTimeout(`https://s.jina.ai/${encodeURIComponent(query)}`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${key}` },
  });
  const data = await parseJsonSafe<{
    data?: { title?: string; url: string; content?: string; description?: string }[];
    message?: string;
  }>(res, "Jina AI");
  if (!res.ok) throw new Error(data.message || `Jina AI erro ${res.status}`);
  return (data.data || []).map((it) => ({ title: it.title, url: it.url, content: it.content || it.description || "" }));
}

// ---- Firecrawl ----

async function extractFirecrawl(url: string, key: string): Promise<ScrapeResult> {
  const res = await fetchWithTimeout("https://api.firecrawl.dev/v1/scrape", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url, formats: ["markdown"] }),
  });
  const data = await parseJsonSafe<{
    success?: boolean;
    error?: string;
    data?: { markdown?: string; metadata?: { title?: string } };
  }>(res, "Firecrawl");
  if (!res.ok || !data.success) throw new Error(data.error || `Firecrawl erro ${res.status}`);
  return { provider: "firecrawl", title: data.data?.metadata?.title, url, content: data.data?.markdown || "" };
}

async function searchFirecrawl(query: string, key: string, topic: SearchTopic): Promise<SearchResultItem[]> {
  query = applyTopicHint(query, topic);
  const res = await fetchWithTimeout("https://api.firecrawl.dev/v1/search", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    // limit 5: a busca do Firecrawl cobra por página baixada; 5 fontes bastam
    // para embasar um artigo e custam metade do padrão.
    body: JSON.stringify({ query, limit: 5, scrapeOptions: { formats: ["markdown"] } }),
  });
  const data = await parseJsonSafe<{
    success?: boolean;
    error?: string;
    data?: { title?: string; url: string; markdown?: string; description?: string }[];
  }>(res, "Firecrawl");
  if (!res.ok || !data.success) throw new Error(data.error || `Firecrawl erro ${res.status}`);
  return (data.data || []).map((it) => ({ title: it.title, url: it.url, content: it.markdown || it.description || "" }));
}

// ---- Tavily ----

async function extractTavily(url: string, key: string): Promise<ScrapeResult> {
  const res = await fetchWithTimeout("https://api.tavily.com/extract", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: key, urls: [url] }),
  });
  const data = await parseJsonSafe<{ error?: string; detail?: string; results?: { url: string; raw_content?: string }[] }>(
    res,
    "Tavily"
  );
  if (!res.ok) throw new Error(data.error || data.detail || `Tavily erro ${res.status}`);
  const result = (data.results || [])[0];
  if (!result) throw new Error("Tavily não conseguiu extrair essa URL");
  return { provider: "tavily", url, content: result.raw_content || "" };
}

async function searchTavily(query: string, key: string, topic: SearchTopic): Promise<SearchResultItem[]> {
  const res = await fetchWithTimeout("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // Tavily filters natively; "general" is its name for an unfiltered search.
    body: JSON.stringify({ api_key: key, query, topic: topic === "web" ? "general" : topic }),
  });
  const data = await parseJsonSafe<{
    error?: string;
    detail?: string;
    results?: { title?: string; url: string; content?: string }[];
  }>(res, "Tavily");
  if (!res.ok) throw new Error(data.error || data.detail || `Tavily erro ${res.status}`);
  return (data.results || []).map((it) => ({ title: it.title, url: it.url, content: it.content || "" }));
}

// ---- Exa ----

async function extractExa(url: string, key: string): Promise<ScrapeResult> {
  const res = await fetchWithTimeout("https://api.exa.ai/contents", {
    method: "POST",
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ urls: [url], text: true }),
  });
  const data = await parseJsonSafe<{ error?: string; results?: { title?: string; url: string; text?: string }[] }>(
    res,
    "Exa"
  );
  if (!res.ok) throw new Error(data.error || `Exa erro ${res.status}`);
  const result = (data.results || [])[0];
  if (!result) throw new Error("Exa não conseguiu extrair essa URL");
  return { provider: "exa", title: result.title, url, content: result.text || "" };
}

/** Exa's own category vocabulary; "web" means no category filter at all. */
const EXA_CATEGORY: Record<SearchTopic, string | undefined> = {
  web: undefined,
  news: "news",
  finance: "financial report",
};

async function searchExa(query: string, key: string, topic: SearchTopic): Promise<SearchResultItem[]> {
  const category = EXA_CATEGORY[topic];
  const res = await fetchWithTimeout("https://api.exa.ai/search", {
    method: "POST",
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ query, numResults: 5, contents: { text: true }, ...(category ? { category } : {}) }),
  });
  const data = await parseJsonSafe<{ error?: string; results?: { title?: string; url: string; text?: string }[] }>(
    res,
    "Exa"
  );
  if (!res.ok) throw new Error(data.error || `Exa erro ${res.status}`);
  return (data.results || []).map((it) => ({ title: it.title, url: it.url, content: it.text || "" }));
}

// ---- Dispatch ----

function validatePublicUrl(url: string): string {
  const safeUrl = publicHttpUrl(url);
  if (!safeUrl) {
    throw new Error("URL inválida ou bloqueada: informe um endereço HTTP/HTTPS público.");
  }
  return safeUrl.toString();
}

function validateSearchQuery(query: string): string {
  const clean = query.trim();
  if (!clean) {
    throw new Error("Digite uma palavra-chave ou pergunta para pesquisar.");
  }
  return clean;
}

export async function extractUrl(provider: Provider, url: string, keys: ScrapeKeys): Promise<ScrapeResult> {
  const targetUrl = validatePublicUrl(url);
  switch (provider) {
    case "jina":
      return extractJina(targetUrl, keys.jina);
    case "firecrawl":
      return extractFirecrawl(targetUrl, requireKey(keys, "firecrawl", "Firecrawl"));
    case "tavily":
      return extractTavily(targetUrl, requireKey(keys, "tavily", "Tavily"));
    case "exa":
      return extractExa(targetUrl, requireKey(keys, "exa", "Exa"));
  }
}

export async function searchQuery(
  provider: Provider,
  query: string,
  keys: ScrapeKeys,
  topic: SearchTopic = "web"
): Promise<SearchResultItem[]> {
  const cleanQuery = validateSearchQuery(query);
  switch (provider) {
    case "jina":
      // Unlike Jina's Reader (extract), Search always requires a key.
      return searchJina(cleanQuery, requireKey(keys, "jina", "Jina AI (a pesquisa exige chave, diferente da extração de URL)"), topic);
    case "firecrawl":
      return searchFirecrawl(cleanQuery, requireKey(keys, "firecrawl", "Firecrawl"), topic);
    case "tavily":
      return searchTavily(cleanQuery, requireKey(keys, "tavily", "Tavily"), topic);
    case "exa":
      return searchExa(cleanQuery, requireKey(keys, "exa", "Exa"), topic);
  }
}

/** Try providers in order (skipping ones without a configured key) until one succeeds. Jina always has a turn since it works keyless. */
export async function extractAuto(
  url: string,
  keys: ScrapeKeys,
  aoFalhar?: (provider: Provider, erro: unknown) => void,
): Promise<ScrapeResult> {
  const targetUrl = validatePublicUrl(url);
  let lastErr: unknown;
  for (const p of PROVIDERS) {
    if (p !== "jina" && !keys[p]) continue;
    try {
      return await extractUrl(p, targetUrl, keys);
    } catch (e) {
      lastErr = e;
      aoFalhar?.(p, e);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Nenhum provedor de scraping disponível");
}

export async function searchAuto(
  query: string,
  keys: ScrapeKeys,
  topic: SearchTopic = "web",
  aoFalhar?: (provider: Provider, erro: unknown) => void,
): Promise<SearchResultItem[]> {
  const cleanQuery = validateSearchQuery(query);
  let lastErr: unknown;
  for (const p of PROVIDERS) {
    // Unlike extract, Jina's Search endpoint always requires a key too — skip it here instead of a doomed request.
    if (!keys[p]) continue;
    try {
      return await searchQuery(p, cleanQuery, keys, topic);
    } catch (e) {
      lastErr = e;
      aoFalhar?.(p, e);
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error("Nenhum provedor de busca configurado. Adicione ao menos uma chave (Jina, Firecrawl, Tavily ou Exa) em Configurações — a pesquisa exige chave em todos eles.");
}
