// Uma versão do post por rede social.
//
// POR QUE ISTO EXISTE:
//
// Hoje o Criar Post manda o MESMO texto para todas as contas selecionadas.
// Isso é uma perda de qualidade silenciosa, porque as redes não são variações
// de tamanho da mesma coisa — elas têm regras incompatíveis entre si:
//
// • O Instagram não tem link clicável na legenda. Um texto que termina em
//   "confira o link abaixo" pede uma ação impossível lá.
// • O X corta em ~280 caracteres. Um texto pensado para o LinkedIn chega
//   truncado no meio de uma frase.
// • O YouTube é descrição de vídeo, não legenda de foto.
//
// Publicar o mesmo texto nos três significa estar errado em pelo menos dois.
// As regras de cada canal já existem em socialPost.ts (CHANNEL_CTA) — este
// módulo é o que liga essas regras às contas que a pessoa selecionou.
//
// Tudo aqui é função pura: o agrupamento e o prompt são testáveis sem rede,
// que é onde os erros de mapeamento apareceriam.

import { CHANNEL_CTA, type SocialChannel } from "./socialPost";

/**
 * Plataforma como o Zernio a nomeia → canal como as regras a nomeiam.
 *
 * O "twitter" do lado do Zernio virando "x" do nosso lado é justamente o tipo
 * de detalhe que quebra em silêncio se ficar espalhado pelo código.
 */
const PLATFORM_TO_CHANNEL: Record<string, SocialChannel> = {
  instagram: "instagram",
  facebook: "facebook",
  linkedin: "linkedin",
  youtube: "youtube",
  tiktok: "tiktok",
  twitter: "x",
  x: "x",
  pinterest: "pinterest",
};

export function platformToChannel(platform: string | undefined): SocialChannel | null {
  if (!platform) return null;
  return PLATFORM_TO_CHANNEL[platform.trim().toLowerCase()] ?? null;
}

export interface AccountLike {
  _id: string;
  platform?: string;
}

export interface ChannelGroup {
  channel: SocialChannel;
  accountIds: string[];
}

/**
 * Agrupa as contas escolhidas por canal.
 *
 * Duas contas de Instagram entram no mesmo grupo e recebem o mesmo texto —
 * o que muda entre elas é o destino, não a rede. Contas de plataforma
 * desconhecida ficam de fora do agrupamento em vez de virarem um grupo
 * "outros" que receberia um texto adaptado para nada.
 */
export function groupAccountsByChannel(accounts: AccountLike[], selectedIds: string[]): ChannelGroup[] {
  const groups = new Map<SocialChannel, string[]>();

  for (const id of selectedIds) {
    const account = accounts.find((a) => a._id === id);
    const channel = platformToChannel(account?.platform);
    if (!channel) continue;
    groups.set(channel, [...(groups.get(channel) || []), id]);
  }

  return [...groups.entries()].map(([channel, accountIds]) => ({ channel, accountIds }));
}

export interface PublishBatch {
  /** null = o texto base, sem adaptação. */
  channel: SocialChannel | null;
  accountIds: string[];
}

/**
 * Divide as contas selecionadas nas publicações que serão de fato criadas.
 *
 * O Zernio manda um único `content` para todos os destinos de um post, então
 * texto diferente por rede só existe como posts diferentes — um por rede.
 *
 * O detalhe que importa é o último lote: conta cuja rede não tem regra, ou
 * cuja aba ninguém gerou, entra num lote com o texto base. Sem isso ela
 * simplesmente deixaria de publicar, e ninguém veria porque a tela diria
 * "publicado com sucesso".
 */
export function splitPublishBatches(
  accounts: AccountLike[],
  selectedIds: string[],
  variants: Partial<Record<SocialChannel, string>>,
): PublishBatch[] {
  const withVariant = groupAccountsByChannel(accounts, selectedIds).filter((g) =>
    (variants[g.channel] || "").trim(),
  );

  // Sem nenhuma variação, é uma publicação só — exatamente o comportamento de
  // quem nunca tocou no recurso.
  if (withVariant.length === 0) {
    return selectedIds.length > 0 ? [{ channel: null, accountIds: [...selectedIds] }] : [];
  }

  const covered = new Set(withVariant.flatMap((g) => g.accountIds));
  const rest = selectedIds.filter((id) => !covered.has(id));

  return [
    ...withVariant.map((g) => ({ channel: g.channel as SocialChannel | null, accountIds: g.accountIds })),
    ...(rest.length > 0 ? [{ channel: null, accountIds: rest }] : []),
  ];
}

export interface AdaptOptions {
  baseText: string;
  channel: SocialChannel;
  /** Link a incluir, quando o canal aceita link no corpo. */
  linkUrl?: string;
  /** Idioma de saída desejado (ex: "Français (French)", "Kreyòl Ayisyen (Haitian Creole)"). Quando omitido, preserva o idioma do texto original. */
  languagePromptName?: string;
}

/**
 * Prompt que adapta um texto pronto para as regras de um canal.
 *
 * Adaptar, e não reescrever do zero: o texto base é a decisão editorial da
 * pessoa, e um "gere um post sobre isso" jogaria essa decisão fora a cada
 * clique. O modelo recebe o texto e o que aquele canal permite.
 */
export function buildAdaptPrompt(options: AdaptOptions): string {
  const rules = CHANNEL_CTA[options.channel];
  const canLink = rules.linkInBody && !!options.linkUrl;
  const langClause = options.languagePromptName?.trim()
    ? `em ${options.languagePromptName.trim()}`
    : "no mesmo idioma do texto original";

  return [
    `Adapte o texto abaixo para publicar no ${options.channel}. Mantenha a mensagem e as informações — mude o formato, o tamanho e a chamada.`,
    "",
    "TEXTO ORIGINAL:",
    options.baseText.trim(),
    "",
    `REGRA DESTE CANAL: ${rules.instruction}`,
    canLink ? `Inclua este link, exatamente como está: ${options.linkUrl}` : "Não inclua nenhuma URL no texto.",
    `LIMITE: ${rules.maxChars} caracteres.`,
    "",
    `Responda apenas com o texto final do post, ${langClause}, sem Markdown, sem aspas em volta e sem comentários.`,
    "Não invente dado que não esteja no texto original — nem preço, nem número, nem promessa.",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Limpa o que o modelo devolve.
 *
 * Modelos gostam de embrulhar a resposta em aspas ou anunciar o que fizeram
 * ("Aqui está o post adaptado:"). As duas coisas vão publicadas se ninguém
 * tirar.
 */
export function cleanVariantText(raw: string): string {
  let text = (raw || "").trim();

  // Preâmbulo até o primeiro ":" quando a linha inteira é um anúncio curto.
  const firstLine = text.split("\n")[0];
  if (/^(aqui est|segue|claro|post adaptado|vers[ãa]o)/i.test(firstLine) && firstLine.includes(":") && firstLine.length < 120) {
    text = text.slice(text.indexOf("\n") + 1).trim();
  }

  // Aspas envolvendo o texto inteiro.
  if (text.length > 1 && /^["'“]/.test(text) && /["'”]$/.test(text)) {
    text = text.slice(1, -1).trim();
  }
  return text;
}
