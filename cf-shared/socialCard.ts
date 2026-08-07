// Cartão de post em vários formatos — a família "Sinal".
//
// Uma peça só, quatro proporções: feed 1:1, stories 9:16, LinkedIn 1.91:1 e um
// 4:5 genérico. A identidade não muda entre elas — muda a distribuição.
//
// Diferente do carrossel, aqui a peça é única e institucional: etiqueta em
// mono, onda de sinal, manchete em duas cores, assinatura no rodapé. Serve de
// capa de post, story de divulgação e prévia de link.
//
// Não há imagem de fundo por opção: a força vem da tipografia e do gráfico
// vetorial, que ficam nítidos em qualquer escala e nunca dependem de uma foto
// que combine com o assunto.

import { esc, hexToRgba } from "./carouselDesign";
import { splitHighlight } from "./carouselHighlight";

// ───────────────────────────────────────────────────── formatos

export interface CardFormat {
  id: string;
  name: string;
  width: number;
  height: number;
  hint: string;
}

export const CARD_FORMATS: CardFormat[] = [
  { id: "feed", name: "Feed", width: 1080, height: 1080, hint: "1:1 — Instagram, Facebook" },
  { id: "story", name: "Stories", width: 1080, height: 1920, hint: "9:16 — Stories, Reels, TikTok" },
  { id: "linkedin", name: "LinkedIn", width: 1200, height: 627, hint: "1.91:1 — LinkedIn, prévia de link" },
  { id: "geral", name: "Geral", width: 1080, height: 1350, hint: "4:5 — serve em quase tudo" },
  { id: "youtube", name: "Capa do YouTube", width: 1280, height: 720, hint: "16:9 — thumbnail de vídeo" },
];

/**
 * Formatos marcados por padrão no diálogo.
 *
 * Não é `CARD_FORMATS` inteiro de propósito: a capa do YouTube só faz sentido
 * para quem está publicando um vídeo, e gerá-la junto com os outros quatro em
 * toda publicação de feed seria uma renderização paga a mais sem pedido.
 */
export const DEFAULT_CARD_FORMAT_IDS = ["feed", "story", "linkedin", "geral"];

export function getCardFormat(id?: string): CardFormat {
  return CARD_FORMATS.find((f) => f.id === id) || CARD_FORMATS[0];
}

// ─────────────────────────────────────────────────────── temas

export interface CardTheme {
  id: string;
  name: string;
  description: string;
  bg: string;
  /** Brilho de canto, para o fundo não ser chapado. */
  glow: string;
  ink: string;
  inkSoft: string;
  /** Cor da onda principal e do destaque da manchete. */
  accent: string;
  /** Cor da etiqueta e da onda secundária. */
  kicker: string;
}

export const CARD_THEMES: CardTheme[] = [
  {
    id: "signal",
    name: "Sinal",
    description: "Roxo-noite com laranja e menta — notícia e tecnologia",
    bg: "#171326",
    glow: "#3A1E2E",
    ink: "#F6F4FB",
    inkSoft: "#A9A3C0",
    accent: "#FF6B35",
    kicker: "#3DD9C0",
  },
  {
    id: "deep",
    name: "Profundo",
    description: "Azul-tinta com âmbar — institucional e sóbrio",
    bg: "#0B1424",
    glow: "#152A45",
    ink: "#F2F6FC",
    inkSoft: "#93A3BC",
    accent: "#FFB020",
    kicker: "#5AC8FA",
  },
  {
    id: "carbon",
    name: "Carbono",
    description: "Grafite com verde-sinal — direto e técnico",
    bg: "#101112",
    glow: "#1D2420",
    ink: "#F1F3F2",
    inkSoft: "#9AA3A0",
    accent: "#4ADE80",
    kicker: "#E8E8E8",
  },
];

export function getCardTheme(id?: string): CardTheme {
  return CARD_THEMES.find((t) => t.id === id) || CARD_THEMES[0];
}

// ─────────────────────────────────────────────────── tipografia

const FONT_IMPORT =
  "@import url('https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;700&family=IBM+Plex+Mono:wght@500;600&display=swap');";

const SANS = "'Outfit','Inter','Helvetica Neue',Arial,sans-serif";
const MONO = "'IBM Plex Mono','SF Mono',Menlo,monospace";

// ──────────────────────────────────────────────────── gráficos

/**
 * Gerador determinístico de ruído.
 *
 * A onda precisa parecer capturada, não desenhada — mas também precisa sair
 * igual toda vez que a mesma peça for regerada. Um Math.random() daria uma
 * onda diferente a cada clique de "regenerar", o que faria o usuário achar que
 * algo mudou quando nada mudou.
 */
function noise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Traço de sinal: linha quase reta com um pico no meio.
 *
 * O pico é o que dá o significado — "no meio do ruído, o sinal". Sem ele a
 * linha vira só um enfeite.
 */
function waveform(width: number, height: number, color: string, seed: number, amp = 1): string {
  const rnd = noise(seed);
  const mid = height / 2;
  const steps = Math.max(60, Math.round(width / 6));
  const spikeAt = Math.round(steps * 0.56);
  const pts: string[] = [];

  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * width;
    let y = mid + (rnd() - 0.5) * 3.4 * amp;
    const d = i - spikeAt;
    if (Math.abs(d) <= 8) {
      // Vale seguido de crista — a assinatura de um evento no meio do ruído.
      const shape = d < 0 ? -Math.cos((d / 8) * Math.PI) : Math.cos((d / 8) * Math.PI);
      y = mid - shape * (height * 0.42) * amp * (1 - Math.abs(d) / 12);
    }
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }

  return `<svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" fill="none" style="display:block;">
    <polyline points="${pts.join(" ")}" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" opacity="0.95"/>
  </svg>`;
}

/** Equalizador em losango — o gráfico que ocupa a coluna direita no formato deitado. */
function equalizer(accent: string, kicker: string, height: number): string {
  const bars = 21;
  const cells: string[] = [];
  for (let i = 0; i < bars; i++) {
    const t = Math.abs(i - (bars - 1) / 2) / ((bars - 1) / 2);
    const h = Math.round(height * (1 - t * t * 0.92));
    const color = t > 0.72 ? kicker : accent;
    cells.push(
      `<span style="width:9px;height:${Math.max(14, h)}px;border-radius:6px;background:${color};display:block;"></span>`,
    );
  }
  return `<div style="display:flex;align-items:center;gap:9px;height:${height}px;">${cells.join("")}</div>`;
}

// ─────────────────────────────────────────────────────── peça

export interface SocialCardOptions {
  /** Etiqueta do topo, ex: "Tecnologia · Digital". */
  kicker?: string;
  /** Manchete. Use *asteriscos* para escolher o trecho colorido. */
  title: string;
  /** Linha de apoio. */
  body?: string;
  /** Nome da marca no rodapé. */
  brand?: string;
  /** Descritivo curto sob o nome da marca. */
  tagline?: string;
  formatId?: string;
  themeId?: string;
}

function kickerLine(text: string, t: CardTheme, size: number): string {
  const parts = text.split(/\s*[·|]\s*/).filter(Boolean);
  const sep = `<span style="color:${hexToRgba(t.kicker, 0.55)};">·</span>`;
  return `<p style="margin:0;font-family:${MONO};font-weight:600;font-size:${size}px;letter-spacing:0.3em;text-transform:uppercase;color:${t.kicker};display:flex;gap:0.7em;flex-wrap:wrap;">
    ${parts.map((p) => `<span>${esc(p)}</span>`).join(sep)}
  </p>`;
}

function headline(text: string, t: CardTheme, size: number): string {
  const { head, accent } = splitHighlight(text);
  return `<h1 style="margin:0;font-family:${SANS};font-weight:700;font-size:${size}px;line-height:1.08;letter-spacing:-0.02em;color:${t.ink};">
    ${head ? `${esc(head)} ` : ""}<span style="color:${t.accent};">${esc(accent)}</span>
  </h1>`;
}

function footer(o: SocialCardOptions, t: CardTheme, scale: number): string {
  if (!o.brand && !o.tagline) return "";
  return `<div>
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:${Math.round(20 * scale)}px;">
      <div style="flex:1;height:1px;background:${hexToRgba(t.ink, 0.22)};"></div>
      <div style="width:${Math.round(18 * scale)}px;height:${Math.round(18 * scale)}px;border-radius:50%;background:${hexToRgba(t.accent, 0.28)};display:flex;align-items:center;justify-content:center;">
        <span style="width:${Math.round(7 * scale)}px;height:${Math.round(7 * scale)}px;border-radius:50%;background:${t.accent};display:block;"></span>
      </div>
    </div>
    ${o.brand ? `<p style="margin:0;font-family:${MONO};font-weight:600;font-size:${Math.round(30 * scale)}px;letter-spacing:0.1em;text-transform:uppercase;color:${t.ink};">${esc(o.brand)}</p>` : ""}
    ${o.tagline ? `<p style="margin:${Math.round(8 * scale)}px 0 0;font-family:${SANS};font-size:${Math.round(24 * scale)}px;color:${t.inkSoft};">${esc(o.tagline)}</p>` : ""}
  </div>`;
}

function shell(t: CardTheme, pad: number, inner: string, extra = ""): string {
  return `<style>${FONT_IMPORT}</style>
<div style="position:relative;width:100%;height:100%;overflow:hidden;box-sizing:border-box;background:${t.bg};">
  <div style="position:absolute;right:-12%;top:-10%;width:70%;height:70%;border-radius:50%;background:radial-gradient(circle,${hexToRgba(t.glow, 0.85)} 0%,${hexToRgba(t.glow, 0)} 68%);"></div>
  <div style="position:absolute;left:-14%;bottom:-16%;width:64%;height:56%;border-radius:50%;background:radial-gradient(circle,${hexToRgba(t.accent, 0.1)} 0%,${hexToRgba(t.accent, 0)} 70%);"></div>
  <div style="position:absolute;inset:0;background-image:radial-gradient(${hexToRgba(t.ink, 0.05)} 1px,transparent 1px);background-size:3px 3px;"></div>
  ${extra}
  <div style="position:relative;width:100%;height:100%;box-sizing:border-box;padding:${pad}px;display:flex;flex-direction:column;">
    ${inner}
  </div>
</div>`;
}

/**
 * Monta a peça no formato pedido.
 *
 * Cada formato tem a própria distribuição em vez de um único layout esticado:
 * o deitado do LinkedIn vira duas colunas, o vertical de stories ganha uma
 * segunda onda para ocupar a altura extra sem esticar a tipografia.
 */
export function buildSocialCard(o: SocialCardOptions): string {
  const t = getCardTheme(o.themeId);
  const f = getCardFormat(o.formatId);

  // O deitado é a exceção estrutural: texto à esquerda, gráfico à direita.
  // Vale para qualquer proporção larga — hoje o LinkedIn (1.91:1) e a capa do
  // YouTube (16:9). A regra é a forma, não o id: um formato largo novo entra
  // aqui sozinho em vez de cair no layout vertical e sair com a tipografia
  // espremida.
  if (f.width / f.height >= 1.6) {
    // A capa do YouTube é vista em miniatura na grade do site, então a
    // manchete precisa ser maior do que a de uma prévia de link, que aparece
    // em tamanho quase real no feed.
    const thumb = f.id === "youtube";
    return shell(
      t,
      64,
      `<div style="display:flex;height:100%;gap:56px;align-items:center;">
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;height:100%;justify-content:space-between;">
          <div>
            ${o.kicker ? kickerLine(o.kicker, t, thumb ? 19 : 16) : ""}
            <div style="margin-top:14px;">${waveform(760, 46, t.accent, 7, 0.9)}</div>
            <div style="margin-top:22px;">${headline(o.title, t, thumb ? 76 : 54)}</div>
            ${o.body ? `<p style="margin:18px 0 0;font-family:${SANS};font-size:${thumb ? 26 : 22}px;line-height:1.44;color:${t.inkSoft};">${esc(o.body)}</p>` : ""}
          </div>
          ${footer(o, t, 0.7)}
        </div>
        <div style="flex:none;">${equalizer(t.accent, t.kicker, 260)}</div>
      </div>`,
    );
  }

  const tall = f.height / f.width >= 1.6;
  const pad = 88;

  return shell(
    t,
    pad,
    `<div>
      ${o.kicker ? kickerLine(o.kicker, t, 22) : ""}
      <div style="margin-top:20px;">${waveform(900, 62, t.accent, 7)}</div>
    </div>

    <div style="margin-top:${tall ? 150 : 84}px;">
      ${headline(o.title, t, tall ? 92 : 82)}
      ${o.body ? `<p style="margin:26px 0 0;font-family:${SANS};font-size:${tall ? 34 : 31}px;line-height:1.42;color:${t.inkSoft};">${esc(o.body)}</p>` : ""}
    </div>

    ${
      tall
        ? `<div style="margin-top:150px;opacity:0.85;">${waveform(900, 44, t.kicker, 31, 0.55)}</div>`
        : ""
    }

    <div style="flex:1;min-height:0;"></div>
    ${footer(o, t, 1)}`,
  );
}
