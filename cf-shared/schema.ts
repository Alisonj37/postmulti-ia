// Dados estruturados do artigo — o que a busca e as IAs leem antes do texto.
//
// POR QUE ISTO EXISTE:
//
// Até aqui saía só um FAQPage solto. Faltava o principal: sem Article/
// BlogPosting não há autor, não há data de publicação nem de atualização, não
// há imagem declarada e não há ligação entre a página e a entidade que a
// publicou. É exatamente esse bloco que um mecanismo de resposta usa para
// decidir se cita a página e com que data — e é o que o Google usa para
// mostrar autor e data no resultado.
//
// Um @graph único, e não três scripts soltos: assim `Article`, `WebPage`,
// `FAQPage` e `BreadcrumbList` se referenciam por @id em vez de flutuarem sem
// relação entre si, que é o erro mais comum de quem cola snippets.
//
// O QUE NÃO ENTRA AQUI, DE PROPÓSITO:
//
// `aggregateRating` e `review` sem avaliação real coletada por você são o
// caminho mais rápido para uma ação manual do Google. Nenhum conteúdo gerado
// por este app tem esse dado legitimamente, então ele não existe neste módulo.

export interface FaqEntry {
  question: string;
  answer: string;
}

export interface ArticleSchemaInput {
  /** URL final do artigo. Sem ela o @id fica solto e o bloco perde metade do valor. */
  url?: string;
  headline: string;
  description?: string;
  /** URL da imagem destacada. */
  imageUrl?: string;
  datePublished?: string;
  dateModified?: string;
  authorName?: string;
  authorUrl?: string;
  authorJobTitle?: string;
  authorDescription?: string;
  authorSameAs?: string[];
  authorCredentials?: string;
  siteName?: string;
  siteUrl?: string;
  /** Palavras-chave e assuntos tratados — ajudam a desambiguar a entidade. */
  keywords?: string[];
  faq?: FaqEntry[];
  /** Trilha de navegação: [{name, url}] da home até o artigo. */
  breadcrumb?: { name: string; url?: string }[];
  /** Contagem de palavras do corpo, quando conhecida. */
  wordCount?: number;
  language?: string;
}

/**
 * Serializa o JSON-LD com o "<" escapado.
 *
 * Uma pergunta contendo "</script>" fecharia a tag mais cedo e o resto viraria
 * HTML executável na página publicada. JSON.stringify não protege contra isso —
 * quem protege é esta função.
 */
export function jsonLdScript(payload: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(payload).replace(/</g, "\\u003c")}</script>`;
}

function clean<T extends Record<string, unknown>>(obj: T): T {
  for (const key of Object.keys(obj)) {
    const v = obj[key];
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) delete obj[key];
  }
  return obj;
}

/** Só o FAQPage, para quem quer o bloco isolado. */
export function buildFaqNode(faq: FaqEntry[], pageId?: string): Record<string, unknown> | null {
  if (faq.length === 0) return null;
  return clean({
    "@type": "FAQPage",
    "@id": pageId ? `${pageId}#faq` : undefined,
    mainEntity: faq.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  });
}

/**
 * O grafo completo do artigo.
 *
 * Devolve string vazia quando não há nem headline — publicar um bloco vazio é
 * pior do que não publicar bloco nenhum.
 */
export function buildArticleJsonLd(input: ArticleSchemaInput): string {
  if (!input.headline.trim()) return "";

  const pageId = input.url ? `${input.url}#webpage` : undefined;
  const orgId = input.siteUrl ? `${input.siteUrl}#organization` : undefined;
  const authorId = input.url && input.authorName ? `${input.url}#author` : undefined;
  const graph: Record<string, unknown>[] = [];

  if (input.siteUrl && input.siteName) {
    graph.push(
      clean({
        "@type": "Organization",
        "@id": orgId,
        name: input.siteName,
        url: input.siteUrl,
      }),
    );
    graph.push(
      clean({
        "@type": "WebSite",
        "@id": `${input.siteUrl}#website`,
        url: input.siteUrl,
        name: input.siteName,
        publisher: orgId ? { "@id": orgId } : undefined,
        inLanguage: input.language || "pt-BR",
      }),
    );
  }

  if (input.authorName) {
    graph.push(clean({
      "@type": "Person",
      "@id": authorId,
      name: input.authorName,
      url: input.authorUrl,
      jobTitle: input.authorJobTitle,
      description: input.authorDescription,
      sameAs: input.authorSameAs,
      hasCredential: input.authorCredentials
        ? [{ "@type": "EducationalOccupationalCredential", credentialCategory: input.authorCredentials }]
        : undefined,
    }));
  }

  graph.push(
    clean({
      "@type": "Article",
      "@id": input.url ? `${input.url}#article` : undefined,
      headline: input.headline.slice(0, 110),
      description: input.description,
      image: input.imageUrl ? [input.imageUrl] : undefined,
      datePublished: input.datePublished,
      // dateModified é o que faz um artigo antigo voltar a ser considerado
      // atual — sem ele, a página nasce sem sinal de manutenção.
      dateModified: input.dateModified || input.datePublished,
      author: authorId ? { "@id": authorId } : input.authorName ? { "@type": "Person", name: input.authorName } : undefined,
      publisher: orgId ? { "@id": orgId } : undefined,
      mainEntityOfPage: pageId ? { "@id": pageId } : undefined,
      keywords: input.keywords && input.keywords.length > 0 ? input.keywords.join(", ") : undefined,
      wordCount: input.wordCount,
      inLanguage: input.language || "pt-BR",
    }),
  );

  if (pageId) {
    graph.push(
      clean({
        "@type": "WebPage",
        "@id": pageId,
        url: input.url,
        name: input.headline,
        isPartOf: input.siteUrl ? { "@id": `${input.siteUrl}#website` } : undefined,
        primaryImageOfPage: input.imageUrl ? { "@type": "ImageObject", url: input.imageUrl } : undefined,
        datePublished: input.datePublished,
        dateModified: input.dateModified || input.datePublished,
        // A resposta curta é o trecho que um assistente de voz leria em voz
        // alta — apontar para ela é o que o speakable serve para fazer.
        speakable: {
          "@type": "SpeakableSpecification",
          cssSelector: [".pmia-resposta-rapida", ".pmia-pontos-chave"],
        },
        inLanguage: input.language || "pt-BR",
      }),
    );
  }

  if (input.breadcrumb && input.breadcrumb.length > 0) {
    graph.push({
      "@type": "BreadcrumbList",
      "@id": input.url ? `${input.url}#breadcrumb` : undefined,
      itemListElement: input.breadcrumb.map((b, i) =>
        clean({ "@type": "ListItem", position: i + 1, name: b.name, item: b.url }),
      ),
    });
  }

  const faqNode = buildFaqNode(input.faq || [], pageId);
  if (faqNode) graph.push(faqNode);

  return jsonLdScript({ "@context": "https://schema.org", "@graph": graph });
}

/** Confere se o HTML publicado ainda tem dados estruturados. */
export function hasJsonLd(html: string): boolean {
  return /<script[^>]+application\/ld\+json/i.test(html || "");
}

/** Confere se o bloco publicado declara FAQ — o que o usuário vai procurar. */
export function hasFaqSchema(html: string): boolean {
  return hasJsonLd(html) && /"FAQPage"/.test(html);
}

export const JSONLD_STRIPPED_HELP = [
  "Os dados estruturados foram REMOVIDOS pelo WordPress ao salvar: ele apaga <script> do conteúdo de quem não tem a permissão unfiltered_html.",
  "Conserto: publique com um usuário Administrador do site (papel Autor/Editor não basta), ou peça à hospedagem para não definir DISALLOW_UNFILTERED_HTML.",
].join(" ");
