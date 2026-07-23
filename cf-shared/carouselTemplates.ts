// Carousel template system for MarkupGo-based consistent slide generation.
// Pure string-building (no DOM/browser APIs), so it's shared as-is between
// the browser (CarouselBuilder.tsx, via src/services/carouselTemplates.ts'
// re-export) and the server (the generate_carousel MCP tool in
// functions/_middleware.ts).

export interface CarouselTemplate {
  id: string;
  name: string;
  emoji: string;
  description: string;
  previewColors: { bg: string; text: string; accent: string };
  buildSlideHtml: (opts: SlideRenderOptions) => string;
}

export interface SlideRenderOptions {
  type: "cover" | "content" | "cta";
  title: string;
  body?: string;
  slideNumber?: number;
  totalSlides?: number;
  accentColor: string;
  logoUrl?: string;
  ctaText?: string;
}

const fontStack = "'Inter','Segoe UI',system-ui,sans-serif";

function logoHtml(logoUrl?: string): string {
  if (!logoUrl) return "";
  return `<img src="${logoUrl}" style="position:absolute;top:40px;right:40px;width:60px;height:60px;border-radius:12px;object-fit:contain;" />`;
}

function slideCounter(num?: number, total?: number): string {
  if (!num || !total) return "";
  return `<span style="position:absolute;bottom:30px;right:40px;font-size:14px;font-weight:600;opacity:0.5;">${String(num).padStart(2, "0")}/${String(total).padStart(2, "0")}</span>`;
}

// ─── TEMPLATE: MODERNO ───
const modernTemplate: CarouselTemplate = {
  id: "modern",
  name: "Moderno",
  emoji: "🌙",
  description: "Fundo escuro, texto branco, acento colorido",
  previewColors: { bg: "#0f172a", text: "#ffffff", accent: "#00c8ff" },
  buildSlideHtml: (opts) => {
    const { type, title, body, slideNumber, totalSlides, accentColor, logoUrl, ctaText } = opts;
    const bg = "#0f172a";
    const common = `width:100%;height:100%;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;background:${bg};padding:80px 60px;box-sizing:border-box;font-family:${fontStack};color:#fff;`;

    if (type === "cover") {
      return `<div style="${common}">
        ${logoHtml(logoUrl)}
        <div style="width:60px;height:4px;background:${accentColor};border-radius:2px;margin-bottom:32px;"></div>
        <h1 style="font-size:52px;font-weight:900;text-align:center;line-height:1.15;margin:0;max-width:90%;">${title}</h1>
        ${body ? `<p style="font-size:22px;color:rgba(255,255,255,0.7);text-align:center;margin-top:24px;max-width:85%;">${body}</p>` : ""}
        <div style="position:absolute;bottom:40px;left:60px;right:60px;height:2px;background:linear-gradient(90deg,transparent,${accentColor},transparent);"></div>
        ${slideCounter(slideNumber, totalSlides)}
      </div>`;
    }

    if (type === "cta") {
      return `<div style="${common}">
        ${logoHtml(logoUrl)}
        <div style="width:80px;height:80px;border-radius:50%;background:${accentColor};display:flex;align-items:center;justify-content:center;margin-bottom:32px;">
          <span style="font-size:36px;">👉</span>
        </div>
        <h1 style="font-size:44px;font-weight:900;text-align:center;margin:0;">${ctaText || title}</h1>
        ${slideCounter(slideNumber, totalSlides)}
      </div>`;
    }

    // content slide
    return `<div style="${common}">
      ${logoHtml(logoUrl)}
      <div style="text-align:left;width:100%;max-width:90%;">
        <div style="display:flex;align-items:center;gap:16px;margin-bottom:24px;">
          <div style="width:48px;height:48px;border-radius:12px;background:${accentColor};display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:900;color:#0f172a;">${slideNumber || ""}</div>
          <h2 style="font-size:36px;font-weight:800;margin:0;line-height:1.2;">${title}</h2>
        </div>
        ${body ? `<p style="font-size:22px;color:rgba(255,255,255,0.75);line-height:1.6;margin:0;">${body}</p>` : ""}
      </div>
      ${slideCounter(slideNumber, totalSlides)}
    </div>`;
  },
};

// ─── TEMPLATE: CLEAN ───
const cleanTemplate: CarouselTemplate = {
  id: "clean",
  name: "Clean",
  emoji: "✨",
  description: "Fundo branco, tipografia elegante",
  previewColors: { bg: "#ffffff", text: "#1a1a1a", accent: "#2563eb" },
  buildSlideHtml: (opts) => {
    const { type, title, body, slideNumber, totalSlides, accentColor, logoUrl, ctaText } = opts;
    const common = `width:100%;height:100%;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#ffffff;padding:80px 60px;box-sizing:border-box;font-family:${fontStack};color:#1a1a1a;`;

    if (type === "cover") {
      return `<div style="${common}">
        ${logoHtml(logoUrl)}
        <h1 style="font-size:48px;font-weight:800;text-align:center;line-height:1.2;margin:0;max-width:85%;">${title}</h1>
        ${body ? `<p style="font-size:20px;color:#666;text-align:center;margin-top:20px;max-width:80%;font-weight:300;">${body}</p>` : ""}
        <div style="width:40px;height:3px;background:${accentColor};border-radius:2px;margin-top:32px;"></div>
        ${slideCounter(slideNumber, totalSlides)}
      </div>`;
    }

    if (type === "cta") {
      return `<div style="${common}">
        ${logoHtml(logoUrl)}
        <h1 style="font-size:40px;font-weight:800;text-align:center;margin:0;color:${accentColor};">${ctaText || title}</h1>
        <div style="margin-top:24px;padding:14px 40px;border:2px solid ${accentColor};border-radius:40px;font-size:18px;font-weight:600;color:${accentColor};">Seguir →</div>
        ${slideCounter(slideNumber, totalSlides)}
      </div>`;
    }

    return `<div style="${common}">
      ${logoHtml(logoUrl)}
      <div style="text-align:left;width:100%;max-width:85%;">
        <span style="font-size:14px;font-weight:700;color:${accentColor};text-transform:uppercase;letter-spacing:2px;">${slideNumber ? `Dica ${slideNumber}` : ""}</span>
        <h2 style="font-size:34px;font-weight:700;margin:12px 0 0;line-height:1.25;">${title}</h2>
        ${body ? `<p style="font-size:20px;color:#555;line-height:1.6;margin-top:16px;font-weight:300;">${body}</p>` : ""}
      </div>
      <div style="position:absolute;bottom:40px;left:60px;width:40px;height:3px;background:${accentColor};border-radius:2px;"></div>
      ${slideCounter(slideNumber, totalSlides)}
    </div>`;
  },
};

// ─── TEMPLATE: BOLD ───
const boldTemplate: CarouselTemplate = {
  id: "bold",
  name: "Bold",
  emoji: "🔥",
  description: "Cores vibrantes, texto grande e impactante",
  previewColors: { bg: "#ff6a00", text: "#ffffff", accent: "#ffe000" },
  buildSlideHtml: (opts) => {
    const { type, title, body, slideNumber, totalSlides, accentColor, logoUrl, ctaText } = opts;

    if (type === "cover") {
      return `<div style="width:100%;height:100%;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;background:linear-gradient(135deg,${accentColor},#ff3d00);padding:60px;box-sizing:border-box;font-family:${fontStack};color:#fff;">
        ${logoHtml(logoUrl)}
        <h1 style="font-size:58px;font-weight:900;text-align:center;line-height:1.1;margin:0;text-transform:uppercase;letter-spacing:-1px;">${title}</h1>
        ${body ? `<p style="font-size:24px;text-align:center;margin-top:20px;opacity:0.9;">${body}</p>` : ""}
        ${slideCounter(slideNumber, totalSlides)}
      </div>`;
    }

    if (type === "cta") {
      return `<div style="width:100%;height:100%;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;background:linear-gradient(135deg,${accentColor},#ff3d00);padding:60px;box-sizing:border-box;font-family:${fontStack};color:#fff;">
        ${logoHtml(logoUrl)}
        <h1 style="font-size:48px;font-weight:900;text-align:center;text-transform:uppercase;">${ctaText || title}</h1>
        <div style="margin-top:28px;padding:16px 48px;background:#fff;color:#1a1a1a;border-radius:50px;font-size:20px;font-weight:800;">SEGUIR AGORA</div>
        ${slideCounter(slideNumber, totalSlides)}
      </div>`;
    }

    return `<div style="width:100%;height:100%;position:relative;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;background:linear-gradient(135deg,${accentColor},#ff3d00);padding:80px 60px;box-sizing:border-box;font-family:${fontStack};color:#fff;">
      ${logoHtml(logoUrl)}
      <span style="font-size:72px;font-weight:900;opacity:0.2;position:absolute;top:30px;left:40px;">${String(slideNumber || 0).padStart(2, "0")}</span>
      <h2 style="font-size:40px;font-weight:900;line-height:1.15;margin:0;text-transform:uppercase;">${title}</h2>
      ${body ? `<p style="font-size:22px;line-height:1.5;margin-top:20px;opacity:0.9;">${body}</p>` : ""}
      ${slideCounter(slideNumber, totalSlides)}
    </div>`;
  },
};

// ─── TEMPLATE: MINIMALISTA ───
const minimalTemplate: CarouselTemplate = {
  id: "minimal",
  name: "Minimalista",
  emoji: "🤍",
  description: "Espaço em branco, fonte fina e leve",
  previewColors: { bg: "#fafafa", text: "#333333", accent: "#999999" },
  buildSlideHtml: (opts) => {
    const { type, title, body, slideNumber, totalSlides, accentColor, logoUrl, ctaText } = opts;
    const common = `width:100%;height:100%;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#fafafa;padding:100px 70px;box-sizing:border-box;font-family:${fontStack};color:#222;`;

    if (type === "cover") {
      return `<div style="${common}">
        ${logoHtml(logoUrl)}
        <h1 style="font-size:42px;font-weight:300;text-align:center;line-height:1.35;margin:0;letter-spacing:-0.5px;">${title}</h1>
        ${body ? `<p style="font-size:18px;color:#888;text-align:center;margin-top:24px;font-weight:300;">${body}</p>` : ""}
        ${slideCounter(slideNumber, totalSlides)}
      </div>`;
    }

    if (type === "cta") {
      return `<div style="${common}">
        ${logoHtml(logoUrl)}
        <p style="font-size:16px;color:${accentColor};text-transform:uppercase;letter-spacing:3px;margin-bottom:16px;font-weight:500;">Próximo passo</p>
        <h1 style="font-size:38px;font-weight:300;text-align:center;margin:0;">${ctaText || title}</h1>
        ${slideCounter(slideNumber, totalSlides)}
      </div>`;
    }

    return `<div style="${common}">
      ${logoHtml(logoUrl)}
      <div style="text-align:center;max-width:85%;">
        <h2 style="font-size:32px;font-weight:300;margin:0;line-height:1.3;">${title}</h2>
        ${body ? `<p style="font-size:18px;color:#777;line-height:1.7;margin-top:20px;font-weight:300;">${body}</p>` : ""}
      </div>
      <div style="position:absolute;bottom:50px;width:30px;height:1px;background:${accentColor};"></div>
      ${slideCounter(slideNumber, totalSlides)}
    </div>`;
  },
};

export const CAROUSEL_TEMPLATES: CarouselTemplate[] = [
  modernTemplate,
  cleanTemplate,
  boldTemplate,
  minimalTemplate,
];

export function getCarouselTemplate(id: string): CarouselTemplate | undefined {
  return CAROUSEL_TEMPLATES.find((t) => t.id === id);
}
