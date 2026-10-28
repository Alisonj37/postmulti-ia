// Motor de conteúdo do Content Studio — artigo de review e artigo comum.
//
// Os dois modos compartilham o mesmo esqueleto porque o que faz um artigo ser
// encontrado hoje não depende de ele vender algo:
//
// • SEO clássico: título, meta description, slug, palavra-chave e cabeçalhos.
// • AEO (Answer Engine Optimization): uma RESPOSTA DIRETA de 40 a 60 palavras
//   logo no começo, e cabeçalhos em forma de pergunta. É o que o Google usa
//   como resposta destacada e o que assistentes leem primeiro.
// • GEO (Generative Engine Optimization): afirmações específicas e
//   verificáveis, com números e unidades, em vez de texto genérico — modelos
//   de linguagem citam trechos concretos e ignoram enrolação.
//
// A diferença entre os modos está no que pode ser afirmado. Num review escrito
// a partir de pesquisa, dizer "eu testei" é mentira — e é o tipo de mentira que
// o Google pune como conteúdo enganoso e que destrói a confiança de quem lê.
// Por isso a proibição não é um pedido no prompt: é uma checagem no texto
// gerado, com o modelo tendo que ser reescrito quando escorrega.

import { VIDEO_PENDING_MARKER } from "./videoEmbed";
import {
  buildAudienceBlock,
  buildComparisonTable,
  buildCtaButton,
  buildExpertTip,
  buildProductCard,
  buildProsConsTable,
  buildReviewJsonLd,
  buildScoreBlock,
  buildVerdictBlock,
  normalizeScore,
  overallScore,
  type ComparedProduct,
  type ScoreEntry,
} from "./reviewBlocks";

/** "comparativo" avalia VÁRIOS produtos lado a lado, com uma CTA por item. */
import { classifyContentIntent } from "./contentStudioPrioritization";

export type ContentMode = "review" | "article" | "comparativo";
/** Como o autor conhece o produto. Muda o que o texto tem direito de afirmar. */
export type ExperienceType = "research" | "hands_on";

export interface ProductFacts {
  name: string;
  brand?: string;
  model?: string;
  category?: string;
  /** Especificações verificadas — pares "Bateria" → "30 h". */
  specs?: Record<string, string>;
  /** O que o material pesquisado diz, sem interpretação. */
  notes?: string;
  marketplace?: string;
  productUrl?: string;
}

export interface ContentBrief {
  mode: ContentMode;
  /** Tema do artigo, ou o nome do produto no modo review. */
  topic: string;
  keyword?: string;
  audience?: string;
  tone?: string;
  experience?: ExperienceType;
  product?: ProductFacts;
  /** Produtos do comparativo (2 a 6). Ignorado fora do modo "comparativo". */
  products?: ProductFacts[];
  /** Texto trazido da Central de Scraping, quando houver. */
  sourceMaterial?: string;
  ctaUrl?: string;
  ctaLabel?: string;
  siteName?: string;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface GeneratedContent {
  title: string;
  metaTitle: string;
  metaDescription: string;
  slug: string;
  quickAnswer: string;
  bodyHtml: string;
  faq: FaqItem[];
  tags: string[];
  /** A palavra-chave que o plugin de SEO usa para pontuar o texto. */
  focusKeyword: string;
  /** Pontos que respondem à busca sem precisar ler o artigo (AEO). */
  keyTakeaways: string[];
  /** Descrição da imagem de capa, para gerar e para o alt. */
  imagePrompt: string;
  imageAlt: string;
  /**
   * Estrutura visual do review (nota por critério, prós/contras, veredito).
   *
   * Só existe no modo review — num artigo comum não há o que pontuar. Fica
   * opcional para o modo artigo não carregar campos vazios e para o conteúdo
   * gerado antes desta seção existir continuar válido.
   */
  review?: ReviewStructure;
  /** Um veredito por produto — só no modo comparativo. */
  comparison?: ComparedItem[];
}

/** O que a IA decidiu sobre cada produto do comparativo. */
export interface ComparedItem {
  name: string;
  /** Em que este produto ganha dos outros. */
  bestFor?: string;
  score?: number | null;
  highlights: string[];
}

/** A parte escaneável do review: o que o leitor procura antes de ler o texto. */
export interface ReviewStructure {
  scores: ScoreEntry[];
  /** Média dos critérios, calculada aqui — nunca a que o modelo escreveu. */
  overall: number | null;
  pros: string[];
  cons: string[];
  forWhom: string[];
  notForWhom: string[];
  verdict: string;
  expertTip: string;
}

export const META_TITLE_MAX = 60;
export const META_DESCRIPTION_MAX = 155;
/** Fonte do valor: a resposta destacada do Google corta perto disso. */
export const QUICK_ANSWER_MAX_WORDS = 60;

/** Reexportado para quem monta o artigo não precisar conhecer dois módulos. */
export { VIDEO_PENDING_MARKER } from "./videoEmbed";

// ─────────────────────────────────────────── prompts

const OPTIMIZATION_RULES = `Otimize o texto para três coisas ao mesmo tempo. Elas não são sinônimos e cada uma tem exigência própria:

1. SEO — palavra-chave principal no título, nas primeiras 100 palavras e em pelo menos um <h2>; termos relacionados e variações distribuídos com naturalidade; nunca repetição forçada.

2. AEO (aparecer como resposta direta) — exigências obrigatórias:
   - A RESPOSTA_RAPIDA precisa responder à dúvida principal COMPLETAMENTE em 40 a 60 palavras e fazer sentido sozinha, fora da página, sem depender do título nem do parágrafo anterior. Nada de "como vimos acima" ou "neste artigo".
   - Pelo menos METADE dos <h2> em forma de pergunta real de busca ("O que é X?", "Quanto custa X?", "X vale a pena para quem...?").
   - A PRIMEIRA frase de cada seção responde direto à pergunta do cabeçalho. O contexto vem depois, nunca antes.
   - PONTOS_CHAVE: de 3 a 5 frases autossuficientes que resumam as conclusões do artigo. Cada uma tem que poder ser lida isolada e continuar verdadeira.

3. GEO (ser citado por IA) — exigências obrigatórias:
   - Frases CITÁVEIS: sujeito explícito, dado concreto e período de tempo na mesma frase. Escreva "A DeepMind foi fundada em 2010 e comprada pelo Google em 2014", não "a empresa foi comprada há alguns anos".
   - Nomes próprios completos na primeira menção (pessoa, empresa, produto, cargo, lugar), com o papel de cada um explicado.
   - Números com unidade e com a data a que se referem. Sem data, o número envelhece e a IA descarta.
   - Quando houver comparação, use uma <table> com cabeçalho — dado em tabela é extraído com muito mais confiança do que dado em prosa.
   - Atribua cada afirmação a quem a fez ("segundo o comunicado da empresa", "de acordo com a ficha técnica"). Afirmação sem dono é a primeira coisa que um modelo descarta.
   - PROIBIDO adjetivo sem medida: "excelente desempenho", "muito rápido", "grande impacto" só valem se vierem seguidos do quanto e comparado a quê.

Regras de escrita:
- Português do Brasil.
- Sem introdução de enrolação. A primeira frase já entrega valor.
- Parágrafos curtos, de 2 a 4 linhas.
- Nada de inventar dado. Se um número não estiver nas informações fornecidas, não escreva número nenhum.
- NUNCA escreva uma URL que não esteja no material fornecido. Link inventado é pior do que nenhum link.`;

const ARTICLE_STRUCTURE = `<h2> para as seções principais e <h3> para as subseções. Use <p>, <ul>, <li>, <strong> e <table> quando ajudar. Não use <h1> — o WordPress já usa o título.`;

const REVIEW_SECTIONS = `Seções obrigatórias, nesta ordem:
- Visão geral do produto (o que é, para que serve, o que o diferencia)
- Especificações em tabela, somente com os dados fornecidos
- Pontos fortes
- Pontos fracos e limitações reais
- Para quem vale a pena
- Para quem NÃO vale a pena
- Alternativas a considerar
- Veredito`;

const ARTICLE_SECTIONS = `Seções: de 4 a 7 blocos com <h2>, cada um respondendo a uma dúvida real de quem busca o assunto. Termine com uma conclusão prática.`;

/**
 * Estilo de quem escreve review de verdade.
 *
 * Sem isto o texto sai tecnicamente correto e absolutamente sem graça — o
 * "tom de IA" que faz o leitor fechar a aba. As proibições são específicas de
 * propósito: pedir "escreva natural" não muda nada, listar as muletas que o
 * modelo usa muda.
 */
const REVIEW_VOICE = `Voz do texto — escreva como um analista de produtos que conversa com o leitor, não como um catálogo:
- Frases de tamanhos diferentes. Uma curta depois de uma longa muda o ritmo e prende quem lê.
- Fale direto com a pessoa ("se você usa o notebook fora de casa, isso importa"), em vez de descrever no vácuo.
- Vá direto ao ponto: cada frase traz uma informação ou uma opinião sobre o produto, sem frases de transição que só anunciam o que vem depois.
- Nada de elogio genérico. Em vez de "ótimo custo-benefício", escreva o que justifica isso.
- Honestidade vende mais que entusiasmo: aponte a limitação real e diga para quem ela pesa.`;

/**
 * A estrutura escaneável — a diferença entre um review profissional e um texto
 * corrido. Quem decide uma compra procura nota, prós/contras e veredito antes
 * de ler qualquer parágrafo.
 */
export const REVIEW_STRUCTURE_FORMAT = `Além dos campos acima, o modo review EXIGE também estes:

NOTAS:
- <critério>: <nota de 0 a 10 com uma casa decimal>
- <critério>: <nota>
(de 3 a 6 critérios que façam sentido PARA ESTE produto — ex.: Qualidade de construção, Custo-benefício, Facilidade de uso, Autonomia de bateria, Suporte do fabricante. Não invente critério que os dados fornecidos não permitem julgar.)
PROS:
- <ponto forte concreto, com o que o sustenta>
- <ponto forte>
CONTRAS:
- <limitação real — todo produto tem pelo menos uma>
- <limitação real>
PARA_QUEM:
- <perfil de quem se beneficia, e por quê>
- <perfil>
NAO_PARA_QUEM:
- <perfil para quem este produto é a escolha errada, e por quê>
DICA_ESPECIALISTA: <um conselho prático de uso, cuidado ou compra, em 2 ou 3 frases>
VEREDITO: <2 a 3 frases honestas fechando a análise>

REGRA DAS NOTAS: a nota reflete o que os dados fornecidos sustentam, não o desejo de vender. Um produto com limitação séria recebe nota baixa no critério afetado, e o texto explica o porquê. Notas idênticas em todos os critérios denunciam avaliação preguiçosa — diferencie.
REGRA DOS CONTRAS: é PROIBIDO deixar CONTRAS vazio ou preenchê-lo com falso defeito ("o único problema é que é bom demais"). Se os dados não apontarem defeito, aponte a limitação de escopo real (para que este produto NÃO serve).`;

const COMPARISON_SECTIONS = `Seções obrigatórias, nesta ordem:
- Qual escolher, em uma frase por perfil de comprador (a resposta que quase todo mundo veio buscar)
- Como os produtos se comparam nos pontos que decidem a escolha
- Um bloco por produto: o que ele faz melhor e onde ele perde
- Para quem cada um vale a pena
- Veredito final, dizendo qual ganha no geral E deixando claro que o "melhor" muda conforme o uso`;

export const COMPARISON_FORMAT = `Além dos campos acima, o modo comparativo EXIGE também este bloco, com uma entrada por produto comparado:

COMPARATIVO:
- PRODUTO: <nome exato do produto, como fornecido> | NOTA: <0 a 10, uma casa> | MELHOR_PARA: <em que ele ganha dos outros, 3 a 8 palavras> | DESTAQUES: <2 ou 3 pontos decisivos separados por ponto e vírgula>
- PRODUTO: <...> | NOTA: <...> | MELHOR_PARA: <...> | DESTAQUES: <...>

REGRA DO COMPARATIVO: cada produto precisa ganhar em ALGUMA coisa — se um item não é o melhor para ninguém, diga isso no texto em vez de inventar uma vantagem. Notas iguais para todos denunciam avaliação preguiçosa; diferencie de acordo com o que os dados sustentam.
REGRA DO NOME: repita o nome do produto EXATAMENTE como foi fornecido — é por ele que o link de cada um é encontrado.`;

const RESEARCH_RULES = `IMPORTANTE — este texto é uma ANÁLISE BASEADA EM PESQUISA, não um teste próprio.
É PROIBIDO escrever qualquer coisa que dê a entender uso pessoal: "eu testei", "nos meus testes", "usei por X dias", "comprovei", "na minha experiência", "quando recebi o produto".
Escreva como quem comparou informações públicas: "segundo as especificações", "usuários relatam", "a ficha técnica indica".`;

const HANDS_ON_RULES = `Este texto é de um produto testado pessoalmente pelo autor. Relatos de uso são permitidos, mas apenas os que estiverem nas informações fornecidas — não invente situações de teste.`;

const FORBIDDEN_DATA = `NUNCA invente: preço, desconto, cupom, disponibilidade em estoque, nota de avaliação, número de vendas, número de avaliações, prêmios, ou resultados de testes de laboratório. Se o preço não foi informado, escreva "consulte o preço atual" em vez de um valor.`;

const OUTPUT_FORMAT = `Responda EXATAMENTE neste formato, sem comentário antes ou depois:

TITULO: <título do artigo, até 70 caracteres>
META_TITLE: <até 60 caracteres>
META_DESCRIPTION: <até 155 caracteres, com a palavra-chave>
PALAVRA_CHAVE: <a palavra-chave principal, 2 a 5 palavras, exatamente como alguém digitaria na busca>
SLUG: <slug-em-minusculas-com-hifens>
TAGS: <de 4 a 8 tags separadas por vírgula>
RESPOSTA_RAPIDA: <40 a 60 palavras respondendo direto à dúvida principal, entendível fora da página>
PONTOS_CHAVE:
- <frase autossuficiente 1>
- <frase autossuficiente 2>
- <frase autossuficiente 3>
IMAGEM_PROMPT: <descrição visual da capa em inglês, fotográfica e concreta, sem texto na imagem, sem logotipo e sem rosto de pessoa real>
IMAGEM_ALT: <texto alternativo da capa em português, descrevendo o que se vê, até 125 caracteres>
CORPO_HTML:
<o artigo em HTML, começando por um parágrafo de introdução>
FAQ:
P: <pergunta>
R: <resposta de 2 a 4 linhas>
P: <pergunta>
R: <resposta>`;

const LEAN_EDITORIAL_RULES = `Modo editorial enxuto (economia de tokens para conteúdo informacional rápido):
- Escreva em Português do Brasil, direto ao ponto, com parágrafos curtos de 2 a 4 linhas.
- Mantenha a palavra-chave principal no título e na abertura com naturalidade.
- Dispense blocos longos de perguntas secundárias ou tabelas complexas se o tema for informativo simples.
- NUNCA invente dados, números ou URLs que não estejam no material fornecido.`;

const LEAN_OUTPUT_FORMAT = `Responda EXATAMENTE neste formato, sem comentário antes ou depois:

TITULO: <título do artigo, até 70 caracteres>
META_TITLE: <até 60 caracteres>
META_DESCRIPTION: <até 155 caracteres>
PALAVRA_CHAVE: <a palavra-chave principal, 2 a 5 palavras>
SLUG: <slug-em-minusculas-com-hifens>
TAGS: <de 3 a 5 tags separadas por vírgula>
RESPOSTA_RAPIDA: <1 a 2 frases curtas resumindo o assunto>
IMAGEM_PROMPT: <descrição visual da capa em inglês, sem texto e sem rosto de pessoa real>
IMAGEM_ALT: <texto alternativo da capa em português, até 125 caracteres>
CORPO_HTML:
<o artigo em HTML, direto e objetivo>`;

export interface BuildPromptOptions {
  /**
   * Quando verdadeiro, aplica a pilha completa de SEO/AEO/GEO apenas se
   * `seoAeoEnabled` for verdadeiro (alta intenção). Em conteúdos de baixa
   * intenção, usa prompt enxuto e recorte menor de pesquisa para economizar tokens.
   */
  prioritizeByIntent?: boolean;
  seoAeoEnabled?: boolean;
}

export function buildContentPrompt(brief: ContentBrief, options?: BuildPromptOptions): string {
  const parts: string[] = [];
  const isReview = brief.mode === "review";
  const isComparison = brief.mode === "comparativo";
  const compared = isComparison ? (brief.products || []).filter((p) => p.name?.trim()) : [];
  const seoAeoEnabled =
    typeof options?.seoAeoEnabled === "boolean"
      ? options.seoAeoEnabled
      : options?.prioritizeByIntent
        ? classifyContentIntent(brief, "high_intent_only").seoAeoEnabled
        : true;
  const useLeanMode =
    Boolean(options?.prioritizeByIntent) &&
    !seoAeoEnabled &&
    !isReview &&
    !isComparison;

  parts.push(
    isReview
      ? `Escreva um artigo de review completo sobre o produto: "${brief.topic}".`
      : isComparison
        ? `Escreva um comparativo entre estes produtos: ${compared.map((p) => `"${p.name}"`).join(", ")}. O tema do artigo é: "${brief.topic}".`
        : useLeanMode
          ? `Escreva um artigo informativo direto e enxuto sobre: "${brief.topic}".`
          : `Escreva um artigo completo e útil sobre: "${brief.topic}".`,
  );

  if (isComparison && compared.length > 0) {
    parts.push(
      [
        "Informações verificadas de cada produto — use SOMENTE estas como fatos:",
        ...compared.map((p) => {
          const specs = p.specs && Object.keys(p.specs).length > 0
            ? Object.entries(p.specs).map(([k, v]) => `  - ${k}: ${v}`).join("\n")
            : "  (sem especificação verificada)";
          return [`PRODUTO: ${p.name}`, p.brand ? `  Marca: ${p.brand}` : "", specs, p.notes ? `  Observações: ${p.notes}` : ""]
            .filter(Boolean)
            .join("\n");
        }),
      ].join("\n\n"),
    );
  }

  if (brief.keyword) parts.push(`Palavra-chave principal: "${brief.keyword}".`);
  if (brief.audience) parts.push(`Público-alvo: ${brief.audience}.`);
  if (brief.tone) parts.push(`Tom: ${brief.tone}.`);
  if (brief.siteName) parts.push(`O artigo será publicado no site ${brief.siteName}.`);

  if (isReview && brief.product) {
    const p = brief.product;
    const specs = p.specs && Object.keys(p.specs).length > 0
      ? Object.entries(p.specs).map(([k, v]) => `- ${k}: ${v}`).join("\n")
      : "(nenhuma especificação verificada foi fornecida)";
    parts.push(
      [
        "Informações verificadas do produto — use SOMENTE estas como fatos:",
        `Nome: ${p.name}`,
        p.brand ? `Marca: ${p.brand}` : "",
        p.model ? `Modelo: ${p.model}` : "",
        p.category ? `Categoria: ${p.category}` : "",
        p.marketplace ? `Loja: ${p.marketplace}` : "",
        "Especificações:",
        specs,
        p.notes ? `Observações da pesquisa:\n${p.notes}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  if (brief.sourceMaterial) {
    const maxSourceChars = useLeanMode ? 3500 : 9000;
    parts.push(`Material de pesquisa (reescreva com suas palavras, nunca copie):\n${brief.sourceMaterial.slice(0, maxSourceChars)}`);
  }

  parts.push(useLeanMode ? LEAN_EDITORIAL_RULES : OPTIMIZATION_RULES);
  parts.push(ARTICLE_STRUCTURE);
  parts.push(isReview ? REVIEW_SECTIONS : isComparison ? COMPARISON_SECTIONS : ARTICLE_SECTIONS);
  if (isReview || isComparison) parts.push(REVIEW_VOICE);
  parts.push(FORBIDDEN_DATA);
  // O comparativo também é conteúdo monetizado escrito por pesquisa: a mesma
  // proibição de fingir teste pessoal vale, senão o texto mente igual.
  if (isReview || isComparison) parts.push(brief.experience === "hands_on" ? HANDS_ON_RULES : RESEARCH_RULES);
  parts.push(useLeanMode ? LEAN_OUTPUT_FORMAT : OUTPUT_FORMAT);
  if (isReview) parts.push(REVIEW_STRUCTURE_FORMAT);
  if (isComparison) parts.push(COMPARISON_FORMAT);

  return parts.join("\n\n");
}

// ─────────────────────────────────────────── afirmações proibidas

/**
 * Frases que afirmam uso pessoal.
 *
 * A lista cobre as formas que os modelos realmente produzem em português —
 * incluindo as conjugações, porque "testei" e "testamos" mentem igual.
 */
const FIRSTHAND_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\b(eu\s+)?test(ei|amos)\b/i, label: "testei/testamos" },
  { pattern: /\bnos\s+(meus|nossos)\s+testes\b/i, label: "nos meus testes" },
  { pattern: /\b(us|utiliz)(ei|amos)\s+(o|a|por|durante|esse|este|essa|esta)\b/i, label: "usei/utilizamos" },
  { pattern: /\bcomprov(ei|amos)\b/i, label: "comprovei" },
  { pattern: /\b(na|em)\s+(minha|nossa)\s+experi[êe]ncia\b/i, label: "na minha experiência" },
  { pattern: /\bquando\s+(receb|abr|desembal)(i|emos|imos)\b/i, label: "quando recebi/abri" },
  { pattern: /\bdepois\s+de\s+\w+\s+(dias|semanas|meses)\s+de\s+uso\b/i, label: "depois de X dias de uso" },
  { pattern: /\bno\s+meu\s+dia\s+a\s+dia\b/i, label: "no meu dia a dia" },
];

/**
 * Acha afirmações de teste pessoal num texto de análise por pesquisa.
 *
 * Devolve os rótulos encontrados, para a mensagem dizer QUAL frase reprovou —
 * "o texto tem afirmação proibida" sem apontar onde é inútil para quem vai
 * corrigir.
 */
export function findFirsthandClaims(text: string, experience: ExperienceType = "research"): string[] {
  if (experience === "hands_on") return [];
  const plain = text.replace(/<[^>]+>/g, " ");
  return FIRSTHAND_PATTERNS.filter(({ pattern }) => pattern.test(plain)).map(({ label }) => label);
}

// ─────────────────────────────────────────── parsing

/**
 * Valor de um rótulo "CHAVE: valor".
 *
 * O rótulo entra num grupo não-capturante porque vários deles são alternativas
 * ("VEREDITO|VEREDICTO"): sem o grupo, o "|" separaria a expressão inteira e o
 * segundo nome casaria em qualquer lugar da linha, não só no começo.
 */
function pick(text: string, label: string): string {
  const re = new RegExp(`^\\s*(?:${label})\\s*:\\s*(.+)$`, "im");
  return text.match(re)?.[1].trim() ?? "";
}

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}

function parseFaq(block: string): FaqItem[] {
  const items: FaqItem[] = [];
  // "P:" abre uma pergunta e "R:" a resposta; a resposta vai até o próximo "P:"
  // ou o fim, para respostas de vários parágrafos não serem cortadas.
  const re = /^\s*P\s*:\s*(.+?)\s*$\n+^\s*R\s*:\s*([\s\S]*?)(?=^\s*P\s*:|\s*$)/gim;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block)) !== null) {
    const question = m[1].trim();
    const answer = m[2].trim().replace(/\n{2,}/g, " ").replace(/\s+/g, " ");
    if (question && answer) items.push({ question, answer });
  }
  return items;
}

/**
 * Recorta o bloco de um rótulo até o próximo rótulo em MAIÚSCULAS.
 *
 * Recortar por linha em branco perderia a lista quando o modelo não pula
 * linha — que é boa parte das vezes.
 */
function blockAfter(text: string, label: string): string {
  const parts = text.split(new RegExp(`^\\s*(?:${label})\\s*:?\\s*$`, "im"));
  if (parts.length < 2) return "";
  return parts[1].split(/^\s*[A-Z_]{4,}\s*:/m)[0];
}

/** Itens de uma lista com hífen/asterisco, já limpos. */
function bulletList(block: string, minLength = 3): string[] {
  return block
    .split("\n")
    .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
    .filter((l) => l.length >= minLength && !/^\(/.test(l))
    .slice(0, 8);
}

/**
 * Notas por critério, no formato "- Critério: 8.5".
 *
 * Aceita vírgula decimal porque o modelo escreve em português e alterna entre
 * "8.5" e "8,5" na mesma resposta.
 */
function parseScores(block: string): ScoreEntry[] {
  const entries: ScoreEntry[] = [];
  for (const line of block.split("\n")) {
    const m = line.match(/^\s*[-*•]?\s*([^:]{2,40}?)\s*:\s*([0-9]+(?:[.,][0-9]+)?)\s*(?:\/\s*10)?\s*$/);
    if (!m) continue;
    const score = normalizeScore(m[2]);
    const label = m[1].trim();
    if (score === null || !label) continue;
    entries.push({ label, score });
    if (entries.length >= 6) break;
  }
  return entries;
}

/**
 * Lê a estrutura do review de uma resposta.
 *
 * Exportada porque o artigo longo é montado por outro caminho (a pauta em
 * longForm.ts, com as seções escritas em chamadas separadas) e precisa ler os
 * mesmos campos — sem isto, review longo sairia sem nota nem veredito.
 */
export function parseReviewStructure(text: string): ReviewStructure | undefined {
  const scores = parseScores(blockAfter(text, "NOTAS"));
  const pros = bulletList(blockAfter(text, "PROS|PR[ÓO]S"));
  const cons = bulletList(blockAfter(text, "CONTRAS"));
  const forWhom = bulletList(blockAfter(text, "PARA_QUEM"));
  const notForWhom = bulletList(blockAfter(text, "NAO_PARA_QUEM|N[ÃA]O_PARA_QUEM"));
  const verdict = pick(text, "VEREDITO|VEREDICTO");
  const expertTip = pick(text, "DICA_ESPECIALISTA");

  // Sem nenhum campo da estrutura, o artigo é tratado como texto corrido — é o
  // caso de um modelo que ignorou o formato, e um bloco vazio na página seria
  // pior do que bloco nenhum.
  const hasAny =
    scores.length > 0 || pros.length > 0 || cons.length > 0 || forWhom.length > 0 || notForWhom.length > 0 || !!verdict;
  if (!hasAny) return undefined;

  return { scores, overall: overallScore(scores), pros, cons, forWhom, notForWhom, verdict, expertTip };
}

/**
 * Um veredito por produto do comparativo.
 *
 * O nome é lido exatamente como veio para o link de cada produto poder ser
 * casado depois — é por ele que a CTA da linha é encontrada.
 */
export function parseComparison(text: string): ComparedItem[] {
  const bloco = blockAfter(text, "COMPARATIVO");
  const items: ComparedItem[] = [];

  for (const linha of bloco.split("\n")) {
    const limpa = linha.replace(/^\s*[-*•]\s*/, "").trim();
    if (!/PRODUTO\s*:/i.test(limpa)) continue;

    const campo = (nome: string) =>
      new RegExp(`${nome}\\s*:\\s*([^|]+)`, "i").exec(limpa)?.[1].trim() ?? "";

    const name = campo("PRODUTO");
    if (!name) continue;

    const destaques = campo("DESTAQUES")
      .split(";")
      .map((d) => d.trim())
      .filter((d) => d.length > 2)
      .slice(0, 4);

    items.push({
      name,
      bestFor: campo("MELHOR_PARA") || undefined,
      score: normalizeScore(campo("NOTA")),
      highlights: destaques,
    });
    if (items.length >= 6) break;
  }
  return items;
}

/**
 * Remove tags ativas (<script>, <iframe>, <svg>, <math>, <style>, <object>,
 * <embed>, <meta>, <base>), atributos de eventos inline (onload=, /onerror=,
 * onclick=...), srcdoc e protocolos executáveis (javascript:, vbscript:, data:)
 * do HTML vindo do modelo de IA (que pode ter recebido material raspado de
 * páginas externas).
 */
export function sanitizeArticleBodyHtml(html: string): string {
  if (!html) return "";
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<script\b[^>]*\/?>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<style\b[^>]*\/?>/gi, "")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, "")
    .replace(/<svg\b[^>]*\/?>/gi, "")
    .replace(/<math\b[^>]*>[\s\S]*?<\/math>/gi, "")
    .replace(/<math\b[^>]*\/?>/gi, "")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<iframe\b[^>]*\/?>/gi, "")
    .replace(/<(?:object|embed|applet|base|meta|link|form|textarea|select)\b[^>]*>[\s\S]*?<\/(?:object|embed|applet|base|meta|link|form|textarea|select)>/gi, "")
    .replace(/<(?:object|embed|applet|base|meta|link|form|input|button|textarea|select)\b[^>]*\/?>/gi, "")
    .replace(/(?:[\s/]+)on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(?:[\s/]+)srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      // eslint-disable-next-line no-control-regex -- Reject control characters before executable URL schemes.
      /(?:[\s/]+)(href|src|xlink:href|action|formaction)\s*=\s*(?:"[\s\x00-\x20]*(?:javascript|vbscript|data)\s*:[^"]*"|'[\s\x00-\x20]*(?:javascript|vbscript|data)\s*:[^']*'|[\s\x00-\x20]*(?:javascript|vbscript|data)\s*:[^\s>]*)/gi,
      ' $1="#"',
    );
}

/**
 * Higieniza o HTML final apenas para a pré-visualização dentro do navegador do
 * próprio painel (removendo <script> de rastreamento/JSON-LD e mantendo apenas
 * iframes de embed seguro do YouTube sem srcdoc/on*), sem alterar o HTML exportado ao WordPress.
 */
export function sanitizePreviewHtml(html: string): string {
  if (!html) return "";
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<script\b[^>]*\/?>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<style\b[^>]*\/?>/gi, "")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, "")
    .replace(/<svg\b[^>]*\/?>/gi, "")
    .replace(/<math\b[^>]*>[\s\S]*?<\/math>/gi, "")
    .replace(/<math\b[^>]*\/?>/gi, "")
    .replace(/<iframe\b([^>]*)>[\s\S]*?<\/iframe>/gi, (full, attrs: string) => {
      if (/\bsrc\s*=\s*["']https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/[A-Za-z0-9_-]{6,}/i.test(attrs)) {
        return full
          .replace(/(?:[\s/]+)on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
          .replace(/(?:[\s/]+)srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
      }
      return "";
    })
    .replace(/<(?:object|embed|applet|base|meta|link|form|textarea|select)\b[^>]*>[\s\S]*?<\/(?:object|embed|applet|base|meta|link|form|textarea|select)>/gi, "")
    .replace(/<(?:object|embed|applet|base|meta|link|form|input|button|textarea|select)\b[^>]*\/?>/gi, "")
    .replace(/(?:[\s/]+)on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(?:[\s/]+)srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      // eslint-disable-next-line no-control-regex -- Reject control characters before executable URL schemes.
      /(?:[\s/]+)(href|src|xlink:href|action|formaction)\s*=\s*(?:"[\s\x00-\x20]*(?:javascript|vbscript|data)\s*:[^"]*"|'[\s\x00-\x20]*(?:javascript|vbscript|data)\s*:[^']*'|[\s\x00-\x20]*(?:javascript|vbscript|data)\s*:[^\s>]*)/gi,
      ' $1="#"',
    );
}

export function parseGeneratedContent(raw: string): GeneratedContent {
  const text = (raw || "").replace(/\r\n/g, "\n").trim();
  if (!text) throw new Error("A IA não devolveu nada. Tente de novo ou troque o modelo em Configurações.");

  const title = pick(text, "TITULO") || pick(text, "T[ÍI]TULO");
  if (!title) {
    throw new Error("Não consegui achar o título na resposta da IA. Gere de novo — o modelo saiu do formato pedido.");
  }

  // Recortado por divisão, e não por uma expressão com lookahead: em modo
  // multilinha o "$" casa no fim de QUALQUER linha, então a captura preguiçosa
  // parava no primeiro parágrafo e o artigo saía com uma linha só.
  const afterBodyLabel = text.split(/^\s*CORPO_HTML\s*:?\s*$/im)[1] ?? "";
  const bodyHtml = sanitizeArticleBodyHtml(afterBodyLabel.split(/^\s*FAQ\s*:?\s*$/im)[0].trim());
  const faqBlock = text.split(/^\s*FAQ\s*:?\s*$/im)[1] ?? "";

  const metaTitle = (pick(text, "META_TITLE") || title).slice(0, META_TITLE_MAX);
  const metaDescription = pick(text, "META_DESCRIPTION").slice(0, META_DESCRIPTION_MAX);
  const slugRaw = pick(text, "SLUG");

  const takeawaysBlock = blockAfter(text, "PONTOS_CHAVE");
  const comparison = parseComparison(text);

  return {
    title,
    metaTitle,
    metaDescription,
    slug: slugify(slugRaw || title),
    quickAnswer: pick(text, "RESPOSTA_RAPIDA"),
    bodyHtml,
    faq: parseFaq(faqBlock),
    tags: pick(text, "TAGS")
      .split(",")
      .map((t) => t.trim().replace(/^#/, ""))
      .filter(Boolean)
      .slice(0, 8),
    // Sem palavra-chave declarada, o plugin de SEO fica sem nada para pontuar;
    // o título é o palpite menos errado.
    focusKeyword: pick(text, "PALAVRA_CHAVE") || pick(text, "FOCUS_KEYWORD") || title,
    keyTakeaways: takeawaysBlock
      .split("\n")
      .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
      .filter((l) => l.length > 15)
      .slice(0, 5),
    imagePrompt: pick(text, "IMAGEM_PROMPT"),
    imageAlt: pick(text, "IMAGEM_ALT"),
    review: parseReviewStructure(text),
    comparison: comparison.length > 0 ? comparison : undefined,
  };
}

// ─────────────────────────────────────────── montagem final

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Dados estruturados de FAQ.
 *
 * Só de FAQ, de propósito: `aggregateRating` sem avaliação real coletada por
 * você é o caminho mais rápido para uma ação manual do Google, e nenhum
 * conteúdo gerado aqui tem esse dado legitimamente.
 */
export function buildFaqJsonLd(faq: FaqItem[]): string {
  if (faq.length === 0) return "";
  const payload = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  };
  // O "<" precisa virar escape unicode dentro do bloco: uma pergunta contendo
  // "</script>" fecharia a tag mais cedo e o resto viraria HTML executável na
  // página publicada. JSON.stringify não protege contra isso — quem protege é
  // esta linha.
  const safe = JSON.stringify(payload).replace(/</g, "\\u003c");
  return `<script type="application/ld+json">${safe}</script>`;
}

export interface AssembleOptions {
  ctaUrl?: string;
  ctaLabel?: string;
  /** Sem link rastreável, a CTA sai como aviso em vez de botão morto. */
  ctaProblem?: string;
  /** HTML do player, já montado por buildVideoEmbed. */
  videoHtml?: string;
  /** Marca o artigo como "vídeo vem depois", sem nada visível na página. */
  videoPending?: boolean;
  /** Script de registro de clique, montado por buildTrackingScript. */
  trackingScript?: string;
  /** Bloco "Leia também", já montado por buildRelatedBlock. */
  relatedHtml?: string;
  /** JSON-LD completo do artigo, montado por buildArticleJsonLd. */
  jsonLd?: string;
  /** Nome do produto avaliado — habilita os dados estruturados de Review. */
  productName?: string;
  productBrand?: string;
  /**
   * Foto do produto para o card do topo.
   *
   * Vem de fora porque a origem tem regra própria por loja: imagem da Amazon
   * raspada de terceiro é risco para a conta de Associado (o contrato exige
   * canal oficial), enquanto a do Mercado Livre não tem essa restrição. Quem
   * chama decide se pode usar; aqui só se monta o que veio.
   */
  productImageUrl?: string;
  /**
   * Link e foto de cada produto do comparativo, casados pelo NOME.
   *
   * Vem de fora porque quem resolve link de afiliado é o chamador (cada
   * produto passa pela mesma política de imagem e de rastreio do review
   * individual) — aqui só se monta a tabela com o que já foi decidido.
   */
  comparedLinks?: Record<string, { ctaUrl?: string; ctaLabel?: string; imageUrl?: string }>;
  /** Quem assina o review nos dados estruturados (o site). */
  publisher?: string;
}

/** Junta resposta rápida, corpo, FAQ, CTA e dados estruturados no HTML final. */
export function assembleArticleHtml(content: GeneratedContent, options: AssembleOptions = {}): string {
  const blocks: string[] = [];

  if (content.quickAnswer) {
    blocks.push(
      `<div class="pmia-resposta-rapida"><p><strong>Resposta rápida:</strong> ${escapeHtml(content.quickAnswer)}</p></div>`,
    );
  }

  // Os pontos-chave vêm logo depois da resposta curta e antes do corpo: é o
  // bloco que um mecanismo de resposta lê inteiro, e o que faz alguém decidir
  // ficar na página. No fim do artigo ele não seria lido por quase ninguém.
  if (content.keyTakeaways && content.keyTakeaways.length > 0) {
    const itens = content.keyTakeaways.map((t) => `<li>${escapeHtml(t)}</li>`).join("\n");
    blocks.push(`<div class="pmia-pontos-chave">\n<h2>Pontos-chave</h2>\n<ul>\n${itens}\n</ul>\n</div>`);
  }

  // O vídeo entra logo depois da resposta rápida e antes do corpo: é onde ele
  // é visto sem rolagem por quem chegou da busca, e onde mais aumenta o tempo
  // na página. No fim do artigo, quase ninguém chega.
  if (options.videoHtml) blocks.push(options.videoHtml);
  else if (options.videoPending) blocks.push(VIDEO_PENDING_MARKER);

  const review = content.review;
  // Link só entra quando rastreia: CTA para um link sem tag de afiliado dá
  // trabalho ao leitor e não paga comissão nenhuma.
  const ctaUrl = options.ctaUrl && !options.ctaProblem ? options.ctaUrl : "";
  const ctaLabel = options.ctaLabel || "Ver na loja";

  // Comparativo: a tabela vem ANTES do corpo, pelo mesmo motivo da nota no
  // review — é o que quem compara veio buscar, e enterrá-la faz a pessoa
  // procurar a comparação em outro site.
  if (content.comparison && content.comparison.length >= 2) {
    const linhas: ComparedProduct[] = content.comparison.map((item) => {
      const link = options.comparedLinks?.[item.name];
      return {
        name: item.name,
        bestFor: item.bestFor,
        score: item.score ?? null,
        highlights: item.highlights,
        imageUrl: link?.imageUrl,
        ctaUrl: link?.ctaUrl,
        ctaLabel: link?.ctaLabel,
      };
    });
    const tabela = buildComparisonTable(linhas);
    if (tabela) blocks.push(tabela);
  }

  // Card do produto no topo: foto, nota e o primeiro botão. Atende quem chegou
  // pelo nome do produto e já decidiu — essa pessoa não rola o artigo inteiro
  // atrás do link.
  if (options.productName && (ctaUrl || options.productImageUrl)) {
    const card = buildProductCard({
      title: options.productName,
      imageUrl: options.productImageUrl,
      ctaUrl: ctaUrl || undefined,
      ctaLabel,
      score: review?.overall ?? null,
    });
    if (card) blocks.push(card);
  }

  // A caixa de notas vem ANTES do corpo: é o primeiro dado que quem decide uma
  // compra procura, e enterrá-la no fim do artigo faz essa pessoa sair da
  // página para procurar a nota em outro site.
  if (review) {
    const scoreBlock = buildScoreBlock(review.scores, review.overall);
    if (scoreBlock) blocks.push(scoreBlock);
  }

  blocks.push(sanitizeArticleBodyHtml(content.bodyHtml));

  // Prós/contras, público e dica vêm depois do corpo e antes da CTA: o leitor
  // já tem o contexto para julgar, e é exatamente o ponto em que ele decide.
  if (review) {
    const prosCons = buildProsConsTable(review.pros, review.cons);
    if (prosCons) blocks.push(prosCons);

    // Segunda CTA logo depois dos prós e contras — é o ponto exato em que a
    // pessoa termina de decidir, e onde o link converte mais.
    if (prosCons && ctaUrl) blocks.push(buildCtaButton(ctaUrl, ctaLabel));

    const audience = buildAudienceBlock(review.forWhom, review.notForWhom);
    if (audience) blocks.push(audience);

    const tip = buildExpertTip(review.expertTip);
    if (tip) blocks.push(tip);

    const verdict = buildVerdictBlock(review.verdict, review.overall);
    if (verdict) blocks.push(verdict);
  }

  // CTA final, depois do veredito. rel="sponsored nofollow" vem de dentro do
  // buildCtaButton — link pago sem esse rel é o erro clássico que faz um site
  // de review inteiro ser rebaixado.
  if (ctaUrl) blocks.push(buildCtaButton(ctaUrl, ctaLabel));

  // O script vai junto do artigo porque é lá que o clique acontece — o post
  // vive no site do usuário, fora do alcance de qualquer código do app. Ele
  // não toca no href: o destino continua sendo o Link Especial da loja.
  if (options.trackingScript && options.ctaUrl && !options.ctaProblem) {
    blocks.push(options.trackingScript);
  }

  if (content.faq.length > 0) {
    // As classes são as que o Rank Math reconhece na própria FAQ dele: num
    // site com o plugin, a seção já sai com a aparência esperada, e num site
    // sem ele são divs comuns que não atrapalham nada.
    const items = content.faq
      .map(
        (f) =>
          `<div class="rank-math-list-item">\n<h3 class="rank-math-question">${escapeHtml(f.question)}</h3>\n<div class="rank-math-answer"><p>${escapeHtml(f.answer)}</p></div>\n</div>`,
      )
      .join("\n");
    blocks.push(
      `<div id="rank-math-faq" class="rank-math-block">\n<h2>Perguntas frequentes</h2>\n<div class="rank-math-list">\n${items}\n</div>\n</div>`,
    );
  }

  // "Leia também" vai depois da FAQ: quem chegou até aqui já teve a dúvida
  // resolvida e é justamente quem clica em outro artigo.
  if (options.relatedHtml) blocks.push(options.relatedHtml);

  // O JSON-LD é o último, e é o grafo inteiro (Article + FAQ + trilha) quando
  // quem chamou montou um. O FAQPage sozinho fica como reserva para quem ainda
  // não passa o schema completo.
  if (options.jsonLd) blocks.push(options.jsonLd);
  else if (content.faq.length > 0) blocks.push(buildFaqJsonLd(content.faq));

  // Review schema: a nota que ESTE artigo deu, e só quando há um produto
  // nomeado e uma nota calculada. É o que rende a estrela no resultado de
  // busca — ver buildReviewJsonLd sobre por que nunca sai aggregateRating.
  if (review?.overall !== null && review?.overall !== undefined && options.productName) {
    const reviewLd = buildReviewJsonLd({
      productName: options.productName,
      brand: options.productBrand,
      score: review.overall,
      publisher: options.publisher,
      reviewBody: review.verdict || content.quickAnswer,
    });
    if (reviewLd) blocks.push(reviewLd);
  }

  return blocks.filter(Boolean).join("\n\n");
}
