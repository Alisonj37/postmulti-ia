export interface ArticleRevisionDraft {
  title: string;
  excerpt: string;
  bodyHtml: string;
  metaTitle?: string;
  metaDescription?: string;
  focusKeyword?: string;
  canonicalUrl?: string;
}

export interface ArticleRevisionRecord {
  id: string;
  siteId: string;
  postId: number;
  reason: string;
  createdAt: string;
  original: {
    title: string;
    content: string;
    excerpt: string;
    status: string;
    categories: number[];
    tags: number[];
    featuredMediaId?: number;
    meta?: Record<string, string>;
  };
}

export const ARTICLE_REVISIONS_KEY = "content_studio:article_revisions:v1";

export function sanitizeArticleHtml(raw: string): string {
  let html = String(raw || "").trim().replace(/^```(?:html)?\s*/i, "").replace(/```\s*$/i, "").trim();
  html = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<script\b[^>]*\/?>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<style\b[^>]*\/?>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<svg\b[^>]*\/?>/gi, "")
    .replace(/<math\b[\s\S]*?<\/math>/gi, "")
    .replace(/<math\b[^>]*\/?>/gi, "")
    .replace(/<(?:object|embed|applet|base|meta|link|form|input|button|textarea|select)\b[\s\S]*?<\/(?:object|embed|applet|base|meta|link|form|button|textarea|select)>/gi, "")
    .replace(/<(?:object|embed|applet|base|meta|link|form|input|button|textarea|select)\b[^>]*\/?\s*>/gi, "")
    .replace(/(?:[\s/]+)on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(?:[\s/]+)srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      // eslint-disable-next-line no-control-regex -- Reject control characters before executable URL schemes.
      /(?:[\s/]+)(href|src|xlink:href|action|formaction)\s*=\s*(?:"[\s\x00-\x20]*(?:javascript|vbscript|data)\s*:[^"]*"|'[\s\x00-\x20]*(?:javascript|vbscript|data)\s*:[^']*'|[\s\x00-\x20]*(?:javascript|vbscript|data)\s*:[^\s>]*)/gi,
      "",
    );

  html = html.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, (iframe) => {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(iframe)?.[1] || "";
    return /^https:\/\/(?:www\.)?(?:youtube\.com|youtube-nocookie\.com)\/embed\/[A-Za-z0-9_-]{11}(?:[?&][^"'<>]*)?$/i.test(src)
      ? iframe
          .replace(/(?:[\s/]+)on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
          .replace(/(?:[\s/]+)srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      : "";
  });
  return html.trim();
}

function cleanField(value: unknown, max: number): string {
  return String(value || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function parseArticleRevision(raw: string, fallback: ArticleRevisionDraft): ArticleRevisionDraft {
  const text = String(raw || "").replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  let parsed: Record<string, unknown> | null = null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { parsed = JSON.parse(text.slice(start, end + 1)); } catch { parsed = null; }
  }

  if (parsed) {
    return {
      title: cleanField(parsed.title || parsed.titulo || fallback.title, 180),
      excerpt: cleanField(parsed.excerpt || parsed.resumo || fallback.excerpt, 500),
      bodyHtml: sanitizeArticleHtml(String(parsed.bodyHtml || parsed.corpoHtml || parsed.html || fallback.bodyHtml)),
      metaTitle: cleanField(parsed.metaTitle || parsed.meta_title || fallback.metaTitle, 60) || undefined,
      metaDescription: cleanField(parsed.metaDescription || parsed.meta_description || fallback.metaDescription, 155) || undefined,
      focusKeyword: cleanField(parsed.focusKeyword || parsed.palavraChave || fallback.focusKeyword, 180) || undefined,
      canonicalUrl: cleanField(parsed.canonicalUrl || parsed.canonical || fallback.canonicalUrl, 500) || undefined,
    };
  }

  const body = sanitizeArticleHtml(text);
  return { ...fallback, bodyHtml: body || fallback.bodyHtml };
}

export function buildRewritePrompt(input: ArticleRevisionDraft, instruction: string): string {
  return [
    "Você é um editor sênior de conteúdo SEO, GEO e AEO.",
    "Reescreva o artigo sem inventar fatos, testes pessoais, números, fontes ou experiência de uso.",
    "Mantenha URLs, links úteis, imagens e informações factuais existentes quando forem relevantes.",
    "Melhore resposta direta, hierarquia H2/H3, clareza, cobertura de entidades e intenção de busca.",
    instruction.trim() ? "Instrução específica: " + instruction.trim() : "",
    "Responda somente com JSON válido neste formato:",
    '{"title":"...","excerpt":"...","metaTitle":"...","metaDescription":"...","focusKeyword":"...","canonicalUrl":"...","bodyHtml":"<p>...</p>"}',
    "ARTIGO ATUAL:",
    "Título: " + input.title,
    "Resumo: " + input.excerpt,
    "HTML: " + input.bodyHtml.slice(0, 50000),
  ].filter(Boolean).join("\n");
}
