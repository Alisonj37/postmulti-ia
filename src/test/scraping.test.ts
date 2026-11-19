import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { extractUrl, searchQuery, extractAuto, searchAuto, type ScrapeKeys } from "../../cf-shared/scraping";

function jsonResponse(body: unknown, ok = true, status = ok ? 200 : 500): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("cf-shared/scraping", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn();
  });
  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("extractUrl('jina') works without a key (Reader has a keyless tier)", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      jsonResponse({ data: { title: "Hello", url: "https://x.com", content: "world" } })
    );
    const result = await extractUrl("jina", "https://x.com", {});
    expect(result).toEqual({ provider: "jina", title: "Hello", url: "https://x.com", content: "world" });
  });

  it("extractUrl throws a clear error when a required key is missing (Firecrawl)", async () => {
    await expect(extractUrl("firecrawl", "https://x.com", {})).rejects.toThrow(/Firecrawl/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("searchQuery('jina') requires a key even though extract doesn't", async () => {
    await expect(searchQuery("jina", "some query", {})).rejects.toThrow(/Jina/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("searchQuery('jina') works once a key is supplied", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      jsonResponse({ data: [{ title: "A", url: "https://a.com", content: "..." }] })
    );
    const results = await searchQuery("jina", "query", { jina: "jina-key" });
    expect(results).toEqual([{ title: "A", url: "https://a.com", content: "..." }]);
  });

  it("extractAuto falls back to the next configured provider when the first fails", async () => {
    const keys: ScrapeKeys = { firecrawl: "fc-key" };
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(jsonResponse({ message: "Per IP rate limit exceeded" }, false, 429)) // jina fails
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { markdown: "content", metadata: { title: "T" } } })
      ); // firecrawl succeeds
    const result = await extractAuto("https://x.com", keys);
    expect(result.provider).toBe("firecrawl");
    expect(result.content).toBe("content");
  });

  it("extractAuto surfaces the last error when every provider fails", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse({ message: "boom" }, false, 500));
    await expect(extractAuto("https://x.com", {})).rejects.toThrow();
  });

  it("searchAuto skips Jina entirely when it has no key (search requires one, unlike extract)", async () => {
    const keys: ScrapeKeys = { tavily: "tvly-key" };
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      jsonResponse({ results: [{ title: "A", url: "https://a.com", content: "..." }] })
    );
    const results = await searchAuto("query", keys);
    expect(results).toHaveLength(1);
    // Only one call made (Tavily) — Jina was skipped, not attempted and failed.
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls[0][0]).toContain("tavily.com");
  });

  it("searchAuto throws a helpful message when nothing is configured at all", async () => {
    await expect(searchAuto("query", {})).rejects.toThrow(/nenhum provedor/i);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  describe("search topic (Web / Notícias / Finanças)", () => {
    const keys: ScrapeKeys = { tavily: "tk", exa: "ek", firecrawl: "fk" };

    function bodyOfCall(n = 0) {
      return JSON.parse(((global.fetch as ReturnType<typeof vi.fn>).mock.calls[n][1] as RequestInit).body as string);
    }

    it("maps 'web' to Tavily's own name for an unfiltered search", async () => {
      (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse({ results: [] }));
      await searchQuery("tavily", "marketing", keys, "web");
      expect(bodyOfCall()).toMatchObject({ query: "marketing", topic: "general" });
    });

    it("passes news/finance straight through to Tavily", async () => {
      (global.fetch as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce(jsonResponse({ results: [] }))
        .mockResolvedValueOnce(jsonResponse({ results: [] }));
      await searchQuery("tavily", "q", keys, "news");
      await searchQuery("tavily", "q", keys, "finance");
      expect(bodyOfCall(0).topic).toBe("news");
      expect(bodyOfCall(1).topic).toBe("finance");
    });

    it("uses Exa's category vocabulary, and omits it entirely for web", async () => {
      (global.fetch as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce(jsonResponse({ results: [] }))
        .mockResolvedValueOnce(jsonResponse({ results: [] }));
      await searchQuery("exa", "q", keys, "finance");
      await searchQuery("exa", "q", keys, "web");
      expect(bodyOfCall(0).category).toBe("financial report");
      expect(bodyOfCall(1)).not.toHaveProperty("category");
    });

    it("folds the intent into the query for providers that can't filter (Firecrawl)", async () => {
      (global.fetch as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce(jsonResponse({ success: true, data: [] }))
        .mockResolvedValueOnce(jsonResponse({ success: true, data: [] }));
      await searchQuery("firecrawl", "bitcoin", keys, "finance");
      await searchQuery("firecrawl", "bitcoin", keys, "web");
      expect(bodyOfCall(0).query).toContain("bitcoin");
      expect(bodyOfCall(0).query).not.toBe("bitcoin"); // hint appended
      expect(bodyOfCall(1).query).toBe("bitcoin"); // web adds nothing
    });

    it("defaults to web when no topic is given", async () => {
      (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse({ results: [] }));
      await searchQuery("tavily", "q", keys);
      expect(bodyOfCall().topic).toBe("general");
    });
  });

  it("não quebra com SyntaxError quando o provedor responde HTML em vez de JSON (502/403)", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response("<html><body><h1>502 Bad Gateway</h1></body></html>", {
        status: 502,
        headers: { "Content-Type": "text/html" },
      })
    );
    await expect(extractUrl("jina", "https://x.com", {})).rejects.toThrow(/Jina AI erro 502.*502 Bad Gateway/);
  });

  it("recusa busca vazia antes de gastar chamada na API", async () => {
    await expect(searchQuery("tavily", "   ", { tavily: "tk" })).rejects.toThrow(/palavra-chave/i);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
