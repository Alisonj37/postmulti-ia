// Preflight do Criar Post — o que precisa estar certo ANTES de publicar.
//
// POR QUE ISTO EXISTE:
//
// As checagens já existiam, mas espalhadas: cada uma era um `toast` disparado
// no clique de publicar, uma de cada vez. Quem tinha três problemas descobria
// um, consertava, clicava de novo, descobria o segundo. E o aviso sumia da
// tela em segundos, junto com a instrução de como consertar.
//
// Aqui elas viram uma lista só, visível enquanto o post está sendo escrito,
// com a mesma separação que o Content Studio já usa:
//
// • BLOQUEIO é o que faz a publicação falhar ou sair errada. O botão desliga.
// • AVISO é o que deixa o post pior, mas continua sendo decisão de quem
//   publica. Transformar tudo em bloqueio faria a pessoa procurar como
//   desligar a checagem, que é o pior resultado possível.
//
// Função pura: dá para conferir cada regra sem abrir a tela, que é onde um
// bloqueio errado (impedindo um post legítimo) passaria despercebido.

import { checkChannelRules, type SocialChannel } from "./socialPost";
import type { MediaKind } from "./postTypeInference";
import type { PreflightIssue } from "./preflight";

export type { PreflightIssue, PreflightLevel } from "./preflight";
export { hasBlockers } from "./preflight";

/** O Instagram recusa legenda com mais de 30 hashtags. */
export const MAX_HASHTAGS = 30;

export interface ChannelText {
  channel: SocialChannel;
  /** O texto que ESTE canal vai receber — a variação dele, ou o texto base. */
  text: string;
}

export interface ComposePreflightInput {
  /** Texto base já composto (conteúdo + CTA + hashtags). */
  content: string;
  /** Quantos perfis estão marcados. */
  accountCount: number;
  /** Um item por canal que vai receber post, com o texto dele. */
  channelTexts: ChannelText[];
  mediaKind: MediaKind;
  /** Nomes das plataformas escolhidas ("Instagram", "YouTube"…). */
  platformNames: string[];
  /** Algum formato escolhido exige vídeo (Reels, Shorts, TikTok…). */
  requiresVideo: boolean;
  isCarousel: boolean;
  /** Story (Facebook/Instagram): não exige texto e sempre exige mídia. */
  isStory?: boolean;
  carouselSlideCount: number;
  hashtagCount: number;
  /** "now" = publicar agora; "schedule" = agendar. */
  intent: "now" | "schedule";
  /** Data escolhida para agendamento, quando houver. */
  scheduledAt?: Date | null;
  now?: Date;
}

export function runComposePreflight(input: ComposePreflightInput): PreflightIssue[] {
  const issues: PreflightIssue[] = [];

  if (!input.content.trim() && !input.isStory) {
    issues.push({ level: "block", message: "O post está sem texto." });
  }
  if (input.accountCount === 0) {
    issues.push({ level: "block", message: "Escolha pelo menos um perfil para publicar." });
  }

  // Carrossel aqui são os slides desenhados no CarouselBuilder: sem eles
  // prontos, a publicação sai sem as imagens.
  if (input.isCarousel && input.carouselSlideCount < 2) {
    issues.push({
      level: "block",
      message: `O formato é carrossel e há ${input.carouselSlideCount} slide(s) pronto(s). Gere o carrossel (mínimo 2) ou troque o formato.`,
    });
  }

  // A Meta não aceita post de feed no Instagram nem Story (Facebook/Instagram) sem mídia.
  // Quando o formato já exige vídeo, o aviso abaixo diz a mesma coisa com mais
  // precisão; repetir os dois só encheria o painel.
  const faltaVideoDoFormato = input.requiresVideo && input.mediaKind !== "video";
  if (input.isStory && input.mediaKind === "none" && !faltaVideoDoFormato) {
    issues.push({
      level: "block",
      message: "Um Story exige uma imagem ou vídeo — anexe da galeria, escolha na biblioteca ou gere com IA.",
    });
  } else if (input.platformNames.includes("Instagram") && input.mediaKind === "none" && !faltaVideoDoFormato) {
    issues.push({
      level: "block",
      message: "O Instagram exige uma imagem ou vídeo. Anexe da galeria, escolha na biblioteca ou gere com IA.",
    });
  }

  if (faltaVideoDoFormato) {
    issues.push({
      level: "block",
      message:
        input.mediaKind === "none"
          ? "O formato escolhido exige vídeo e não há nenhum anexado."
          : "O formato escolhido exige vídeo, mas a mídia anexada é imagem. Anexe um vídeo ou troque o formato.",
    });
  }

  if (input.intent === "schedule") {
    if (!input.scheduledAt) {
      issues.push({ level: "block", message: "Escolha a data do agendamento." });
    } else if (input.scheduledAt.getTime() <= (input.now ?? new Date()).getTime()) {
      // Horário no passado é o engano de sempre: escolher a data de hoje e
      // deixar a hora padrão que já passou.
      issues.push({
        level: "block",
        message: "O horário do agendamento já passou. Escolha um horário no futuro.",
      });
    }
  }

  // As regras de cada canal: URL numa legenda sem link clicável, texto acima
  // do limite. São avisos porque o post ainda vai — só vai pior.
  for (const { channel, text } of input.channelTexts) {
    for (const problem of checkChannelRules(text, channel)) {
      issues.push({ level: "warn", message: problem });
    }
  }

  if (input.platformNames.includes("Instagram") && input.hashtagCount > MAX_HASHTAGS) {
    issues.push({
      level: "warn",
      message: `São ${input.hashtagCount} hashtags e o Instagram aceita no máximo ${MAX_HASHTAGS} por legenda.`,
    });
  }

  return issues;
}

/** Primeiro bloqueio, para explicar em uma linha por que o botão não publica. */
export function firstBlocker(issues: PreflightIssue[]): string | null {
  return issues.find((i) => i.level === "block")?.message ?? null;
}
