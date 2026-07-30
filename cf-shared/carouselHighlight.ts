// Família de carrossel "Destaque" — o modelo de alta conversão do Instagram:
// fundo alternando entre marinho e creme, título em caixa alta com uma parte
// pintada de âmbar, pincelada sob o título, ícone em disco e uma caixa de
// conclusão no rodapé.
//
// É deliberadamente diferente do "Índice Vertical" (cf-shared/carouselDesign.ts).
// Aquele é editorial e contido; este é didático e direto, feito para ensinar
// passo a passo e segurar o dedo de quem rola o feed. Os dois convivem no
// mesmo seletor porque servem a intenções diferentes.
//
// Os layouts são flex em coluna, não posições absolutas: o mesmo slide fecha
// bem em 1:1 e em 4:5 sem número mágico por formato.

import { esc, hexToRgba, type DesignSlideOptions } from "./carouselDesign";
import type { SlideKind } from "./markupgoTemplates";

// ─────────────────────────────────────────────────────────── temas

export interface HighlightTheme {
  id: string;
  name: string;
  description: string;
  /** Fundo das peças escuras (capa e fecho). */
  deep: string;
  /** Fundo das peças claras (conteúdo). */
  light: string;
  /** Cor de destaque: pincelada, selo, caixa de chamada. */
  accent: string;
  /** Tinta sobre o acento. */
  onAccent: string;
  /** Tinta sobre o fundo claro. */
  onLight: string;
  /** Texto secundário sobre o fundo claro. */
  onLightSoft: string;
}

export const HIGHLIGHT_THEMES: HighlightTheme[] = [
  {
    id: "amber",
    name: "Âmbar Didático",
    description: "Marinho, creme e âmbar — o formato de tutorial que domina o feed",
    deep: "#0E1B2D",
    light: "#F5F1E6",
    accent: "#F7B928",
    onAccent: "#0E1B2D",
    onLight: "#0E1B2D",
    onLightSoft: "#3D4A5A",
  },
  {
    id: "mint",
    name: "Menta Didático",
    description: "Verde-escuro, creme e menta — mesma estrutura, clima mais fresco",
    deep: "#0C2724",
    light: "#F2F3EC",
    accent: "#3DDC97",
    onAccent: "#06201C",
    onLight: "#0C2724",
    onLightSoft: "#3E514D",
  },
  {
    id: "violet",
    name: "Violeta Didático",
    description: "Roxo profundo, creme e lilás elétrico",
    deep: "#1A1230",
    light: "#F3F0F7",
    accent: "#B69CFF",
    onAccent: "#160E2B",
    onLight: "#1A1230",
    onLightSoft: "#4A4160",
  },
];

export function getHighlightTheme(id?: string): HighlightTheme {
  return HIGHLIGHT_THEMES.find((t) => t.id === id) || HIGHLIGHT_THEMES[0];
}

// ─────────────────────────────────────────────────── tipografia

const FONT_IMPORT =
  "@import url('https://fonts.googleapis.com/css2?family=Anton&family=Inter:wght@400;600;700&display=swap');";

// Anton, não Archivo Black: o modelo de referência usa uma condensada pesada, e
// a Archivo Black é larga — com ela o título ocupa o dobro da largura e quebra
// em mais linhas do que a arte comporta.
const DISPLAY = "'Anton','Archivo Black','Impact',sans-serif";
const TEXT = "'Inter','Helvetica Neue',Arial,sans-serif";

// ────────────────────────────────────────────────── destaque

export interface HighlightSplit {
  head: string;
  accent: string;
}

/**
 * Separa o título em parte normal e parte pintada de acento.
 *
 * Marcar com asteriscos manda: "Como usar *ChatGPT* de verdade". Sem marca, a
 * regra automática pinta o trecho final — que é onde o modelo põe o destaque
 * em todos os slides ("defina o OBJETIVO", "peça no FORMATO CERTO"). O corte
 * cai em fronteira de palavra, nunca no meio.
 */
export function splitHighlight(text: string): HighlightSplit {
  const marked = /\*([^*]+)\*/.exec(text);
  if (marked) {
    return { head: text.slice(0, marked.index).trim(), accent: marked[1].trim() };
  }

  const words = text.trim().split(/\s+/);
  if (words.length < 2) return { head: "", accent: text.trim() };

  // Alvo: cerca de 45% dos caracteres no destaque, respeitando as palavras.
  const total = text.trim().length;
  let acc = 0;
  let cut = words.length - 1;
  for (let i = words.length - 1; i >= 1; i--) {
    acc += words[i].length + 1;
    cut = i;
    if (acc >= total * 0.45) break;
  }
  return { head: words.slice(0, cut).join(" "), accent: words.slice(cut).join(" ") };
}

/**
 * Separa a última frase do corpo para virar a caixa de conclusão do rodapé.
 *
 * O modelo tem sempre duas vozes no slide: a explicação ao lado do ícone e a
 * conclusão destacada embaixo. Como a IA devolve só {title, body}, a conclusão
 * sai da última frase — que é onde ela naturalmente cai. Com uma frase só, não
 * há caixa: melhor um slide limpo do que uma caixa repetindo o texto de cima.
 */
export function splitTakeaway(body?: string): { body?: string; takeaway?: string } {
  if (!body) return {};
  const parts = body.trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  if (parts.length < 2) return { body: body.trim() };
  return { body: parts.slice(0, -1).join(" "), takeaway: parts[parts.length - 1] };
}

/** Pinta de acento as palavras marcadas com asterisco dentro de um texto corrido. */
function markInline(text: string, accent: string): string {
  return esc(text).replace(
    /\*([^*]+)\*/g,
    (_m, inner) => `<strong style="color:${accent};font-weight:700;">${inner}</strong>`,
  );
}

// ───────────────────────────────────────────────────── ícones

/**
 * Ícones de traço, embutidos.
 *
 * Nada de biblioteca externa: o slide é renderizado num navegador headless que
 * pode não alcançar CDN, e um ícone que não carrega deixa um buraco no disco.
 */
const ICONS: string[] = [
  // cartão de identificação
  `<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M5 16.2c.7-1.4 2-2.2 3.5-2.2s2.8.8 3.5 2.2"/><path d="M14.5 9.5h4M14.5 12.5h4M14.5 15.5h2.5"/>`,
  // alvo
  `<circle cx="11" cy="13" r="8"/><circle cx="11" cy="13" r="4.6"/><circle cx="11" cy="13" r="1.4"/><path d="M11 13 20.5 3.5"/><path d="M17.5 3.5h3v3"/>`,
  // documento com lista
  `<path d="M6 3h8l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/><path d="M8.5 12h7M8.5 15h7M8.5 18h4"/>`,
  // engrenagem
  `<circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>`,
  // lâmpada
  `<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.5.4.8 1 .8 1.6v.5h5.4v-.5c0-.6.3-1.2.8-1.6A6 6 0 0 0 12 3z"/>`,
  // gráfico em alta
  `<path d="M3 20h18"/><path d="M6 20v-6M11 20v-10M16 20v-4M21 20V6"/>`,
  // relógio
  `<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.2l3.4 2"/>`,
  // pessoa em destaque
  `<circle cx="12" cy="8" r="3.4"/><path d="M5.5 20c.6-3.6 3.3-5.6 6.5-5.6s5.9 2 6.5 5.6"/><path d="M3.5 5.5 5 7M20.5 5.5 19 7M12 2v2"/>`,
];

function iconSvg(index: number, color: string, size: number): string {
  const d = ICONS[index % ICONS.length];
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
}

/** Pincelada irregular sob o título — o traço que dá o ar de feito à mão. */
function brush(color: string, width: number): string {
  return `<svg width="${width}" height="18" viewBox="0 0 ${width} 18" fill="none" style="display:block;">
    <path d="M4 12 C ${width * 0.22} 4, ${width * 0.42} 15, ${width * 0.62} 8 S ${width * 0.86} 3, ${width - 4} 9"
      stroke="${color}" stroke-width="7" stroke-linecap="round" fill="none" opacity="0.95"/>
  </svg>`;
}

/** Marca d'água geométrica ao fundo — presença sem competir com o texto. */
function watermark(color: string, opacity = 0.05): string {
  return `<div style="position:absolute;right:-90px;top:14%;opacity:${opacity};pointer-events:none;">
    <svg width="520" height="520" viewBox="0 0 100 100" fill="none" stroke="${color}" stroke-width="1.6">
      <circle cx="50" cy="50" r="30"/><circle cx="50" cy="50" r="21"/><circle cx="50" cy="50" r="12"/>
      <path d="M50 4v92M4 50h92M18 18l64 64M82 18L18 82"/>
    </svg>
  </div>`;
}

// ──────────────────────────────────────────────────── moldura

export interface HighlightSize {
  width: number;
  height: number;
}

export const HIGHLIGHT_SIZES: Record<string, HighlightSize> = {
  square: { width: 1080, height: 1080 },
  portrait: { width: 1080, height: 1350 },
};

function shell(bg: string, pad: number, inner: string): string {
  return `<style>${FONT_IMPORT}</style>
<div style="position:relative;width:100%;height:100%;background:${bg};overflow:hidden;box-sizing:border-box;display:flex;flex-direction:column;padding:${pad}px;font-family:${TEXT};">
  ${inner}
</div>`;
}

/** Selo "3/5" no alto. */
function badge(n: number, total: number, t: HighlightTheme): string {
  return `<div style="align-self:flex-start;background:${t.accent};color:${t.onAccent};font-family:${DISPLAY};font-size:26px;line-height:1;padding:11px 16px 9px;border-radius:10px;letter-spacing:0.02em;">${n}/${total}</div>`;
}

/**
 * Título em duas cores com a pincelada embaixo.
 *
 * O entrelinhamento é segurança, não estética: as linhas em caixa alta se tocam
 * quando o valor cai demais, e o acento de "DÊ" invade a linha de cima. 1.06 foi
 * medido renderizando com a métrica de uma condensada pesada.
 */
function titleBlock(text: string, headColor: string, accentColor: string, size: number, brushWidth: number): string {
  const { head, accent } = splitHighlight(text);
  return `<div>
    <h2 style="margin:0;font-family:${DISPLAY};font-size:${size}px;line-height:1.06;letter-spacing:-0.01em;text-transform:uppercase;color:${headColor};max-width:15ch;">
      ${head ? `${esc(head)} ` : ""}<span style="color:${accentColor};">${esc(accent)}</span>
    </h2>
    <div style="margin-top:6px;">${brush(accentColor, brushWidth)}</div>
  </div>`;
}

/**
 * Escala do título conforme o comprimento — sem isso, título curto fica
 * perdido e título longo transborda a peça.
 */
function fit(text: string, max: number, min: number, softAt = 22, hardAt = 84): number {
  const len = text.trim().length;
  if (len <= softAt) return max;
  if (len >= hardAt) return min;
  return Math.round(max - ((len - softAt) / (hardAt - softAt)) * (max - min));
}

// ───────────────────────────────────────────────────── layouts

export interface HighlightSlideOptions extends DesignSlideOptions {
  sizeId?: keyof typeof HIGHLIGHT_SIZES | string;
}

/** CAPA — fundo escuro, título gigante em duas cores, foto ou disco de ícone. */
function coverSlide(o: HighlightSlideOptions, t: HighlightTheme, total: number): string {
  const pad = 72;
  const media = o.imageUrl
    ? `<div style="flex:1;min-height:0;margin-top:34px;border-radius:20px;overflow:hidden;position:relative;">
         <div style="position:absolute;inset:0;background-image:url('${esc(o.imageUrl)}');background-size:cover;background-position:center;"></div>
         <div style="position:absolute;inset:0;background:linear-gradient(180deg,${hexToRgba(t.deep, 0)} 40%,${hexToRgba(t.deep, 0.85)} 100%);"></div>
       </div>`
    : `<div style="flex:1;min-height:260px;margin-top:34px;border-radius:20px;display:flex;align-items:center;justify-content:center;background:${hexToRgba("#FFFFFF", 0.05)};border:1px solid ${hexToRgba("#FFFFFF", 0.09)};">
         <div style="width:216px;height:216px;border-radius:50%;background:${t.accent};display:flex;align-items:center;justify-content:center;">
           ${iconSvg(4, t.onAccent, 106)}
         </div>
       </div>`;

  return shell(
    t.deep,
    pad,
    `${watermark("#FFFFFF")}
    ${badge(1, total, t)}
    <div style="margin-top:30px;">
      ${titleBlock(o.title, "#FFFFFF", t.accent, fit(o.title, 142, 80, 26, 92), 360)}
      ${o.body ? `<p style="margin:22px 0 0;font-size:30px;line-height:1.42;color:rgba(255,255,255,0.86);">${markInline(o.body, t.accent)}</p>` : ""}
    </div>
    ${media}`,
  );
}

/** CONTEÚDO — fundo claro, disco de ícone ao lado do texto, conclusão no rodapé. */
function stepSlide(o: HighlightSlideOptions, t: HighlightTheme, total: number): string {
  const pad = 72;
  const n = o.slideNumber || 2;
  const heading = `${n - 1}. ${o.title}`;

  return shell(
    t.light,
    pad,
    `${watermark(t.onLight, 0.035)}
    ${badge(n, total, t)}
    <div style="margin-top:28px;">
      ${titleBlock(heading, t.onLight, t.accent, fit(heading, 112, 64, 26, 92), 340)}
    </div>

    <div style="display:flex;align-items:flex-start;gap:34px;margin-top:48px;">
      <div style="width:212px;height:212px;border-radius:50%;background:${t.deep};display:flex;align-items:center;justify-content:center;flex:none;">
        ${iconSvg(n, t.accent, 104)}
      </div>
      ${o.body ? `<p style="margin:14px 0 0;font-size:33px;line-height:1.44;color:${t.onLightSoft};">${markInline(o.body, t.onLight)}</p>` : ""}
    </div>
    <div style="flex:1;min-height:0;"></div>

    ${
      o.ctaText
        ? `<div style="background:${t.deep};border-radius:22px;padding:26px 30px;display:flex;align-items:center;gap:20px;">
             <div style="width:52px;height:52px;border-radius:50%;background:${t.accent};display:flex;align-items:center;justify-content:center;flex:none;">
               <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="${t.onAccent}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5 9.5 18 20 6.5"/></svg>
             </div>
             <p style="margin:0;font-size:27px;line-height:1.34;color:#FFFFFF;">${markInline(o.ctaText, t.accent)}</p>
           </div>`
        : ""
    }
    <div style="position:absolute;left:0;right:0;bottom:0;height:10px;background:${t.accent};"></div>`,
  );
}

/** FECHO — fundo escuro, ícone no topo, bloco de chamada em âmbar. */
function closeSlide(o: HighlightSlideOptions, t: HighlightTheme, total: number): string {
  const pad = 72;
  const call = o.ctaText || o.title;
  return shell(
    t.deep,
    pad,
    `${watermark("#FFFFFF")}
    ${badge(total, total, t)}
    <div style="flex:none;margin-top:34px;">${iconSvg(7, t.accent, 118)}</div>
    <div style="margin-top:28px;">
      ${titleBlock(o.title, "#FFFFFF", t.accent, fit(o.title, 124, 72, 26, 92), 340)}
      ${o.body ? `<p style="margin:24px 0 0;font-size:30px;line-height:1.44;color:rgba(255,255,255,0.88);">${markInline(o.body, t.accent)}</p>` : ""}
    </div>
    <div style="flex:1;min-height:0;"></div>
    <div style="background:${t.accent};border-radius:22px;padding:28px 32px;display:flex;align-items:center;gap:22px;">
      <svg width="46" height="46" viewBox="0 0 24 24" fill="${t.onAccent}"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z"/></svg>
      <div>
        <p style="margin:0;font-family:${DISPLAY};font-size:34px;line-height:1.06;text-transform:uppercase;color:${t.onAccent};">${esc(call)}</p>
        ${o.brand ? `<p style="margin:8px 0 0;font-size:25px;line-height:1.3;color:${hexToRgba(t.onAccent, 0.82)};">${esc(o.brand)}</p>` : ""}
      </div>
    </div>`,
  );
}

export function pickHighlightLayout(type: SlideKind): "cover" | "step" | "close" {
  if (type === "cover") return "cover";
  if (type === "cta") return "close";
  return "step";
}

/** Monta o HTML de um slide da família Destaque. */
export function buildHighlightSlide(o: HighlightSlideOptions): string {
  const t = getHighlightTheme(o.themeId);
  const total = o.totalSlides || 5;
  switch (pickHighlightLayout(o.type)) {
    case "cover":
      return coverSlide(o, t, total);
    case "close":
      return closeSlide(o, t, total);
    default:
      return stepSlide(o, t, total);
  }
}
