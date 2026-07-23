import { describe, it, expect } from "vitest";
import { normalizeUrl } from "../services/scrapingService";

describe("normalizeUrl", () => {
  it("leaves an already-complete https URL untouched", () => {
    expect(normalizeUrl("https://exemplo.com/artigo")).toBe("https://exemplo.com/artigo");
  });
  it("leaves an http URL untouched", () => {
    expect(normalizeUrl("http://exemplo.com")).toBe("http://exemplo.com");
  });
  it("prepends https:// to a bare domain", () => {
    expect(normalizeUrl("exemplo.com/artigo")).toBe("https://exemplo.com/artigo");
  });
  it("is case-insensitive about an existing scheme", () => {
    expect(normalizeUrl("HTTPS://exemplo.com")).toBe("HTTPS://exemplo.com");
  });
});
