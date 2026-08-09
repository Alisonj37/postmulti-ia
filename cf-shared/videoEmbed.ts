// Vídeo dentro do artigo.
//
// Três caminhos possíveis, e este módulo cobre os dois que não dependem de
// renderização: colar o link de um vídeo que já existe, ou marcar que o vídeo
// vem depois. A geração automática fica para uma fase própria — ela custa
// tempo de máquina e dinheiro por artigo, e não pode virar efeito colateral de
// clicar em "gerar".
//
// O embed é montado aqui, e não colando a URL crua no HTML, por dois motivos
// práticos:
//
// 1. Um link de YouTube colado no corpo do post não vira player em todo tema —
//    o oEmbed do WordPress depende de o link estar sozinho numa linha e de o
//    tema não interferir. Um <iframe> explícito funciona em qualquer tema.
// 2. Vídeo é a coisa mais pesada de uma página de review. Sem
//    loading="lazy" e sem proporção fixa, ele derruba o LCP e causa salto de
//    layout — os dois pesam no ranqueamento, que é justamente o que o artigo
//    está tentando conquistar.

export type VideoProvider = "youtube" | "vimeo" | "file" | "desconhecido";

export interface VideoEmbed {
  provider: VideoProvider;
  /** Id do vídeo no provedor, quando existe. */
  id?: string;
  /** HTML pronto para entrar no artigo. */
  html: string;
}

/** Marcador invisível para achar depois os posts que ainda esperam o vídeo. */
export const VIDEO_PENDING_MARKER = "<!-- pmia:video-pendente -->";

function hostOf(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Id do vídeo no YouTube, cobrindo as quatro formas que as pessoas colam:
 * watch?v=, youtu.be/, /shorts/ e /embed/.
 */
export function youtubeId(url: string): string | null {
  const host = hostOf(url);
  if (!host) return null;
  try {
    const u = new URL(url.trim());
    if (host === "youtu.be") {
      const id = u.pathname.slice(1).split("/")[0];
      return /^[\w-]{11}$/.test(id) ? id : null;
    }
    if (host !== "youtube.com" && host !== "m.youtube.com" && host !== "youtube-nocookie.com") return null;

    const v = u.searchParams.get("v");
    if (v && /^[\w-]{11}$/.test(v)) return v;

    const m = u.pathname.match(/\/(?:shorts|embed|v)\/([\w-]{11})/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export function vimeoId(url: string): string | null {
  const host = hostOf(url);
  if (host !== "vimeo.com" && host !== "player.vimeo.com") return null;
  const m = url.match(/vimeo\.com\/(?:video\/)?(\d{6,})/);
  return m ? m[1] : null;
}

function isVideoFile(url: string): boolean {
  return !!hostOf(url) && /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url);
}

/**
 * Envelope de proporção fixa.
 *
 * O padding-top de 56.25% é o 16:9 — reservar a altura antes de o player
 * carregar é o que impede o texto de pular quando o iframe aparece.
 */
function responsiveFrame(inner: string): string {
  return `<div class="pmia-video" style="position:relative;padding-top:56.25%;margin:1.5em 0;">${inner}</div>`;
}

const FRAME_STYLE = 'style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;"';

/**
 * Transforma o link colado no HTML do player.
 *
 * Devolve null — e não um bloco quebrado — quando o link não é de vídeo
 * reconhecido. Publicar um iframe apontando para uma página qualquer entrega
 * um retângulo em branco no meio do artigo, que é pior do que artigo nenhum.
 */
export function buildVideoEmbed(url: string): VideoEmbed | null {
  const clean = url.trim();
  if (!clean) return null;

  const yt = youtubeId(clean);
  if (yt) {
    // youtube-nocookie não instala rastreadores até o play — menos consentimento
    // a gerenciar, e o player é o mesmo.
    return {
      provider: "youtube",
      id: yt,
      html: responsiveFrame(
        `<iframe ${FRAME_STYLE} src="https://www.youtube-nocookie.com/embed/${yt}" title="Vídeo do review" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`,
      ),
    };
  }

  const vm = vimeoId(clean);
  if (vm) {
    return {
      provider: "vimeo",
      id: vm,
      html: responsiveFrame(
        `<iframe ${FRAME_STYLE} src="https://player.vimeo.com/video/${vm}" title="Vídeo do review" loading="lazy" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`,
      ),
    };
  }

  if (isVideoFile(clean)) {
    // Arquivo direto (o próprio vídeo editado no app, por exemplo): player
    // nativo, sem iframe e sem terceiros.
    const safe = clean.replace(/"/g, "&quot;");
    return {
      provider: "file",
      html: `<video class="pmia-video" src="${safe}" controls preload="metadata" playsinline style="width:100%;margin:1.5em 0;"></video>`,
    };
  }

  return null;
}

/** Mensagem para quem colou um link que não vira vídeo. */
export const VIDEO_URL_HELP =
  "Não reconheci esse link como vídeo. Cole o endereço de um vídeo do YouTube, do Vimeo, ou o link direto de um arquivo .mp4.";
