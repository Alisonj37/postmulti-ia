export const EDITORIAL_TITLES_KEY = "content_studio:title_bank:v1";
export const EDITORIAL_TEMPLATES_KEY = "content_studio:article_templates:v1";
export const EDITORIAL_AUTHOR_KEY = "content_studio:author_profile:v1";
export const MAX_TITLE_BANK = 500;
export const MAX_GENERATED_TITLES = 80;
export const MAX_TEMPLATE_SECTIONS = 20;

export interface EditorialTitle {
  id: string;
  title: string;
  keyword?: string;
  niche?: string;
  intent?: string[];
  status: "pending" | "used";
  createdAt: string;
  usedAt?: string | null;
}

export interface ArticleTemplateSection {
  id: string;
  heading: string;
  prompt?: string;
}

export interface ArticleTemplate {
  id: string;
  name: string;
  sections: ArticleTemplateSection[];
  createdAt: string;
  updatedAt: string;
}

export interface EditorialAuthorProfile {
  name: string;
  expertise?: string;
  yearsExperience?: number;
  credentials?: string;
  linkedinUrl?: string;
  bio?: string;
  disclosure?: string;
  updatedAt: string;
}

function clean(value: unknown, max: number): string {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function uniqueEditorialTitles(values: unknown[], max = MAX_GENERATED_TITLES): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const title = clean(raw, 180).replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/^["']|["']$/g, "");
    const key = title.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (title.length < 12 || seen.has(key)) continue;
    seen.add(key);
    result.push(title);
    if (result.length >= max) break;
  }
  return result;
}

export function parseGeneratedTitles(raw: string, max = MAX_GENERATED_TITLES): string[] {
  const source = String(raw || "").trim();
  try {
    const parsed = JSON.parse(source) as unknown;
    if (Array.isArray(parsed)) {
      return uniqueEditorialTitles(parsed.map((item) => typeof item === "string" ? item : (item as { title?: unknown })?.title), max);
    }
    if (parsed && typeof parsed === "object" && Array.isArray((parsed as { titles?: unknown[] }).titles)) {
      return uniqueEditorialTitles((parsed as { titles: unknown[] }).titles.map((item) => typeof item === "string" ? item : (item as { title?: unknown })?.title), max);
    }
  } catch {
    // Alguns modelos devolvem lista numerada apesar do pedido por JSON.
  }
  return uniqueEditorialTitles(source.split(/\r?\n/), max);
}

export function normalizeTemplateSections(values: unknown): ArticleTemplateSection[] {
  if (!Array.isArray(values)) return [];
  return values.slice(0, MAX_TEMPLATE_SECTIONS).map((raw) => {
    const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    return {
      id: clean(item.id, 80) || crypto.randomUUID(),
      heading: clean(item.heading, 160),
      prompt: clean(item.prompt, 1200) || undefined,
    };
  }).filter((section) => section.heading.length >= 2);
}

export function templateInstructions(template: ArticleTemplate | null | undefined, keyword?: string): string {
  if (!template?.sections.length) return "";
  const term = clean(keyword, 180);
  const sections = template.sections.map((section, index) => {
    const heading = section.heading.replace(/\{\{keyword\}\}/gi, term || "palavra-chave");
    const prompt = (section.prompt || "").replace(/\{\{keyword\}\}/gi, term || "palavra-chave");
    return (index + 1) + ". H2: " + heading + (prompt ? " — " + prompt : "");
  });
  return [
    "TEMPLATE EDITORIAL OBRIGATÓRIO: " + template.name,
    "Mantenha a ordem e cubra todas as seções abaixo sem repetir conteúdo:",
    ...sections,
  ].join("\n");
}

export function normalizeAuthorProfile(value: unknown): EditorialAuthorProfile {
  const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const years = Math.max(0, Math.min(80, Math.round(Number(item.yearsExperience || 0))));
  const linkedin = clean(item.linkedinUrl, 300);
  return {
    name: clean(item.name, 120),
    expertise: clean(item.expertise, 180) || undefined,
    yearsExperience: Number.isFinite(years) && years > 0 ? years : undefined,
    credentials: clean(item.credentials, 400) || undefined,
    linkedinUrl: /^https:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\//i.test(linkedin) ? linkedin : undefined,
    bio: clean(item.bio, 800) || undefined,
    disclosure: clean(item.disclosure, 600) || undefined,
    updatedAt: new Date().toISOString(),
  };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

export function buildAuthorBox(profile: EditorialAuthorProfile | null | undefined): string {
  if (!profile?.name) return "";
  const details = [
    profile.expertise,
    profile.yearsExperience ? profile.yearsExperience + " anos de experiência" : "",
    profile.credentials,
  ].filter(Boolean).map((item) => "<li>" + escapeHtml(String(item)) + "</li>").join("");
  const bio = profile.bio ? "<p>" + escapeHtml(profile.bio) + "</p>" : "";
  const disclosure = profile.disclosure ? '<p class="pmia-author-disclosure"><strong>Transparência:</strong> ' + escapeHtml(profile.disclosure) + "</p>" : "";
  const linkedin = profile.linkedinUrl
    ? '<p><a href="' + escapeHtml(profile.linkedinUrl) + '" rel="author noopener noreferrer">Perfil profissional no LinkedIn</a></p>'
    : "";
  return [
    '<aside class="pmia-author-box" aria-label="Sobre o autor">',
    "<h2>Sobre o autor</h2>",
    "<p><strong>" + escapeHtml(profile.name) + "</strong></p>",
    bio,
    details ? "<ul>" + details + "</ul>" : "",
    linkedin,
    disclosure,
    "</aside>",
  ].join("");
}
