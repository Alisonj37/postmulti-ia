import type { MotionEffect, SceneLayout, TemplateSceneInput, TransitionKind } from "./hyperframesTemplates";

export interface PlannedScene extends TemplateSceneInput {
  query: string;
}

const STOPWORDS = new Set(
  "a o as os um uma uns umas de da do das dos e em no na nos nas para por com sem sobre que quem como seu sua seus suas ao aos ou mas mais menos muito esta este isso essa esse entre até já não se é são foi ser ter tem vídeo cena roteiro".split(
    " ",
  ),
);

const PORTUGUESE_TO_ENGLISH: Record<string, string> = {
  tecnologia: "technology innovation",
  inteligência: "artificial intelligence",
  artificial: "artificial intelligence",
  negócios: "business professionals",
  empresa: "business company",
  saúde: "health wellness",
  natureza: "nature landscape",
  viagem: "travel destination",
  viagens: "travel destinations",
  comida: "food culinary",
  receita: "food recipe",
  esporte: "sports action",
  educação: "education learning",
  dinheiro: "finance money",
  sustentabilidade: "sustainability environment",
  moda: "fashion style",
  beleza: "beauty lifestyle",
  música: "music performance",
};

const PHRASE_TRANSLATIONS: Array<[RegExp, string]> = [
  [/intelig[eê]ncia artificial/i, "artificial intelligence"],
  [/redes? sociais?/i, "social media"],
  [/marketing digital/i, "digital marketing"],
  [/pequenas? empresas?/i, "small business"],
  [/cria(?:r|ç[aã]o) de conte[uú]do/i, "content creator"],
  [/mudan[çc]as? clim[aá]ticas?/i, "climate change"],
  [/energia renov[aá]vel/i, "renewable energy"],
];

const LAYOUTS: SceneLayout[] = ["headline-overlay", "media-fullscreen", "media-top", "split-media-text"];
const MOTIONS: MotionEffect[] = ["zoomSlow", "panRight", "panLeft", "zoomSlow"];
const TRANSITIONS_BY_INDEX: TransitionKind[] = ["crossfade", "slide", "crossfade", "fade"];

export function recommendedSceneCount(durationSeconds: number): number {
  const duration = Math.min(60, Math.max(2, Number(durationSeconds) || 10));
  if (duration <= 10) return 3;
  if (duration <= 15) return 4;
  if (duration <= 30) return 6;
  return 10;
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function splitIntoChunks(script: string, count: number): string[] {
  const clean = cleanText(script);
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length >= count) {
    return Array.from({ length: count }, (_, index) => {
      const start = Math.floor((index * sentences.length) / count);
      const end = Math.floor(((index + 1) * sentences.length) / count);
      return sentences.slice(start, Math.max(start + 1, end)).join(" ");
    });
  }

  const words = clean.split(" ").filter(Boolean);
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor((index * words.length) / count);
    const end = Math.floor(((index + 1) * words.length) / count);
    return words.slice(start, Math.max(start + 1, end)).join(" ");
  });
}

function headlineFrom(text: string, fallback: string): string {
  const words = cleanText(text).replace(/[.!?]+$/, "").split(" ").filter(Boolean);
  if (!words.length) return fallback;
  const headline = words.slice(0, 8).join(" ");
  return words.length > 8 ? `${headline}…` : headline;
}

const palavrasDe = (texto: string): string[] =>
  cleanText(texto)
    .toLocaleLowerCase("pt-BR")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));

/**
 * Caminho de reserva, usado quando a conversão pelo modelo não está disponível
 * (ver cf-shared/hyperframesQueries).
 *
 * AS PALAVRAS DA CENA VÊM PRIMEIRO, e as do tema só completam. Antes o tema
 * entrava na frente e o corte em quatro termos consumia tudo nele: as três
 * cenas pediam exatamente a mesma busca, e a de-duplicação deixava a segunda e
 * a terceira sem imagem. No melhor caso, uma foto para o vídeo inteiro.
 */
export function sceneSearchQuery(topic: string, sceneText: string): string {
  const combined = cleanText(`${topic} ${sceneText}`);
  const phrases = PHRASE_TRANSLATIONS.filter(([pattern]) => pattern.test(combined)).map(([, translation]) => translation);
  const unique = [...new Set([...palavrasDe(sceneText), ...palavrasDe(topic)])].slice(0, 7);
  const translated = unique.flatMap((word) => (PORTUGUESE_TO_ENGLISH[word] || "").split(" ")).filter(Boolean);
  return [...new Set([...phrases.flatMap((phrase) => phrase.split(" ")), ...translated, ...unique])]
    .slice(0, 4)
    .join(" ") || "professional lifestyle";
}

/**
 * Converte um roteiro em cenas sem chamar nenhum provedor pago. O usuário pode
 * editar tudo depois; esta função só cria um primeiro corte coerente e
 * determinístico para a duração escolhida.
 */
export function planScriptScenes(
  script: string,
  durationSeconds: number,
  options: { topic?: string; brand?: string; cta?: string; logoUrl?: string; sceneCount?: number } = {},
): PlannedScene[] {
  const clean = cleanText(script);
  if (!clean) return [];
  // A montagem com mídias próprias pode pedir uma quantidade exata de cenas.
  // Uma montagem manual pode ter uma única cena; isso é essencial quando a
  // duração final é menor que o tempo escolhido por cena. O template sabe
  // distribuir de uma a dez cenas sem inventar blocos extras.
  const count = Math.min(10, Math.max(1, Math.round(options.sceneCount || recommendedSceneCount(durationSeconds))));
  const chunks = splitIntoChunks(clean, count);
  const topic = cleanText(options.topic || chunks[0] || clean);

  return chunks.map((chunk, index) => {
    const first = index === 0;
    const last = index === count - 1;
    const hasClosingScene = count > 1;
    const fallback = `Cena ${index + 1}`;
    const headline = last && options.cta ? options.cta : (chunk ? headlineFrom(chunk, first ? topic : fallback) : fallback);
    const body = chunk && cleanText(chunk) === cleanText(headline.replace(/…$/, "")) ? "" : chunk;
    return {
      headline,
      body,
      brand: options.brand,
      cta: last ? options.cta : undefined,
      logoUrl: options.logoUrl,
      mediaType: "image",
      mediaFit: "cover",
      overlay: true,
      // Uma cena única continua sendo um vídeo normal, não uma tela de
      // encerramento. O CTA ainda pode aparecer, mas a imagem ocupa a cena.
      layout: last && hasClosingScene ? "closing-card" : LAYOUTS[index % LAYOUTS.length],
      motion: last && hasClosingScene ? "scaleIn" : MOTIONS[index % MOTIONS.length],
      transition: TRANSITIONS_BY_INDEX[index % TRANSITIONS_BY_INDEX.length],
      query: chunk ? sceneSearchQuery(topic, chunk) : "",
    };
  });
}
