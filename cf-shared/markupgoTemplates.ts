// Templates hospedados no MarkupGo (capa, conteúdo e CTA).
//
// Diferente de cf-shared/carouselTemplates.ts, que monta o HTML do slide aqui
// dentro, este módulo aponta para templates que já existem na conta MarkupGo
// do usuário. A gente só manda o ID e as variáveis; o desenho fica lá.
//
// Vantagem: quem edita o layout é o usuário, no editor visual do MarkupGo,
// sem precisar de deploy. Custo: a gente não enxerga o template daqui, então
// não sabe com certeza quais nomes de variável ele usa — ver buildTemplateContext.

export type SlideKind = "cover" | "content" | "cta";

/** Identificador do "template" que, na verdade, delega para o MarkupGo. */
export const MARKUPGO_ENGINE_ID = "markupgo";

/** IDs informados pelo usuário. Servem de padrão e podem ser trocados em Configurações. */
export const DEFAULT_MARKUPGO_TEMPLATE_IDS: Record<SlideKind, string> = {
  cover: "694356c82ff83a025c4b682f",
  content: "6943587b2ff83a025c4b6885",
  cta: "6943597d2ff83a025c4b68bf",
};

/** Nomes usados no armazenamento de chaves (Configurações → /api/keys → KV). */
export const MARKUPGO_TEMPLATE_KEY_NAMES: Record<SlideKind, string> = {
  cover: "markupgo_template_cover",
  content: "markupgo_template_content",
  cta: "markupgo_template_cta",
};

export const SLIDE_KINDS: SlideKind[] = ["cover", "content", "cta"];

export const SLIDE_KIND_LABELS: Record<SlideKind, string> = {
  cover: "Capa",
  content: "Conteúdo",
  cta: "CTA",
};

export interface TemplateSlideOptions {
  type: SlideKind;
  title: string;
  body?: string;
  slideNumber?: number;
  totalSlides?: number;
  accentColor?: string;
  logoUrl?: string;
  ctaText?: string;
  /**
   * Foto do post que deve aparecer neste slide.
   *
   * Sem ela o template renderiza a imagem de exemplo que veio no desenho — foi
   * exatamente isso que fez um carrossel sobre CPU sair com foto de academia.
   */
  imageUrl?: string;
  /** Variáveis extras — vencem sobre as calculadas. É o escape para nomes que não estejam na lista. */
  extra?: Record<string, unknown>;
}

/**
 * Aplica os IDs salvos em Configurações por cima dos padrões.
 *
 * Um valor vazio ou só com espaços é tratado como "não configurado", senão
 * limpar o campo em Configurações mandaria uma string vazia como ID.
 */
export function resolveTemplateIds(
  overrides?: Partial<Record<SlideKind, string | null | undefined>>,
): Record<SlideKind, string> {
  const out = { ...DEFAULT_MARKUPGO_TEMPLATE_IDS };
  for (const kind of SLIDE_KINDS) {
    const value = overrides?.[kind];
    if (typeof value === "string" && value.trim()) out[kind] = value.trim();
  }
  return out;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Monta o objeto de variáveis mandado ao template.
 *
 * O mesmo texto vai em vários nomes de propósito. Os templates são do usuário
 * e a API do MarkupGo não é alcançável deste ambiente, então não dá para
 * descobrir se a capa espera {{title}}, {{titulo}} ou {{headline}}. Variável
 * que o template não usa é simplesmente ignorada na renderização, então o
 * custo de mandar apelidos é zero e o ganho é o template funcionar sem o
 * usuário ter que renomear nada. Se algum campo ficar em branco na imagem, é
 * só passar o nome certo em `extra`, que vence sobre tudo isso.
 */
export function buildTemplateContext(opts: TemplateSlideOptions): Record<string, unknown> {
  const { type, title, body, slideNumber, totalSlides, accentColor, logoUrl, ctaText, imageUrl, extra } = opts;

  // No slide de CTA o texto principal é a chamada; nos outros é o título.
  const headline = (type === "cta" ? ctaText || title : title) || "";
  const secondary = body || "";
  const cta = ctaText || (type === "cta" ? title : "") || "";
  const counter = slideNumber && totalSlides ? `${pad(slideNumber)}/${pad(totalSlides)}` : "";

  const context: Record<string, unknown> = {
    type,
    tipo: type,

    title: headline,
    titulo: headline,
    headline,
    heading: headline,

    subtitle: secondary,
    subtitulo: secondary,
    body: secondary,
    corpo: secondary,
    text: secondary,
    texto: secondary,
    description: secondary,
    descricao: secondary,
    content: secondary,
    conteudo: secondary,

    cta,
    cta_text: cta,
    ctaText: cta,
    chamada: cta,
    button: cta,
    botao: cta,
  };

  if (slideNumber) {
    context.number = slideNumber;
    context.numero = slideNumber;
    context.slide = slideNumber;
    context.index = slideNumber;
  }
  if (totalSlides) {
    context.total = totalSlides;
    context.totalSlides = totalSlides;
    context.total_slides = totalSlides;
  }
  if (counter) {
    context.counter = counter;
    context.contador = counter;
  }
  if (accentColor) {
    context.accent = accentColor;
    context.accentColor = accentColor;
    context.accent_color = accentColor;
    context.color = accentColor;
    context.cor = accentColor;
  }
  if (logoUrl) {
    context.logo = logoUrl;
    context.logoUrl = logoUrl;
    context.logo_url = logoUrl;
  }
  if (imageUrl) {
    // Mesma tática dos apelidos de texto: o template pode chamar a foto de
    // {{image}}, {{imagem}}, {{foto}} ou usá-la como fundo. Mandar por todos
    // os nomes é o que garante que a imagem do post substitua a de exemplo.
    context.image = imageUrl;
    context.imagem = imageUrl;
    context.img = imageUrl;
    context.image_url = imageUrl;
    context.imageUrl = imageUrl;
    context.photo = imageUrl;
    context.foto = imageUrl;
    context.picture = imageUrl;
    context.media = imageUrl;
    context.midia = imageUrl;
    context.src = imageUrl;
    context.thumbnail = imageUrl;
    context.background = imageUrl;
    context.backgroundImage = imageUrl;
    context.background_image = imageUrl;
    context.background_url = imageUrl;
    context.bg = imageUrl;
    context.bgImage = imageUrl;
    context.bg_image = imageUrl;
    context.fundo = imageUrl;
    context.imagemFundo = imageUrl;
    context.imagem_fundo = imageUrl;
    context.imageSrc = imageUrl;
    context.image_src = imageUrl;
    context.image_url_1 = imageUrl;
    context.image1 = imageUrl;
    context.imagem1 = imageUrl;
    context.imagem_url = imageUrl;
    context.photo_url = imageUrl;
    context.foto_url = imageUrl;
    context.banner = imageUrl;
    context.hero = imageUrl;
  }

  return extra ? { ...context, ...extra } : context;
}

/** Papel do slide pela posição: o primeiro é capa, o último é CTA, o resto é conteúdo. */
export function inferSlideKind(index: number, total: number): SlideKind {
  if (index === 0) return "cover";
  if (total > 1 && index === total - 1) return "cta";
  return "content";
}
