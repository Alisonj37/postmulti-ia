// Templates versionados do HyperFrames Studio.
//
// Um template pega o que o usuário digitou e devolve a composição — o HTML que
// o renderer abre no Chrome. A estrutura NÃO foi inventada: é a mesma que
// passou no `hyperframes check` da versão 0.8.17 (ver
// workers/hyperframes/smoke/composition.html), com as duas lições que só
// apareceram ali:
//
//   1. NADA de biblioteca por CDN. Com GSAP vindo de fora, uma queda de rede
//      derruba a animação e o check acusa "Timeline did not advance". Animação
//      aqui é CSS puro;
//   2. `data-no-timeline` no elemento raiz. Sem ele o motor espera 45 SEGUNDOS
//      por uma timeline JS que nunca chega — em TODO render.
//
// VERSÃO NO NOME, de propósito: "news-vertical-v1" e não "news-vertical". Um
// projeto renderizado hoje precisa continuar rendendo o mesmo vídeo amanhã. Se
// o template mudar de um jeito que altere o resultado, nasce um v2 e o v1 fica
// como está — o plano é explícito sobre não mexer em template já usado.

/** Texto do usuário nunca entra cru no HTML. */
export function escapeHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface TemplateInput {
  title: string;
  subtitle?: string;
  brand?: string;
  cta?: string;
  /** URL de imagem de fundo. Só http(s) — ver imagemSegura. */
  imageUrl?: string;
  width: number;
  height: number;
  durationSeconds: number;
}

export interface TemplateDef {
  id: string;
  nome: string;
  descricao: string;
  /** Formatos em que este template foi pensado para funcionar. */
  formatos: string[];
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: "news-vertical-v1",
    nome: "Notícia",
    descricao: "Manchete grande, imagem ao fundo e faixa de marca. Feito para Reels, Shorts e TikTok.",
    formatos: ["9:16", "4:5", "1:1"],
  },
  {
    id: "product-review-v1",
    nome: "Review de produto",
    descricao: "Nome do produto em destaque, subtítulo com o veredito e chamada para ação.",
    formatos: ["9:16", "4:5", "1:1", "16:9"],
  },
  {
    id: "short-video-v1",
    nome: "Vídeo curto",
    descricao: "Gancho na abertura e texto grande. O mais simples, para testar rápido.",
    formatos: ["9:16", "4:5", "1:1", "16:9"],
  },
  {
    id: "article-to-video-v1",
    nome: "Artigo em vídeo",
    descricao: "Título, resumo e marca — para transformar um post do site em vídeo.",
    formatos: ["16:9", "1:1", "9:16"],
  },
];

/**
 * Só deixa passar imagem por http(s).
 *
 * O renderer é um navegador de verdade dentro da nossa infraestrutura: uma URL
 * `file://` leria disco do container, e um endereço interno alcançaria serviço
 * que não deveria estar ao alcance de composição nenhuma. É a proteção contra
 * SSRF que o plano exige (Fase 15), no ponto onde a URL entra.
 */
export function imagemSegura(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase();
    const bloqueado =
      host === "localhost" ||
      host === "0.0.0.0" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
    return bloqueado ? null : u.toString();
  } catch {
    return null;
  }
}

const CSS_BASE = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { overflow: hidden; background: #0b1120; }
  body { font-family: "Liberation Sans", Arial, sans-serif; }
  .clip { position: absolute; }
  @keyframes hfSurgirCima { from { opacity: 0; transform: translateY(-30px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes hfSurgirBaixo { from { opacity: 0; transform: translateY(60px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes hfCrescer { from { transform: scaleX(0); } to { transform: scaleX(1); } }
  @keyframes hfAparecer { from { opacity: 0; } to { opacity: 1; } }
`;

/**
 * Monta a composição.
 *
 * As medidas entram em três lugares que precisam concordar: o meta viewport, o
 * CSS do body e os data-width/data-height do raiz. Divergir faz o motor
 * capturar num tamanho e o navegador desenhar noutro — o vídeo sai cortado, e
 * a causa não é óbvia olhando o resultado.
 */
export function buildComposition(templateId: string, entrada: TemplateInput): string {
  const { width, height, durationSeconds: dur } = entrada;
  const titulo = escapeHtml(entrada.title || "");
  const subtitulo = escapeHtml(entrada.subtitle || "");
  const marca = escapeHtml(entrada.brand || "");
  const cta = escapeHtml(entrada.cta || "");
  const imagem = imagemSegura(entrada.imageUrl);

  // O tamanho da fonte acompanha a largura: um título de 104px é bonito em
  // 1080 de largura e estoura em 1080x1080 com texto longo.
  const escala = width / 1080;
  const tamTitulo = Math.round((titulo.length > 60 ? 76 : 104) * escala);
  const tamSub = Math.round(44 * escala);
  const margem = Math.round(80 * escala);

  const fundo = imagem
    ? `<div id="hf-fundo" class="clip" data-start="0" data-duration="${dur}" data-track-index="0"
         style="inset:0;background-image:url('${imagem}');background-size:cover;background-position:center"></div>
       <div id="hf-veu" class="clip" data-start="0" data-duration="${dur}" data-track-index="1"
         style="inset:0;background:linear-gradient(180deg, rgba(11,17,32,.35) 0%, rgba(11,17,32,.92) 70%)"></div>`
    : `<div id="hf-fundo" class="clip" data-start="0" data-duration="${dur}" data-track-index="0"
         style="inset:0;background:radial-gradient(circle at 50% 35%, #1e3a8a 0%, #0b1120 70%)"></div>`;

  const blocos: string[] = [fundo];

  if (marca) {
    blocos.push(
      `<div id="hf-marca" class="clip" data-start="0" data-duration="${dur}" data-track-index="2"
        style="top:${margem * 1.5}px;left:${margem}px;font-size:${Math.round(34 * escala)}px;letter-spacing:${Math.round(6 * escala)}px;color:#38bdf8;text-transform:uppercase;animation:hfSurgirCima .6s ease-out 0s both">${marca}</div>`,
    );
  }

  blocos.push(
    `<div id="hf-titulo" class="clip" data-start="0" data-duration="${dur}" data-track-index="3"
      style="bottom:${Math.round(height * 0.3)}px;left:${margem}px;right:${margem}px;font-size:${tamTitulo}px;line-height:1.08;font-weight:800;color:#fff;animation:hfSurgirBaixo .9s ease-out .3s both">${titulo}</div>`,
  );

  blocos.push(
    `<div id="hf-linha" class="clip" data-start="0" data-duration="${dur}" data-track-index="4"
      style="bottom:${Math.round(height * 0.24)}px;left:${margem}px;width:${Math.round(240 * escala)}px;height:${Math.round(10 * escala)}px;background:#38bdf8;transform-origin:left center;animation:hfCrescer .6s ease-out .9s both"></div>`,
  );

  if (subtitulo) {
    blocos.push(
      `<div id="hf-sub" class="clip" data-start="0" data-duration="${dur}" data-track-index="5"
        style="bottom:${Math.round(height * 0.14)}px;left:${margem}px;right:${margem}px;font-size:${tamSub}px;line-height:1.3;color:#cbd5e1;animation:hfAparecer .6s ease-out 1.2s both">${subtitulo}</div>`,
    );
  }

  if (cta) {
    blocos.push(
      `<div id="hf-cta" class="clip" data-start="0" data-duration="${dur}" data-track-index="6"
        style="bottom:${margem}px;left:${margem}px;right:${margem}px;font-size:${Math.round(40 * escala)}px;font-weight:700;color:#38bdf8;animation:hfAparecer .6s ease-out 1.6s both">${cta}</div>`,
    );
  }

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <style>
      html, body { width: ${width}px; height: ${height}px; }
      ${CSS_BASE}
    </style>
  </head>
  <body>
    <div
      id="root"
      data-composition-id="main"
      data-no-timeline
      data-start="0"
      data-duration="${dur}"
      data-width="${width}"
      data-height="${height}"
      data-template="${escapeHtml(templateId)}"
    >
${blocos.map((b) => `      ${b}`).join("\n")}
    </div>
  </body>
</html>`;
}
