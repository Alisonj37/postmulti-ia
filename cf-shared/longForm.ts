// Artigo longo: roteiro primeiro, seções depois.
//
// POR QUE NÃO DÁ PARA SÓ PEDIR "ESCREVA 3000 PALAVRAS":
//
// Uma chamada só para um artigo de 3000 palavras falha de três jeitos, e os
// três são silenciosos:
//
// 1. Estouro de saída. 3000 palavras em português com HTML passam de 6 mil
//    tokens. O modelo corta no meio de uma frase e o parser recebe um artigo
//    sem FAQ — que é exatamente o que acontecia aqui.
// 2. Queda de qualidade ao longo do texto. Quanto mais longe do começo, mais
//    genérico o modelo fica: as últimas seções viram repetição das primeiras
//    com outras palavras.
// 3. Repetição entre seções. Sem saber o que já escreveu, ele reintroduz o
//    mesmo conceito em três lugares.
//
// A saída é a mesma que um editor humano usa: primeiro a pauta (que seções
// existem e o que cada uma tem que responder), depois cada seção escrita com
// atenção inteira, sabendo o que as outras vão cobrir. Cada chamada é pequena,
// então nenhuma é cortada, e o texto não repete porque cada uma recebe a pauta
// completa e a ordem de NÃO repetir.

import {
  COMPARISON_FORMAT,
  REVIEW_STRUCTURE_FORMAT,
  parseComparison,
  parseReviewStructure,
  sanitizeArticleBodyHtml,
  type BuildPromptOptions,
  type ComparedItem,
  type ContentBrief,
  type FaqItem,
  type ReviewStructure,
} from "./contentStudio";
import { classifyContentIntent } from "./contentStudioPrioritization";

export type ArticleLength = "curto" | "padrao" | "longo" | "completo";

/** Alvo de palavras por tamanho. O "completo" é o pedido de 2500–3000. */
export const LENGTH_TARGETS: Record<ArticleLength, number> = {
  curto: 900,
  padrao: 1500,
  longo: 2500,
  completo: 3200,
};

export const LENGTH_LABELS: Record<ArticleLength, string> = {
  curto: "Curto (~900 palavras)",
  padrao: "Padrão (~1.500)",
  longo: "Longo (~2.500)",
  completo: "Completo (~3.000+)",
};

export function normalizeLength(value: unknown): ArticleLength {
  const v = String(value ?? "").trim().toLowerCase();
  return v === "curto" || v === "padrao" || v === "longo" || v === "completo" ? v : "padrao";
}

/** Acima disso, uma chamada só passa a cortar o texto no meio. */
const MAX_WORDS_PER_CALL = 700;

/**
 * Quanto do material de pesquisa vai em CADA seção.
 *
 * É menor que o da pauta porque este trecho é reenviado a cada chamada: num
 * artigo de 9 seções, cada 1.000 caracteres aqui viram 9.000 pagos.
 */
const SECTION_SOURCE_CHARS = 2400;
/** Menos que isso vira uma seção sem substância, só para cumprir tabela. */
const MIN_WORDS_PER_SECTION = 250;

export interface PlannedSection {
  heading: string;
  /** O que esta seção tem que responder — evita duas seções dizendo o mesmo. */
  angle: string;
  targetWords: number;
}

export interface ArticlePlan {
  title: string;
  metaTitle: string;
  metaDescription: string;
  focusKeyword: string;
  slug: string;
  tags: string[];
  quickAnswer: string;
  keyTakeaways: string[];
  imagePrompt: string;
  imageAlt: string;
  sections: PlannedSection[];
  faq: FaqItem[];
  /**
   * Nota, prós/contras e veredito — só no modo review.
   *
   * Vem na pauta, e não numa chamada própria: são dados do artigo inteiro
   * (como título e FAQ já eram), então pegam carona na chamada que já
   * acontece, sem custar uma requisição a mais por artigo.
   */
  review?: ReviewStructure;
  /** Um veredito por produto — só no modo comparativo, pelo mesmo motivo do review. */
  comparison?: ComparedItem[];
}

/**
 * Quantas seções para o alvo pedido, e quantas palavras cada uma.
 *
 * O teto por seção existe porque é o que impede o corte no meio da frase; o
 * piso existe porque dez seções de 150 palavras é uma lista, não um artigo.
 */
export function planSectionBudget(targetWords: number): { count: number; wordsEach: number } {
  const count = Math.max(4, Math.min(10, Math.ceil(targetWords / 420)));
  const wordsEach = Math.round(targetWords / count);
  return {
    count,
    wordsEach: Math.min(MAX_WORDS_PER_CALL, Math.max(MIN_WORDS_PER_SECTION, wordsEach)),
  };
}

/**
 * Quantas seções escrever ao mesmo tempo.
 *
 * Não é "quanto mais melhor": disparar dez chamadas juntas convida 429, e aí a
 * espera do retry devolve o tempo que a paralelização economizou.
 */
export const SECTION_CONCURRENCY = 4;

/**
 * Escreve as seções do artigo em paralelo, algumas de cada vez.
 *
 * POR QUE NÃO EM FILA:
 *
 * As seções são independentes — cada prompt recebe a pauta INTEIRA para saber
 * o que não repetir (ver buildSectionPrompt), e nenhuma lê o texto da anterior.
 * Em fila, um artigo de dez seções eram dez idas ao modelo esperando uma pela
 * outra: minutos de relógio para um trabalho que não tinha ordem nenhuma a
 * respeitar. E tempo de relógio é o que mata a tarefa do agente, que roda
 * dentro de um worker com prazo para terminar.
 *
 * O texto sai NA ORDEM DA PAUTA de qualquer jeito: quem termina primeiro não
 * fura a fila do artigo, só a da escrita.
 *
 * Uma seção que falha não derruba o artigo, mas some do texto — por isso o
 * erro é avisado em vez de engolido.
 */
export async function writeSections(
  plan: ArticlePlan,
  write: (index: number) => Promise<string>,
  onError: (heading: string, message: string) => void,
  concurrency = SECTION_CONCURRENCY,
): Promise<string[]> {
  const escritas: (string | null)[] = plan.sections.map(() => null);
  let proxima = 0;

  const trabalhador = async (): Promise<void> => {
    for (;;) {
      const i = proxima++;
      if (i >= plan.sections.length) return;
      try {
        escritas[i] = await write(i);
      } catch (e) {
        onError(plan.sections[i].heading, e instanceof Error ? e.message : "erro desconhecido");
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, plan.sections.length) }, trabalhador),
  );

  return escritas.filter((s): s is string => s !== null);
}

const OUTLINE_RULES = `Regras da pauta:
- Cada seção responde a UMA dúvida diferente de quem busca o assunto. Duas seções não podem responder à mesma coisa com outras palavras.
- Pelo menos metade dos títulos em forma de pergunta real de busca.
- A ordem tem que fazer sentido para quem não sabe nada do assunto: primeiro o que é e por que importa, depois o detalhe, depois a decisão prática.
- Nada de seção genérica de encerramento tipo "Conclusão" ou "Considerações finais" — a última seção também tem que responder a alguma coisa.
- O campo ANGULO de cada seção diz o que ela tem que entregar, para nenhuma repetir a outra.`;

const LEAN_OUTLINE_RULES = `Regras da pauta (modo econômico para baixa intenção):
- Cada seção responde a um ponto específico do tema sem repetir outra seção.
- Ordem direta: contexto principal, desdobramento factual e aplicação prática.
- Sem seção genérica de "Conclusão".`;

export function buildOutlinePrompt(
  brief: ContentBrief,
  targetWords: number,
  sectionCount: number,
  options?: BuildPromptOptions,
): string {
  const isReview = brief.mode === "review";
  const isComparison = brief.mode === "comparativo";
  const seoAeoEnabled =
    typeof options?.seoAeoEnabled === "boolean"
      ? options.seoAeoEnabled
      : options?.prioritizeByIntent
        ? classifyContentIntent(brief, "high_intent_only").seoAeoEnabled
        : true;
  const compared = (brief.products || []).filter((p) => p.name?.trim());
  const parts: string[] = [
    isReview
      ? `Planeje a pauta de um artigo de review completo sobre o produto: "${brief.topic}".`
      : isComparison
        ? `Planeje a pauta de um comparativo entre: ${compared.map((p) => `"${p.name}"`).join(", ")}. Tema: "${brief.topic}".`
        : `Planeje a pauta de um artigo completo e aprofundado sobre: "${brief.topic}".`,
    `O artigo terá cerca de ${targetWords} palavras, divididas em ${sectionCount} seções.`,
  ];

  if (brief.keyword) parts.push(`Palavra-chave principal: "${brief.keyword}".`);
  if (brief.audience) parts.push(`Público-alvo: ${brief.audience}.`);
  if (brief.siteName) parts.push(`Será publicado no site ${brief.siteName}.`);
  if (isReview && brief.product) {
    const p = brief.product;
    const specs =
      p.specs && Object.keys(p.specs).length > 0
        ? Object.entries(p.specs)
            .map(([k, v]) => `- ${k}: ${v}`)
            .join("\n")
        : "";
    parts.push(
      ["Informações verificadas do produto — baseie notas, prós, contras e veredito apenas nestes fatos:", `Nome: ${p.name}`, specs, p.notes || ""]
        .filter(Boolean)
        .join("\n"),
    );
  }
  if (isComparison && compared.some((p) => p.notes?.trim())) {
    parts.push(
      [
        "Informações verificadas dos produtos comparados — use na tabela e na escolha rápida:",
        ...compared.map((p) => `- ${p.name}${p.notes ? `: ${p.notes}` : ""}`),
      ].join("\n"),
    );
  }
  if ((isReview || isComparison) && brief.experience !== "hands_on") {
    parts.push(
      'Este texto é ANÁLISE POR PESQUISA. É proibido dar a entender uso pessoal ("eu testei", "nos meus testes", "usei por X dias") na resposta rápida, pontos-chave, prós, contras ou veredito.',
    );
  }
  if (brief.sourceMaterial) {
    // Limita o material de pesquisa para que um artigo grande completo consuma entre 10.000 e 14.000 tokens no total
    const maxSource = seoAeoEnabled ? 5500 : 3000;
    parts.push(
      `Material de pesquisa — a pauta tem que caber NESTE material, sem inventar assunto que ele não cobre:\n${brief.sourceMaterial.slice(0, maxSource)}`,
    );
  }

  parts.push(seoAeoEnabled ? OUTLINE_RULES : LEAN_OUTLINE_RULES);
  parts.push(`Responda EXATAMENTE neste formato, sem comentário antes ou depois:

TITULO: <título do artigo, até 70 caracteres>
META_TITLE: <até 60 caracteres>
META_DESCRIPTION: <até 155 caracteres, com a palavra-chave>
PALAVRA_CHAVE: <2 a 5 palavras, como alguém digitaria na busca>
SLUG: <slug-em-minusculas-com-hifens>
TAGS: <de 4 a 8 tags separadas por vírgula>
RESPOSTA_RAPIDA: <40 a 60 palavras respondendo direto à dúvida principal, entendível fora da página>
PONTOS_CHAVE:
- <frase autossuficiente 1>
- <frase autossuficiente 2>
- <frase autossuficiente 3>
IMAGEM_PROMPT: <descrição visual da capa em inglês, fotográfica e concreta, sem texto, sem logotipo e sem rosto de pessoa real>
IMAGEM_ALT: <texto alternativo da capa em português, até 125 caracteres>
SECOES:
1. TITULO: <título da seção> | ANGULO: <o que esta seção responde e mais nenhuma outra>
2. TITULO: <...> | ANGULO: <...>
FAQ:
P: <pergunta>
R: <resposta de 2 a 4 linhas>
P: <pergunta>
R: <resposta>`);

  // A estrutura do review sai junto da pauta: são dados do artigo inteiro, e
  // pedir numa chamada separada dobraria o custo sem melhorar o resultado.
  if (isReview) parts.push(REVIEW_STRUCTURE_FORMAT);
  if (isComparison) parts.push(COMPARISON_FORMAT);

  return parts.join("\n\n");
}

function pick(text: string, label: string): string {
  return text.match(new RegExp(`^\\s*${label}\\s*:\\s*(.+)$`, "im"))?.[1].trim() ?? "";
}

function blockAfter(text: string, label: string): string {
  const after = text.split(new RegExp(`^\\s*${label}\\s*:?\\s*$`, "im"))[1] ?? "";
  // Para no próximo rótulo em MAIÚSCULAS, e não na primeira linha em branco: o
  // modelo pula linha no meio da lista com frequência.
  return after.split(/^\s*[A-Z_]{4,}\s*:/m)[0];
}

export function parseSections(text: string, wordsEach: number): PlannedSection[] {
  const bloco = blockAfter(text, "SECOES") || blockAfter(text, "SEÇÕES");
  const sections: PlannedSection[] = [];

  for (const linha of bloco.split("\n")) {
    const limpa = linha.replace(/^\s*\d+[.)]\s*/, "").trim();
    if (!limpa) continue;
    const m = /TITULO\s*:\s*(.+?)\s*(?:\|\s*ANGULO\s*:\s*(.+))?$/i.exec(limpa);
    if (!m) continue;
    const heading = m[1].trim();
    if (heading.length < 3) continue;
    sections.push({ heading, angle: (m[2] || "").trim(), targetWords: wordsEach });
  }
  return sections;
}

export function parseFaqBlock(text: string): FaqItem[] {
  const bloco = text.split(/^\s*FAQ\s*:?\s*$/im)[1] ?? "";
  const items: FaqItem[] = [];
  const re = /^\s*P\s*:\s*(.+?)\s*$\n+^\s*R\s*:\s*([\s\S]*?)(?=^\s*P\s*:|\s*$)/gim;
  let m: RegExpExecArray | null;
  while ((m = re.exec(bloco)) !== null) {
    const question = m[1].trim();
    const answer = m[2].trim().replace(/\s+/g, " ");
    if (question && answer) items.push({ question, answer });
  }
  return items;
}

export function parseOutline(raw: string, wordsEach: number): ArticlePlan {
  const text = (raw || "").replace(/\r\n/g, "\n").trim();
  if (!text) throw new Error("A IA não devolveu a pauta. Tente de novo ou troque o modelo.");

  const title = pick(text, "TITULO") || pick(text, "T[ÍI]TULO");
  if (!title) throw new Error("Não achei o título na pauta. Gere de novo — o modelo saiu do formato.");

  const sections = parseSections(text, wordsEach);
  if (sections.length === 0) {
    throw new Error("A pauta veio sem seções. Gere de novo — sem elas não dá para escrever o artigo por partes.");
  }

  const comparison = parseComparison(text);
  return {
    title,
    metaTitle: (pick(text, "META_TITLE") || title).slice(0, 60),
    metaDescription: pick(text, "META_DESCRIPTION").slice(0, 155),
    focusKeyword: pick(text, "PALAVRA_CHAVE") || title,
    slug: pick(text, "SLUG"),
    tags: pick(text, "TAGS").split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean).slice(0, 8),
    quickAnswer: pick(text, "RESPOSTA_RAPIDA"),
    keyTakeaways: blockAfter(text, "PONTOS_CHAVE")
      .split("\n")
      .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
      .filter((l) => l.length > 15)
      .slice(0, 5),
    imagePrompt: pick(text, "IMAGEM_PROMPT"),
    imageAlt: pick(text, "IMAGEM_ALT"),
    sections,
    faq: parseFaqBlock(text),
    review: parseReviewStructure(text),
    comparison: comparison.length > 0 ? comparison : undefined,
  };
}

const SECTION_RULES = `Regras desta seção:
- Comece pelo <h2> com o título dado, exatamente como está.
- A PRIMEIRA frase depois do <h2> responde direto ao ângulo. Contexto vem depois, nunca antes.
- Use <p>, <ul>, <li>, <strong>, <h3> e <table> quando ajudar. Não use <h1>.
- Frases citáveis: sujeito explícito, dado concreto e período de tempo na mesma frase.
- Número sempre com unidade e com a data a que se refere.
- Atribua cada afirmação a quem a fez ("segundo o comunicado", "a ficha técnica indica").
- Proibido adjetivo sem medida: "excelente", "muito rápido" só valem seguidos do quanto e comparado a quê.
- NUNCA invente preço, nota, número de vendas, prêmio ou resultado de teste.
- NUNCA escreva uma URL que não esteja no material fornecido.
- Não repita o que as outras seções vão cobrir, e não escreva introdução geral do assunto: isso já está no começo do artigo.
- Responda SOMENTE com o HTML desta seção, sem comentário antes ou depois e sem cercar em bloco de código.`;

const LEAN_SECTION_RULES = `Regras desta seção (modo econômico):
- Comece pelo <h2> com o título dado e responda direto ao ângulo na primeira frase.
- Use <p>, <ul>, <li> e <strong>. Não use <h1>.
- NUNCA invente dados, preços ou URLs fora do material fornecido.
- Responda SOMENTE com o HTML desta seção.`;

export function buildSectionPrompt(
  brief: ContentBrief,
  plan: ArticlePlan,
  index: number,
  options?: BuildPromptOptions,
): string {
  const section = plan.sections[index];
  const seoAeoEnabled =
    typeof options?.seoAeoEnabled === "boolean"
      ? options.seoAeoEnabled
      : options?.prioritizeByIntent
        ? classifyContentIntent(brief, "high_intent_only").seoAeoEnabled
        : true;
  const outras = plan.sections
    .map((s, i) => `${i + 1}. ${s.heading}${i === index ? "  ← ESTA" : ""}`)
    .join("\n");

  const parts: string[] = [
    `Você está escrevendo UMA seção de um artigo já planejado. Artigo: "${plan.title}".`,
    `Pauta completa (para você saber o que NÃO escrever aqui):\n${outras}`,
    "",
    `SEÇÃO A ESCREVER: ${section.heading}`,
    section.angle ? `O que ela precisa responder: ${section.angle}` : "",
    `Tamanho: cerca de ${section.targetWords} palavras.`,
  ];

  if (brief.keyword) parts.push(`Palavra-chave do artigo: "${brief.keyword}" (use com naturalidade, sem forçar).`);
  if (brief.audience) parts.push(`Público-alvo: ${brief.audience}.`);
  if (brief.tone) parts.push(`Tom: ${brief.tone}.`);

  if (brief.product) {
    const p = brief.product;
    const specs = p.specs && Object.keys(p.specs).length > 0
      ? Object.entries(p.specs).map(([k, v]) => `- ${k}: ${v}`).join("\n")
      : "";
    parts.push(
      ["Informações verificadas do produto — só estas valem como fato:", `Nome: ${p.name}`, specs, p.notes || ""]
        .filter(Boolean)
        .join("\n"),
    );
  }
  const compared = (brief.products || []).filter((p) => p.name?.trim());
  if (brief.mode === "comparativo" && compared.length >= 2) {
    parts.push(
      [
        "Produtos comparados neste artigo — atenha-se aos dados verificados:",
        ...compared.map((p) => `- ${p.name}${p.notes ? `: ${p.notes}` : ""}`),
      ].join("\n"),
    );
  }

  if (brief.sourceMaterial) {
    const maxChars = seoAeoEnabled ? SECTION_SOURCE_CHARS : 2000;
    parts.push(
      `Material de pesquisa (reescreva com suas palavras, nunca copie):\n${brief.sourceMaterial.slice(0, maxChars)}`,
    );
  }

  if ((brief.mode === "review" || brief.mode === "comparativo") && brief.experience !== "hands_on") {
    parts.push(
      'Este texto é ANÁLISE POR PESQUISA. É proibido dar a entender uso pessoal ("eu testei", "nos meus testes", "usei por X dias"). Escreva "segundo as especificações", "usuários relatam".',
    );
  }

  parts.push("Português do Brasil. Parágrafos de 2 a 4 linhas.");
  parts.push(seoAeoEnabled ? SECTION_RULES : LEAN_SECTION_RULES);
  return parts.filter(Boolean).join("\n\n");
}

/**
 * Limpa o HTML de uma seção.
 *
 * Modelos devolvem a seção cercada em ```html com frequência, e a cerca vira
 * texto visível no artigo publicado.
 */
export function cleanSectionHtml(raw: string): string {
  let html = (raw || "").trim();
  html = html.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").trim();
  // Preâmbulo antes da primeira tag ("Aqui está a seção:").
  const primeiraTag = html.search(/<(h2|h3|p|ul|ol|table|div)\b/i);
  if (primeiraTag > 0 && primeiraTag < 200) html = html.slice(primeiraTag);
  return sanitizeArticleBodyHtml(html.trim());
}

export function countWords(html: string): number {
  return html.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
}
