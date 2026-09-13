export interface TechnicalSeoCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "block";
  detail: string;
}

function attr(html: string, tagPattern: string, name: string): string {
  const tag = new RegExp("<" + tagPattern + "\\b[^>]*>", "i").exec(html)?.[0] || "";
  return new RegExp("\\b" + name + "\\s*=\\s*[\"']([^\"']+)[\"']", "i").exec(tag)?.[1] || "";
}

export function inspectTechnicalSeoHtml(html: string): TechnicalSeoCheck[] {
  const source = String(html || "");
  const checks: TechnicalSeoCheck[] = [];
  const canonical = /<link\b[^>]*rel=["'][^"']*canonical[^"']*["'][^>]*>/i.exec(source)?.[0] || "";
  const canonicalUrl = /href=["']([^"']+)["']/i.exec(canonical)?.[1] || "";
  checks.push({ id: "canonical", label: "Canonical", status: canonicalUrl ? "pass" : "block", detail: canonicalUrl || "Tag canonical ausente." });

  const viewport = /<meta\b[^>]*name=["']viewport["'][^>]*>/i.test(source);
  checks.push({ id: "viewport", label: "Viewport", status: viewport ? "pass" : "block", detail: viewport ? "Viewport responsivo encontrado." : "Meta viewport ausente." });

  const ogTitle = attr(source, "meta", "content") && /<meta\b[^>]*property=["']og:title["']/i.test(source);
  const ogDescription = /<meta\b[^>]*property=["']og:description["'][^>]*content=["'][^"']+["']/i.test(source) || /<meta\b[^>]*content=["'][^"']+["'][^>]*property=["']og:description["']/i.test(source);
  const ogImage = /<meta\b[^>]*property=["']og:image["'][^>]*content=["']https:\/\//i.test(source) || /<meta\b[^>]*content=["']https:\/\/[^"']+["'][^>]*property=["']og:image["']/i.test(source);
  checks.push({ id: "open-graph", label: "Open Graph", status: ogTitle && ogDescription && ogImage ? "pass" : "warn", detail: ogTitle && ogDescription && ogImage ? "Título, descrição e imagem encontrados." : "Open Graph incompleto; confira título, descrição e imagem." });

  const jsonLd = (source.match(/<script\b[^>]*application\/ld\+json[^>]*>/gi) || []).length;
  checks.push({ id: "schema", label: "Schema JSON-LD", status: jsonLd ? "pass" : "warn", detail: jsonLd ? jsonLd + " bloco(s) JSON-LD encontrado(s)." : "Nenhum JSON-LD encontrado na página inicial." });

  const hreflang = (source.match(/<link\b[^>]*hreflang=["'][^"']+["'][^>]*>/gi) || []).length;
  checks.push({ id: "hreflang", label: "Hreflang", status: hreflang ? "pass" : "warn", detail: hreflang ? hreflang + " alternativa(s) de idioma." : "Nenhum hreflang; ignore se o site tiver apenas um idioma." });
  return checks;
}

export function robotsIssues(content: string): TechnicalSeoCheck[] {
  const source = String(content || "");
  const checks: TechnicalSeoCheck[] = [];
  const blocked = /^\s*disallow\s*:\s*\/\s*$/im.test(source) && /^\s*user-agent\s*:\s*\*\s*$/im.test(source);
  checks.push({ id: "robots-block", label: "Rastreamento", status: blocked ? "block" : "pass", detail: blocked ? "robots.txt parece bloquear o site inteiro." : "Nenhum bloqueio global foi encontrado." });
  const sitemap = /^\s*sitemap\s*:\s*https?:\/\//im.test(source);
  checks.push({ id: "robots-sitemap", label: "Sitemap no robots", status: sitemap ? "pass" : "warn", detail: sitemap ? "Sitemap declarado." : "Adicione a URL do sitemap ao robots.txt." });
  return checks;
}

export function buildLlmsTxt(input: { siteName: string; siteUrl: string; description?: string; articles?: { title: string; url: string }[] }): string {
  const lines = [
    "# " + input.siteName.trim(),
    "",
    "> " + (input.description?.trim() || "Conteúdo editorial publicado em " + input.siteUrl),
    "",
    "## Site",
    "- [Página inicial](" + input.siteUrl.replace(/\/+$/, "") + ")",
  ];
  const articles = (input.articles || []).filter((item) => item.title && /^https:\/\//i.test(item.url)).slice(0, 50);
  if (articles.length) {
    lines.push("", "## Conteúdos principais");
    articles.forEach((item) => lines.push("- [" + item.title.replace(/[\[\]]/g, "") + "](" + item.url + ")"));
  }
  return lines.join("\n").trim() + "\n";
}

export function sameSiteUrls(values: unknown[], baseUrl: string, max = 100): string[] {
  const host = new URL(baseUrl).hostname.toLowerCase().replace(/^www\./, "");
  const result: string[] = [];
  for (const value of values) {
    try {
      const url = new URL(String(value || "").trim());
      if (url.protocol !== "https:" || url.hostname.toLowerCase().replace(/^www\./, "") !== host) continue;
      if (!result.includes(url.toString())) result.push(url.toString());
      if (result.length >= max) break;
    } catch {
      // URL inválida é ignorada.
    }
  }
  return result;
}
