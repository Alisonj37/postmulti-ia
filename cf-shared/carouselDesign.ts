// Sistema de design editorial dos slides de carrossel — "Índice Vertical".
// A filosofia está em docs/carousel-design-philosophy.md.
//
// Por que existe, se já havia cf-shared/carouselTemplates.ts: aqueles quatro
// templates centralizam título e subtítulo e repetem a mesma arquitetura em
// todos os slides. É a composição que não decide nada — e foi exatamente o que
// o usuário chamou de genérico.
//
// Aqui a coerência não vem de repetir o layout, e sim da paleta fechada, da
// mesma família tipográfica e do mesmo sistema de marcadores discretos em
// todas as páginas. A estrutura muda a cada slide; a linguagem, nunca.
//
// Puro string-building, sem DOM: o mesmo arquivo serve o navegador
// (CarouselBuilder) e o worker (ferramenta MCP generate_carousel).

import type { SlideKind } from "./markupgoTemplates";

export const CANVAS = 1080;
const MARGIN = 88;

// ─────────────────────────────────────────────────────────── temas

export interface DesignTheme {
  id: string;
  name: string;
  emoji: string;
  description: string;
  /** Fundo da peça. */
  bg: string;
  /** Superfície de placa/campo, um degrau acima do fundo. */
  surface: string;
  /** Tinta principal. */
  ink: string;
  /** Tinta secundária, para corpo e etiquetas. */
  inkSoft: string;
  /** Acento. Aparece em menos de 8% da superfície — é pontuação, não preenchimento. */
  accent: string;
  /** Filetes e réguas. */
  rule: string;
  /** Claro ou escuro, para decidir o véu sobre as fotos. */
  dark: boolean;
}

export const DESIGN_THEMES: DesignTheme[] = [
  {
    id: "noir",
    name: "Noir Vermelhão",
    emoji: "◼",
    description: "Preto profundo, vermelhão pontual, tipografia condensada",
    bg: "#0B0B0C",
    surface: "#141416",
    ink: "#F4F1EC",
    inkSoft: "#9E9A93",
    accent: "#FF4D2E",
    rule: "#2A2A2D",
    dark: true,
  },
  {
    id: "paper",
    name: "Papel Editorial",
    emoji: "◻",
    description: "Papel quente, verde profundo, ar de revista impressa",
    bg: "#EFE9DE",
    surface: "#E4DCCD",
    ink: "#17150F",
    inkSoft: "#6B6357",
    accent: "#1B4D3E",
    rule: "#CFC5B2",
    dark: false,
  },
  {
    id: "cobalt",
    name: "Cobalto",
    emoji: "◆",
    description: "Azul denso com âmbar — técnico e noturno",
    bg: "#071A3C",
    surface: "#0C2650",
    ink: "#EAF1FF",
    inkSoft: "#8FA6CC",
    accent: "#FFC53D",
    rule: "#173463",
    dark: true,
  },
  {
    id: "clay",
    name: "Terracota",
    emoji: "▲",
    description: "Areia clara e barro queimado, contraste seco",
    bg: "#E9E2D6",
    surface: "#DED4C3",
    ink: "#241A12",
    inkSoft: "#7A6B5B",
    accent: "#C1440E",
    rule: "#C9BDA8",
    dark: false,
  },
  {
    id: "signal",
    name: "Sinal",
    emoji: "●",
    description: "Grafite frio com verde-sinal, leitura de instrumento",
    bg: "#101211",
    surface: "#181B1A",
    ink: "#EFF3F0",
    inkSoft: "#8E9995",
    accent: "#4ADE80",
    rule: "#262B29",
    dark: true,
  },
];

/**
 * O tema de um id.
 *
 * `extra` existe para o KIT DE MARCA: um tema montado das cores do cliente não
 * mora nesta lista fixa — ele nasce em tempo de execução, por perfil. Sem este
 * parâmetro, escolher "Minha marca" cairia silenciosamente no primeiro tema da
 * lista, e o carrossel sairia com a cor do aplicativo em vez da cor da marca.
 */
export function getDesignTheme(id?: string, extra?: DesignTheme | null): DesignTheme {
  if (extra && extra.id === id) return extra;
  return DESIGN_THEMES.find((t) => t.id === id) || DESIGN_THEMES[0];
}

// ─────────────────────────────────────────────────── tipografia

// Carregadas por @import porque a renderização acontece num navegador
// headless (MarkupGo) que busca recursos remotos. Os fallbacks existem para o
// caso de a fonte não chegar a tempo — a peça degrada, mas não quebra.
const FONT_IMPORT =
  "@import url('https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@400;700;900&family=Instrument+Serif:ital@0;1&family=IBM+Plex+Mono:wght@400;500&display=swap');";

const DISPLAY = "'Big Shoulders Display','Oswald','Arial Narrow',sans-serif";
const SERIF = "'Instrument Serif','Times New Roman',Georgia,serif";
const MONO = "'IBM Plex Mono','SF Mono',Menlo,monospace";

// ─────────────────────────────────────────────────────── utilidades

/**
 * Escapa o texto antes de entrar no HTML.
 *
 * Os templates antigos interpolavam o conteúdo cru: um "<" no post virava
 * marcação e destruía o slide silenciosamente.
 */
export function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Limita o texto a N linhas sem estourar a caixa — cinto de segurança do layout. */
function clampLines(n: number): string {
  return `display:-webkit-box;-webkit-line-clamp:${n};-webkit-box-orient:vertical;overflow:hidden;`;
}

/**
 * Entrelinhamento mínimo dos títulos em caixa alta.
 *
 * Abaixo disto o acento de "CÉREBRO" sobe acima da caixa de linha e o
 * overflow:hidden do clamp o decepa — em português isso não é detalhe. Medido
 * renderizando: 0.88 corta, 0.98 não. 1.0 dá margem de segurança e continua
 * apertado numa fonte condensada.
 */
const DISPLAY_LEADING = "1.0";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/**
 * Escala do título conforme o comprimento.
 *
 * Um tamanho fixo é o que faz título curto parecer perdido e título longo
 * estourar a caixa. A curva é generosa com o gesto e recua só quando precisa.
 */
function displaySize(text: string, max: number, min: number): number {
  const len = text.trim().length;
  if (len <= 18) return max;
  if (len >= 90) return min;
  return Math.round(max - ((len - 18) / 72) * (max - min));
}

// ────────────────────────────────────────── opções e assinatura

export interface DesignSlideOptions {
  /** Tema vindo do kit de marca, montado em tempo de execução. Ver getDesignTheme. */
  temaExtra?: DesignTheme | null;
  type: SlideKind;
  title: string;
  body?: string;
  slideNumber?: number;
  totalSlides?: number;
  /** Foto do post para este slide. */
  imageUrl?: string;
  ctaText?: string;
  /** Assinatura discreta no rodapé, ex: "@suamarca". */
  brand?: string;
  themeId?: string;
  /** Força um layout específico em vez do rodízio. */
  layoutId?: string;
}

/**
 * Marcadores que se repetem em todas as peças: etiqueta, número de série e
 * régua de rodapé. São eles — e não o layout — que costuram a sequência.
 */
function chrome(o: DesignSlideOptions, t: DesignTheme, label: string, tone: "base" | "light" = "base"): string {
  const n = o.slideNumber || 1;
  const total = o.totalSlides || 1;
  const brand = o.brand ? esc(o.brand) : "";

  // Sobre foto ou sobre a faixa de acento, a tinta do tema desaparece — o
  // número de série chegou a sumir dentro do próprio acento. Aí a assinatura
  // vira branca, mantendo a leitura sem trocar de linguagem.
  const soft = tone === "light" ? "rgba(255,255,255,0.74)" : t.inkSoft;
  const strong = tone === "light" ? "#FFFFFF" : t.accent;
  const tickA = tone === "light" ? "rgba(255,255,255,0.92)" : t.accent;
  const tickB = tone === "light" ? "rgba(255,255,255,0.34)" : t.rule;

  const ticks = Array.from({ length: 24 }, (_, i) => {
    const tall = i % 6 === 0;
    return `<span style="width:1px;height:${tall ? 10 : 5}px;background:${tall ? tickA : tickB};display:block;"></span>`;
  }).join("");

  return `
  <div style="position:absolute;top:${MARGIN - 30}px;left:${MARGIN}px;right:${MARGIN}px;display:flex;justify-content:space-between;align-items:center;font-family:${MONO};font-size:12px;letter-spacing:0.24em;text-transform:uppercase;color:${soft};">
    <span>${esc(label)}</span>
    <span style="color:${strong};">n.º ${pad2(n)} / ${pad2(total)}</span>
  </div>
  <div style="position:absolute;bottom:${MARGIN - 34}px;left:${MARGIN}px;right:${MARGIN}px;">
    <div style="display:flex;justify-content:space-between;align-items:flex-end;height:10px;margin-bottom:10px;">${ticks}</div>
    <div style="display:flex;justify-content:space-between;font-family:${MONO};font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${soft};">
      <span>${brand}</span>
      <span>${pad2(n)}</span>
    </div>
  </div>`;
}

function frame(t: DesignTheme, inner: string, grain = true): string {
  const texture = grain
    ? `<div style="position:absolute;inset:0;background-image:radial-gradient(${hexToRgba(t.ink, 0.05)} 1px,transparent 1px);background-size:4px 4px;pointer-events:none;"></div>`
    : "";
  return `<style>${FONT_IMPORT}</style>
<div style="position:relative;width:100%;height:100%;background:${t.bg};overflow:hidden;box-sizing:border-box;">
  ${texture}
  ${inner}
</div>`;
}

/**
 * Véu sobre a foto: garante contraste do texto e tinge a imagem com a paleta.
 *
 * O véu neutro resolvia só o contraste — e aí capa e fecho, que sangram a
 * foto de borda a borda, saíam idênticos nos cinco temas: a escolha da paleta
 * simplesmente não chegava neles. Agora o degradê usa a cor do tema e uma
 * lavagem de acento, então a sequência inteira se reconhece como a mesma peça.
 *
 * Em temas claros o degradê continua escuro (senão o texto branco some), mas
 * a lavagem de acento mantém a identidade.
 */
function scrim(t: DesignTheme, from = 0.94): string {
  const base = t.dark ? t.bg : "#1A1712";
  return (
    `linear-gradient(180deg, ${hexToRgba(base, 0.34)} 0%, ${hexToRgba(base, 0.55)} 42%, ${hexToRgba(base, from)} 100%),` +
    `linear-gradient(0deg, ${hexToRgba(t.accent, 0.16)}, ${hexToRgba(t.accent, 0.16)})`
  );
}

function photo(url: string, style: string): string {
  return `<div style="${style}background-image:url('${esc(url)}');background-size:cover;background-position:center;"></div>`;
}

// ───────────────────────────────────────────────────────── layouts

type LayoutFn = (o: DesignSlideOptions, t: DesignTheme) => string;

/** CAPA — foto sangrando, título monumental embaixo. */
const monolith: LayoutFn = (o, t) => {
  const size = displaySize(o.title, 132, 74);
  const img = o.imageUrl
    ? photo(o.imageUrl, "position:absolute;inset:0;")
    : `<div style="position:absolute;inset:0;background:linear-gradient(150deg,${t.surface},${t.bg});"></div>`;

  return frame(
    t,
    `${img}
  <div style="position:absolute;inset:0;background:${scrim(t)};"></div>
  <div style="position:absolute;left:${MARGIN}px;right:${MARGIN}px;bottom:${MARGIN + 52}px;">
    <div style="width:64px;height:3px;background:${t.accent};margin-bottom:26px;"></div>
    <h1 style="margin:0;font-family:${DISPLAY};font-weight:900;font-size:${size}px;line-height:${DISPLAY_LEADING};letter-spacing:-0.015em;text-transform:uppercase;color:#FFFFFF;${clampLines(4)}">${esc(o.title)}</h1>
    ${o.body ? `<p style="margin:24px 0 0;max-width:74%;font-family:${SERIF};font-size:27px;line-height:1.38;color:rgba(255,255,255,0.82);${clampLines(2)}">${esc(o.body)}</p>` : ""}
  </div>
  ${chrome(o, t, "abertura", "light")}`,
    false,
  );
};

/** CAPA sem foto — placa emoldurada e título em serif. */
const aperture: LayoutFn = (o, t) => {
  const size = displaySize(o.title, 104, 60);
  return frame(
    t,
    `<div style="position:absolute;left:${MARGIN}px;top:186px;width:${CANVAS - MARGIN * 2}px;height:392px;">
     <div style="position:absolute;inset:0;border:1px solid ${t.rule};background:${t.surface};"></div>
     <div style="position:absolute;left:18px;top:18px;right:-18px;bottom:-18px;border:1px solid ${t.accent};opacity:0.55;"></div>
     <div style="position:absolute;left:44px;right:44px;top:50%;transform:translateY(-50%);">
       <p style="margin:0;font-family:${MONO};font-size:12px;letter-spacing:0.32em;text-transform:uppercase;color:${t.accent};">ensaio</p>
       <h1 style="margin:18px 0 0;font-family:${DISPLAY};font-weight:900;font-size:${size}px;line-height:${DISPLAY_LEADING};letter-spacing:-0.01em;text-transform:uppercase;color:${t.ink};${clampLines(3)}">${esc(o.title)}</h1>
     </div>
   </div>
   ${o.body ? `<p style="position:absolute;left:${MARGIN}px;top:632px;width:640px;margin:0;font-family:${SERIF};font-size:30px;line-height:1.4;color:${t.inkSoft};${clampLines(4)}">${esc(o.body)}</p>` : ""}
   <div style="position:absolute;right:${MARGIN}px;top:640px;width:150px;height:150px;border:1px solid ${t.rule};display:flex;align-items:center;justify-content:center;">
     <div style="width:52px;height:52px;border-radius:50%;border:2px solid ${t.accent};"></div>
   </div>
   ${chrome(o, t, "abertura")}`,
  );
};

/** CONTEÚDO — algarismo monumental à esquerda, texto à direita. */
const ledger: LayoutFn = (o, t) => {
  const n = pad2(o.slideNumber ? o.slideNumber - 1 : 1);
  return frame(
    t,
    `<div style="position:absolute;left:${MARGIN}px;top:190px;">
     <!-- 0.74 aqui é seguro: são algarismos, não carregam acento, e a caixa não é clampada. -->
     <span style="font-family:${DISPLAY};font-weight:900;font-size:260px;line-height:0.74;color:transparent;-webkit-text-stroke:2px ${t.accent};">${n}</span>
   </div>
   <div style="position:absolute;left:${MARGIN}px;top:470px;width:${CANVAS - MARGIN * 2}px;height:1px;background:${t.rule};"></div>
   <div style="position:absolute;left:${MARGIN}px;right:${MARGIN}px;bottom:198px;">
     <h2 style="margin:0;font-family:${DISPLAY};font-weight:700;font-size:${displaySize(o.title, 82, 52)}px;line-height:${DISPLAY_LEADING};letter-spacing:-0.01em;text-transform:uppercase;color:${t.ink};${clampLines(3)}">${esc(o.title)}</h2>
     ${o.body ? `<p style="margin:30px 0 0;width:80%;font-family:${SERIF};font-size:31px;line-height:1.46;color:${t.inkSoft};${clampLines(5)}">${esc(o.body)}</p>` : ""}
   </div>
   ${o.imageUrl ? photo(o.imageUrl, `position:absolute;right:${MARGIN}px;top:190px;width:300px;height:230px;filter:grayscale(1) contrast(1.1);opacity:0.9;`) : ""}
   ${o.imageUrl ? `<div style="position:absolute;right:${MARGIN}px;top:190px;width:300px;height:230px;border:1px solid ${t.rule};mix-blend-mode:normal;"></div>` : ""}
   ${chrome(o, t, "registro")}`,
  );
};

/** CONTEÚDO — placa fotográfica com régua, legenda embaixo. */
const specimen: LayoutFn = (o, t) => {
  const plate = o.imageUrl
    ? photo(o.imageUrl, `position:absolute;left:${MARGIN}px;top:170px;width:${CANVAS - MARGIN * 2}px;height:430px;`)
    : `<div style="position:absolute;left:${MARGIN}px;top:170px;width:${CANVAS - MARGIN * 2}px;height:430px;background:${t.surface};"></div>`;

  const ruler = Array.from({ length: 40 }, (_, i) =>
    `<span style="width:1px;height:${i % 5 === 0 ? 12 : 6}px;background:${t.rule};display:block;"></span>`,
  ).join("");

  return frame(
    t,
    `${plate}
   <div style="position:absolute;left:${MARGIN}px;top:170px;width:${CANVAS - MARGIN * 2}px;height:430px;border:1px solid ${hexToRgba(t.ink, 0.18)};"></div>
   <div style="position:absolute;left:${MARGIN - 10}px;top:160px;width:26px;height:26px;border-left:2px solid ${t.accent};border-top:2px solid ${t.accent};"></div>
   <div style="position:absolute;right:${MARGIN - 10}px;top:594px;width:26px;height:26px;border-right:2px solid ${t.accent};border-bottom:2px solid ${t.accent};"></div>
   <div style="position:absolute;left:${MARGIN}px;top:622px;width:${CANVAS - MARGIN * 2}px;display:flex;justify-content:space-between;align-items:flex-start;">${ruler}</div>
   <div style="position:absolute;left:${MARGIN}px;right:${MARGIN}px;top:672px;">
     <p style="margin:0;font-family:${MONO};font-size:12px;letter-spacing:0.3em;text-transform:uppercase;color:${t.accent};">prancha ${pad2(o.slideNumber || 1)}</p>
     <h2 style="margin:16px 0 0;font-family:${DISPLAY};font-weight:700;font-size:${displaySize(o.title, 72, 46)}px;line-height:${DISPLAY_LEADING};text-transform:uppercase;color:${t.ink};${clampLines(2)}">${esc(o.title)}</h2>
     ${o.body ? `<p style="margin:20px 0 0;width:86%;font-family:${SERIF};font-size:28px;line-height:1.42;color:${t.inkSoft};${clampLines(3)}">${esc(o.body)}</p>` : ""}
   </div>
   ${chrome(o, t, "prancha")}`,
  );
};

/** CONTEÚDO — quase vazio, o texto como citação. É o respiro da sequência. */
const field: LayoutFn = (o, t) => {
  const quote = o.body || o.title;
  return frame(
    t,
    // A foto sobe para o alto, ao lado da etiqueta, e a citação ocupa o centro
    // óptico. Com a foto no rodapé, sobravam dois vazios soltos — um acima e
    // outro abaixo do texto — e o slide lia como página inacabada.
    `<div style="position:absolute;left:${MARGIN}px;top:186px;display:flex;gap:26px;align-items:stretch;width:520px;">
     <div style="width:2px;background:${t.accent};flex:none;"></div>
     <p style="margin:0;font-family:${MONO};font-size:13px;letter-spacing:0.28em;text-transform:uppercase;line-height:1.9;color:${t.inkSoft};${clampLines(3)}">${esc(o.title)}</p>
   </div>
   ${o.imageUrl ? photo(o.imageUrl, `position:absolute;right:${MARGIN}px;top:180px;width:212px;height:212px;filter:grayscale(1);opacity:0.82;`) : ""}
   ${o.imageUrl ? `<div style="position:absolute;right:${MARGIN}px;top:180px;width:212px;height:212px;border:1px solid ${t.rule};"></div>` : ""}
   <p style="position:absolute;left:${MARGIN}px;right:${MARGIN + 40}px;top:58%;transform:translateY(-50%);margin:0;font-family:${SERIF};font-style:italic;font-size:${displaySize(quote, 76, 42)}px;line-height:1.28;color:${t.ink};${clampLines(6)}">${esc(quote)}</p>
   <div style="position:absolute;left:${MARGIN}px;bottom:${MARGIN + 30}px;width:150px;height:1px;background:${t.rule};"></div>
   ${chrome(o, t, "intervalo")}`,
  );
};

/** CONTEÚDO — faixa de cor com o título, foto em tira embaixo. */
const band: LayoutFn = (o, t) => {
  return frame(
    t,
    // A faixa segura o texto inteiro e a foto sangra até a borda de baixo.
    // Antes o corpo ficava espremido entre a foto e a régua de rodapé, com
    // menos de 60px de respiro — o tipo de aperto que denuncia gabarito.
    `<div style="position:absolute;left:0;top:0;right:0;height:612px;background:${t.accent};"></div>
   <div style="position:absolute;left:0;top:0;right:0;height:612px;background:${hexToRgba(t.bg, 0.16)};"></div>
   <div style="position:absolute;left:${MARGIN}px;right:${MARGIN}px;top:196px;">
     <p style="margin:0 0 22px;font-family:${MONO};font-size:12px;letter-spacing:0.32em;text-transform:uppercase;color:${hexToRgba("#FFFFFF", 0.74)};">ponto ${pad2(o.slideNumber || 1)}</p>
     <h2 style="margin:0;font-family:${DISPLAY};font-weight:900;font-size:${displaySize(o.title, 94, 56)}px;line-height:${DISPLAY_LEADING};letter-spacing:-0.012em;text-transform:uppercase;color:#FFFFFF;${clampLines(3)}">${esc(o.title)}</h2>
     ${o.body ? `<p style="margin:26px 0 0;width:88%;font-family:${SERIF};font-size:28px;line-height:1.4;color:rgba(255,255,255,0.88);${clampLines(3)}">${esc(o.body)}</p>` : ""}
   </div>
   ${o.imageUrl ? photo(o.imageUrl, "position:absolute;left:0;right:0;top:612px;bottom:0;") : `<div style="position:absolute;left:0;right:0;top:612px;bottom:0;background:${t.surface};"></div>`}
   <div style="position:absolute;left:0;right:0;bottom:0;height:190px;background:linear-gradient(180deg,rgba(0,0,0,0) 0%,rgba(0,0,0,0.72) 100%);"></div>
   ${chrome(o, t, "ponto", "light")}`,
  );
};

/** CTA — quase vazio, a chamada ocupando o eixo. */
const terminal: LayoutFn = (o, t) => {
  const text = o.ctaText || o.title;
  return frame(
    t,
    `<div style="position:absolute;left:${MARGIN}px;top:280px;right:${MARGIN}px;">
     <p style="margin:0 0 28px;font-family:${MONO};font-size:12px;letter-spacing:0.34em;text-transform:uppercase;color:${t.accent};">próximo passo</p>
     <h2 style="margin:0;font-family:${DISPLAY};font-weight:900;font-size:${displaySize(text, 124, 68)}px;line-height:${DISPLAY_LEADING};letter-spacing:-0.015em;text-transform:uppercase;color:${t.ink};${clampLines(4)}">${esc(text)}</h2>
     <div style="margin-top:44px;width:220px;height:3px;background:${t.accent};"></div>
   </div>
   <div style="position:absolute;right:${MARGIN}px;top:280px;width:78px;height:78px;border-radius:50%;border:1px solid ${t.rule};display:flex;align-items:center;justify-content:center;font-family:${MONO};font-size:26px;color:${t.accent};">→</div>
   ${chrome(o, t, "fecho")}`,
  );
};

/** CTA com foto — selo circular sobre a imagem velada. */
const seal: LayoutFn = (o, t) => {
  const text = o.ctaText || o.title;
  return frame(
    t,
    `${photo(o.imageUrl || "", "position:absolute;inset:0;filter:grayscale(0.4);")}
   <div style="position:absolute;inset:0;background:${scrim(t, 0.9)};"></div>
   <div style="position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;align-items:center;">
     <div style="width:104px;height:104px;border-radius:50%;border:2px solid ${t.accent};display:flex;align-items:center;justify-content:center;font-family:${MONO};font-size:34px;color:${t.accent};">→</div>
     <h2 style="margin:44px ${MARGIN}px 0;text-align:center;font-family:${DISPLAY};font-weight:900;font-size:${displaySize(text, 104, 58)}px;line-height:${DISPLAY_LEADING};text-transform:uppercase;color:#FFFFFF;${clampLines(3)}">${esc(text)}</h2>
     ${o.brand ? `<p style="margin:30px 0 0;font-family:${MONO};font-size:15px;letter-spacing:0.3em;text-transform:uppercase;color:rgba(255,255,255,0.72);">${esc(o.brand)}</p>` : ""}
   </div>
   ${chrome(o, t, "fecho", "light")}`,
    false,
  );
};

// ─────────────────────────────────────────────────── rodízio

export interface LayoutInfo {
  id: string;
  name: string;
  kinds: SlideKind[];
  render: LayoutFn;
}

export const DESIGN_LAYOUTS: LayoutInfo[] = [
  { id: "monolith", name: "Monólito", kinds: ["cover"], render: monolith },
  { id: "aperture", name: "Abertura", kinds: ["cover"], render: aperture },
  { id: "ledger", name: "Registro", kinds: ["content"], render: ledger },
  { id: "specimen", name: "Prancha", kinds: ["content"], render: specimen },
  { id: "field", name: "Intervalo", kinds: ["content"], render: field },
  { id: "band", name: "Faixa", kinds: ["content"], render: band },
  { id: "terminal", name: "Fecho", kinds: ["cta"], render: terminal },
  { id: "seal", name: "Selo", kinds: ["cta"], render: seal },
];

const CONTENT_ROTATION = ["ledger", "specimen", "field", "band"];

/**
 * Escolhe o layout do slide.
 *
 * Slides de conteúdo giram numa ordem fixa, então dois vizinhos nunca repetem
 * a arquitetura — que é justamente o que faz um carrossel parecer gabarito. A
 * escolha é determinística: regerar o mesmo carrossel devolve o mesmo desenho.
 */
export function pickLayout(type: SlideKind, index: number, hasImage: boolean): LayoutInfo {
  if (type === "cover") return byId(hasImage ? "monolith" : "aperture");
  if (type === "cta") return byId(hasImage ? "seal" : "terminal");
  const id = CONTENT_ROTATION[Math.max(0, index - 1) % CONTENT_ROTATION.length];
  return byId(id);
}

function byId(id: string): LayoutInfo {
  return DESIGN_LAYOUTS.find((l) => l.id === id) || DESIGN_LAYOUTS[0];
}

export function getLayout(id?: string): LayoutInfo | undefined {
  return id ? DESIGN_LAYOUTS.find((l) => l.id === id) : undefined;
}

/** Monta o HTML do slide: 1080×1080, pronto para virar PNG. */
export function buildDesignSlide(o: DesignSlideOptions): string {
  const theme = getDesignTheme(o.themeId, o.temaExtra);
  const forced = getLayout(o.layoutId);
  const layout = forced && forced.kinds.includes(o.type)
    ? forced
    : pickLayout(o.type, (o.slideNumber || 1) - 1, !!o.imageUrl);
  return layout.render(o, theme);
}
