import { findFirsthandClaims, type ContentMode, type ExperienceType, type FaqItem } from "./contentStudio";

export type QualityLevel = "pass" | "warn" | "block";
export type ContentQualityStatus = "ready" | "review" | "blocked";

export interface ContentQualityCheck {
  id: string;
  label: string;
  level: QualityLevel;
  detail: string;
  recommendation?: string;
}

export interface ContentQualityInput {
  mode: ContentMode;
  experience?: ExperienceType;
  title: string;
  metaTitle?: string;
  metaDescription?: string;
  focusKeyword?: string;
  quickAnswer?: string;
  keyTakeaways?: string[];
  faq?: FaqItem[];
  bodyHtml: string;
  finalHtml?: string;
  featuredImageUrl?: string;
  imageAlt?: string;
  sourceMaterial?: string;
}

export interface ContentQualityReport {
  score: number;
  status: ContentQualityStatus;
  checks: ContentQualityCheck[];
  blockers: string[];
  warnings: string[];
  metrics: {
    words: number;
    h2: number;
    h3: number;
    questionHeadings: number;
    faq: number;
    tables: number;
    links: number;
    externalLinks: number;
    hasSchema: boolean;
    hasArticleSchema: boolean;
    hasFaqSchema: boolean;
  };
}

const WORDS_40_60 = /^\s*\S+(?:\s+\S+){39,59}\s*$/;

function plainText(html: string): string {
  return (html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countWords(text: string): number {
  return plainText(text).split(/\s+/).filter(Boolean).length;
}

function countMatches(text: string, pattern: RegExp): number {
  return (text.match(pattern) || []).length;
}

function normalize(value: string): string {
  return (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function add(
  checks: ContentQualityCheck[],
  id: string,
  label: string,
  level: QualityLevel,
  detail: string,
  recommendation?: string,
): void {
  checks.push({ id, label, level, detail, recommendation });
}

function questionHeadingCount(html: string): number {
  const headings = [...(html || "").matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/gi)];
  return headings.filter((m) => /\?\s*$/.test(plainText(m[1]))).length;
}

function linksIn(html: string): { total: number; external: number } {
  const hrefs = [...(html || "").matchAll(/<a\b[^>]*href=["']([^"']+)["']/gi)].map((m) => m[1]);
  const external = hrefs.filter((href) => /^https?:\/\//i.test(href) && !/^https?:\/\/localhost/i.test(href)).length;
  return { total: hrefs.length, external };
}

function schemaFlags(html: string): { hasSchema: boolean; hasArticleSchema: boolean; hasFaqSchema: boolean } {
  const scripts = [...(html || "").matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const source = scripts.join(" ").toLowerCase();
  return {
    hasSchema: scripts.length > 0,
    hasArticleSchema: /"@type"\s*:\s*"(article|newsarticle|blogposting)"/i.test(source),
    hasFaqSchema: /"@type"\s*:\s*"faqpage"/i.test(source),
  };
}

/**
 * Quality gate local e determinístico para o Content Studio.
 *
 * A IA continua responsável pelo texto. Este módulo mede o resultado depois
 * que o HTML real foi montado, para que a prévia e o servidor tomem a mesma
 * decisão sem consumir uma segunda chamada de modelo.
 */
export function evaluateContentQuality(input: ContentQualityInput): ContentQualityReport {
  const checks: ContentQualityCheck[] = [];
  const html = input.finalHtml || input.bodyHtml || "";
  const text = plainText(input.bodyHtml);
  const words = countWords(input.bodyHtml);
  const h2 = countMatches(input.bodyHtml, /<h2\b/gi);
  const h3 = countMatches(input.bodyHtml, /<h3\b/gi);
  const questionHeadings = questionHeadingCount(input.bodyHtml);
  const faq = input.faq?.length || 0;
  const tables = countMatches(input.bodyHtml, /<table\b/gi);
  const linkStats = linksIn(input.bodyHtml);
  const schema = schemaFlags(html);
  const mode = input.mode;
  const keyword = normalize(input.focusKeyword || "");
  const normalizedText = normalize(input.title + " " + input.bodyHtml);
  const firstHundredWords = normalize(text.split(/\s+/).slice(0, 100).join(" "));
  const normalizedHeadings = normalize(
    [...(input.bodyHtml || "").matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/gi)]
      .map((m) => plainText(m[1]))
      .join(" "),
  );

  if (!input.title?.trim()) {
    add(checks, "title", "Título", "block", "O artigo está sem título.", "Gere novamente antes de publicar.");
  } else {
    add(checks, "title", "Título", "pass", "Título preenchido.");
  }

  if (words < 30) {
    add(checks, "body", "Corpo do artigo", "block", `O corpo tem apenas ${words} palavras.`, "Gere novamente com conteúdo suficiente.");
  } else if (words < 250) {
    add(checks, "body", "Corpo do artigo", "warn", `O corpo tem ${words} palavras e pode ser raso.`, "Amplie exemplos, limitações e conclusão.");
  } else {
    add(checks, "body", "Corpo do artigo", "pass", `Corpo com ${words} palavras.`);
  }

  const metaTitle = input.metaTitle?.trim() || "";
  if (!metaTitle) {
    add(checks, "meta-title", "Meta title", "warn", "Meta title ausente.", "Preencha um título SEO de até 60 caracteres.");
  } else if (metaTitle.length > 60) {
    add(checks, "meta-title", "Meta title", "warn", `Meta title com ${metaTitle.length} caracteres.`, "Reduza para até 60 caracteres.");
  } else {
    add(checks, "meta-title", "Meta title", "pass", `Meta title com ${metaTitle.length}/60 caracteres.`);
  }

  const metaDescription = input.metaDescription?.trim() || "";
  if (!metaDescription) {
    add(checks, "meta-description", "Meta description", "warn", "Meta description ausente.", "Preencha uma descrição de até 155 caracteres.");
  } else if (metaDescription.length > 155) {
    add(checks, "meta-description", "Meta description", "warn", `Meta description com ${metaDescription.length} caracteres.`, "Reduza para até 155 caracteres.");
  } else {
    add(checks, "meta-description", "Meta description", "pass", `Meta description com ${metaDescription.length}/155 caracteres.`);
  }

  if (!keyword) {
    add(checks, "keyword", "Palavra-chave", "warn", "Nenhuma palavra-chave principal foi definida.", "Informe a busca principal do artigo.");
  } else {
    const placements = [
      normalize(input.title).includes(keyword),
      firstHundredWords.includes(keyword),
      normalizedHeadings.includes(keyword),
    ].filter(Boolean).length;
    if (placements < 2) {
      add(checks, "keyword", "Palavra-chave", "warn", `A palavra-chave aparece em apenas ${placements} dos 3 pontos principais.`, "Use-a naturalmente no título, início e em um cabeçalho.");
    } else {
      add(checks, "keyword", "Palavra-chave", "pass", `Palavra-chave presente em ${placements}/3 pontos principais.`);
    }
  }

  const quickAnswer = input.quickAnswer?.trim() || "";
  if (!quickAnswer) {
    add(checks, "quick-answer", "Resposta rápida", "warn", "Resposta rápida ausente.", "Responda à dúvida principal em 40 a 60 palavras.");
  } else if (!WORDS_40_60.test(quickAnswer)) {
    add(checks, "quick-answer", "Resposta rápida", "warn", `Resposta rápida com ${countWords(quickAnswer)} palavras; o alvo é 40–60.`, "Reescreva a resposta para funcionar sozinha.");
  } else {
    add(checks, "quick-answer", "Resposta rápida", "pass", "Resposta rápida dentro do alvo AEO de 40–60 palavras.");
  }

  const takeaways = input.keyTakeaways || [];
  if (takeaways.length < 3 || takeaways.length > 5) {
    add(checks, "takeaways", "Pontos-chave", "warn", `Foram encontrados ${takeaways.length}; o alvo é de 3 a 5.`, "Mantenha de 3 a 5 conclusões autossuficientes.");
  } else {
    add(checks, "takeaways", "Pontos-chave", "pass", `${takeaways.length} conclusões autossuficientes.`);
  }

  if (h2 < 3) {
    add(checks, "headings", "Estrutura", "warn", `Há ${h2} H2; o mínimo recomendado é 3.`, "Divida o texto em seções com perguntas reais.");
  } else {
    add(checks, "headings", "Estrutura", "pass", `${h2} H2 e ${h3} H3 organizam o conteúdo.`);
  }

  if (h2 > 0 && questionHeadings < Math.ceil(h2 / 2)) {
    add(checks, "aeo-headings", "Cabeçalhos AEO", "warn", `${questionHeadings} de ${h2} H2/H3 estão em formato de pergunta.`, "Transforme pelo menos metade dos cabeçalhos em dúvidas de busca.");
  } else {
    add(checks, "aeo-headings", "Cabeçalhos AEO", "pass", "Cabeçalhos em formato adequado para busca por respostas.");
  }

  if (mode === "comparativo" && tables === 0) {
    add(checks, "comparison-table", "Tabela comparativa", "warn", "Comparativo sem tabela HTML.", "Inclua uma tabela com os critérios decisivos.");
  } else if (mode === "comparativo") {
    add(checks, "comparison-table", "Tabela comparativa", "pass", `${tables} tabela(s) HTML no comparativo.`);
  }

  const claims = findFirsthandClaims(input.bodyHtml + " " + (input.quickAnswer || ""), input.experience || "research");
  if ((mode === "review" || mode === "comparativo") && (input.experience || "research") === "research" && claims.length > 0) {
    add(checks, "firsthand-claims", "Confiabilidade", "block", `Afirmação de teste pessoal encontrada: ${claims.join(", ")}.`, "Remova o relato pessoal ou marque a análise como produto testado.");
  } else {
    add(checks, "firsthand-claims", "Confiabilidade", "pass", "Nenhuma afirmação de teste pessoal indevida.");
  }

  if (input.sourceMaterial?.trim()) {
    const hasAttribution = /\b(segundo|de acordo|conforme|ficha técnica|comunicado|fonte|dados fornecidos|especificações)\b/i.test(text);
    if (!hasAttribution) {
      add(checks, "grounding", "Base factual", "warn", "O artigo recebeu material de pesquisa, mas não atribui claramente as informações.", "Use atribuições como 'segundo a ficha técnica' ou 'de acordo com o comunicado'.");
    } else {
      add(checks, "grounding", "Base factual", "pass", "O texto contém linguagem de atribuição para a pesquisa.");
    }
  } else {
    add(checks, "grounding", "Base factual", "warn", "Nenhum material de pesquisa foi anexado.", "Adicione fontes ou revise os fatos antes de publicar.");
  }

  if (!schema.hasSchema) {
    add(checks, "schema", "Schema", "warn", "Nenhum JSON-LD foi encontrado no HTML final.", "Revise a montagem do Article/FAQ schema antes de publicar.");
  } else if (!schema.hasArticleSchema) {
    add(checks, "schema", "Schema", "warn", "Há JSON-LD, mas sem Article/BlogPosting.", "Inclua o schema principal do artigo.");
  } else {
    add(checks, "schema", "Schema", "pass", schema.hasFaqSchema && faq > 0 ? "Article e FAQPage encontrados." : "Article schema encontrado.");
  }

  if (faq > 0 && !schema.hasFaqSchema) {
    add(checks, "faq-schema", "FAQ schema", "warn", "Há FAQ no artigo, mas o FAQPage não foi encontrado.", "Mantenha o FAQPage sincronizado com as perguntas visíveis.");
  }

  if (!input.imageAlt?.trim()) {
    add(checks, "image-alt", "Imagem", "warn", "A capa está sem texto alternativo.", "Gere ou preencha um alt descritivo.");
  } else {
    add(checks, "image-alt", "Imagem", "pass", "Texto alternativo da capa preenchido.");
  }

  if (!input.featuredImageUrl?.trim()) {
    add(checks, "featured-image", "Imagem destacada", "warn", "Nenhuma capa foi selecionada.", "Gere novamente ou informe uma imagem antes de publicar.");
  } else {
    add(checks, "featured-image", "Imagem destacada", "pass", "Capa pronta para envio ao WordPress.");
  }

  if (linkStats.total === 0) {
    add(checks, "links", "Links", "warn", "O artigo não possui links.", "Adicione links internos relevantes e fontes permitidas.");
  } else {
    add(checks, "links", "Links", "pass", `${linkStats.total} link(s), ${linkStats.external} externo(s).`);
  }

  const warnings = checks.filter((check) => check.level === "warn").map((check) => check.detail);
  const blockers = checks.filter((check) => check.level === "block").map((check) => check.detail);
  const score = Math.max(0, Math.min(100, Math.round(
    100 - blockers.length * 35 - warnings.length * 7,
  )));
  const status: ContentQualityStatus = blockers.length > 0 ? "blocked" : warnings.length > 0 ? "review" : "ready";

  return {
    score,
    status,
    checks,
    blockers,
    warnings,
    metrics: {
      words,
      h2,
      h3,
      questionHeadings,
      faq,
      tables,
      links: linkStats.total,
      externalLinks: linkStats.external,
      hasSchema: schema.hasSchema,
      hasArticleSchema: schema.hasArticleSchema,
      hasFaqSchema: schema.hasFaqSchema,
    },
  };
}

/** Converte o relatório na mesma linguagem de bloqueio/aviso usada pelo preflight. */
export function qualityAsPreflightIssues(report: ContentQualityReport): { level: "block" | "warn"; message: string }[] {
  return report.checks
    .filter((check) => check.level !== "pass")
    .map((check) => ({
      level: check.level,
      message: `[Qualidade] ${check.detail}${check.recommendation ? ` ${check.recommendation}` : ""}`,
    }));
}
