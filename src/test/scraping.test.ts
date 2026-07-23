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
});
