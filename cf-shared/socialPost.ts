// Post por rede social a partir do artigo — com a CTA que cada canal aceita.
//
// A regra que este arquivo existe para impor: NÃO se publica a mesma chamada
// em todas as redes. Não é questão de estilo, é de funcionamento:
//
// • Instagram no feed não tem link clicável na legenda. Escrever "clique no
//   link acima" ali produz um post que pede uma ação impossível.
// • A Meta reduz o alcance de post com link externo no Facebook, mas o link
//   ainda funciona — vale usar, sabendo do custo.
// • YouTube põe o link na descrição, onde ele é clicável de verdade.
// • Carrossel só tem espaço de CTA no último slide.
//
// Cada canal recebe a instrução do que É possível ali, e o prompt é montado
// com ela dentro. Sem isso, o modelo escreve "link na bio" para o YouTube e
// "link abaixo" para o Instagram, e os dois saem errados.

export type SocialChannel = "instagram" | "facebook" | "linkedin" | "youtube" | "tiktok" | "x" | "pinterest";

export interface ChannelCta {
  /** Se o link pode ir no corpo do texto publicado. */
  linkInBody: boolean;
  /** Como a chamada deve ser escrita neste canal. */
  instruction: string;
  /** Limite prático de caracteres do texto. */
  maxChars: number;
}

export const CHANNEL_CTA: Record<SocialChannel, ChannelCta> = {
  instagram: {
    linkInBody: false,
    instruction:
      "O Instagram não deixa link clicável na legenda do feed. A chamada tem que mandar para o link da bio — nunca escreva 'clique no link acima' nem cole a URL.",
    maxChars: 2200,
  },
  facebook: {
    linkInBody: true,
    instruction:
      "O link pode ir no fim do texto. Escreva a chamada com o link logo depois; evite 'link na bio', que não faz sentido aqui.",
    maxChars: 2000,
  },
  linkedin: {
    linkInBody: true,
    instruction: "Tom profissional. O link vai no fim do texto, precedido de uma frase que justifique o clique.",
    maxChars: 2000,
  },
  youtube: {
    linkInBody: true,
    instruction: "Este texto é a descrição do vídeo. O link vai nas primeiras linhas, onde fica visível antes do 'mostrar mais'.",
    maxChars: 4500,
  },
  tiktok: {
    linkInBody: false,
    instruction:
      "O TikTok não tem link clicável na legenda. Mande para o link do perfil, com uma frase curta — nunca cole a URL.",
    maxChars: 2000,
  },
  x: {
    linkInBody: true,
    instruction: "Texto muito curto e direto. O link entra no fim e conta no limite de caracteres.",
    maxChars: 270,
  },
  pinterest: {
    linkInBody: true,
    instruction: "Descrição rica em palavra-chave. O link do destino acompanha o Pin.",
    maxChars: 480,
  },
};

/** Como o canal se chama para quem lê o aviso — "x" e "tiktok" não servem. */
export const CHANNEL_LABEL: Record<SocialChannel, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  tiktok: "TikTok",
  x: "X",
  pinterest: "Pinterest",
};

export interface SocialPostBrief {
  channel: SocialChannel;
  articleTitle: string;
  /** A resposta rápida do artigo é o melhor resumo que já existe pronto. */
  summary: string;
  ctaUrl?: string;
  /** Quando o link não rastreia, o post sai sem CTA de compra em vez de com um link morto. */
  ctaProblem?: string;
  productName?: string;
}

export function buildSocialPostPrompt(brief: SocialPostBrief): string {
  const rules = CHANNEL_CTA[brief.channel];
  const canLink = rules.linkInBody && !!brief.ctaUrl && !brief.ctaProblem;

  return [
    `Escreva um post para ${brief.channel} a partir deste artigo.`,
    `Título do artigo: "${brief.articleTitle}"`,
    brief.productName ? `Produto: ${brief.productName}` : "",
    `Resumo: ${brief.summary}`,
    "",
    `Regra de chamada deste canal: ${rules.instruction}`,
    canLink ? `Use este link exatamente como está: ${brief.ctaUrl}` : "Não inclua nenhuma URL no texto.",
    `Limite: ${rules.maxChars} caracteres.`,
    "",
    "Escreva em português do Brasil, em texto puro, sem Markdown. Comece com um gancho de uma linha. Termine com a chamada.",
    "Não invente preço, desconto, nota ou quantidade de vendas.",
    "Se o post for sobre produto com link pago, inclua uma marcação de publicidade curta, como '#publicidade'.",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Corta no limite do canal sem cortar palavra no meio.
 *
 * O modelo estoura o limite com frequência, e um post cortado em "compre ago"
 * é pior do que um post um pouco mais curto.
 */
export function trimToChannel(text: string, channel: SocialChannel): string {
  const max = CHANNEL_CTA[channel].maxChars;
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd();
}

/**
 * Confere se o post respeita a regra do canal.
 *
 * O erro que isso pega é o mais comum e o mais invisível: URL colada numa
 * legenda de Instagram ou TikTok, onde ela não é clicável e só ocupa espaço
 * pedindo uma ação que não existe.
 */
export function checkChannelRules(text: string, channel: SocialChannel): string[] {
  const problems: string[] = [];
  const rules = CHANNEL_CTA[channel];
  const hasUrl = /https?:\/\/\S+/i.test(text);

  const nome = CHANNEL_LABEL[channel];

  if (!rules.linkInBody && hasUrl) {
    problems.push(`${nome} não tem link clicável na legenda — a URL no texto não leva a lugar nenhum.`);
  }
  if (text.trim().length > rules.maxChars) {
    problems.push(`O texto passa do limite de ${rules.maxChars} caracteres do ${nome}.`);
  }
  return problems;
}
