import { FORMATOS } from "./hyperframes";
import type { MotionDesign } from "./motionDesign";
import { normalizeMotionVisual, type MotionVisualOptions } from "./motionOptions";
import {
  validateMotionComposition,
  type MotionComposition,
  type MotionCompositionRequest,
  type MotionTween,
} from "./motionComposition";

export type MotionStyleCategory = "20-styles" | "pro-extra";

export interface MotionStylePalette {
  background: string;
  surface: string;
  text: string;
  primary: string;
  accent: string;
}

export interface MotionStylePresetConfig {
  template?: string;
  font?: MotionDesign["font"];
  textAnimation?: string;
  showParticles?: boolean;
  showProgressBar?: boolean;
  colors?: {
    background: string;
    text: string;
    primary: string;
    accent: string;
  };
}

export interface MotionStyleCommand {
  id: string;
  number: number;
  name: string;
  labelPt: string;
  command: string;
  aliases: string[];
  category: MotionStyleCategory;
  pillBg: string;
  pillText: string;
  badge: string;
  whatItDoes: string;
  howToUse: string;
  bestFor: string;
  palette: MotionStylePalette;
  textReveal: MotionVisualOptions["textReveal"];
  treatment: MotionVisualOptions["treatment"];
  promptDirective: string;
  presetDesign: MotionStylePresetConfig;
}

export const MOTION_STYLE_COMMANDS: MotionStyleCommand[] = [
  // ============================================================================
  // OS 20 ESTILOS DA IMAGEM (@lesnocodeurs)
  // ============================================================================
  {
    id: "particles",
    number: 1,
    name: "Particles",
    labelPt: "Partículas Dinâmicas",
    command: "/particles",
    aliases: ["particles", "particulas", "partículas", "/particles"],
    category: "20-styles",
    pillBg: "#172554",
    pillText: "#ffffff",
    badge: "PARTICLES FX",
    whatItDoes:
      "Cria uma atmosfera espacial e tecnológica com dezenas de partículas luminosas flutuando, orbitando e explodindo suavemente ao redor do título e do produto.",
    howToUse:
      "Clique no botão 'Particles' ou digite /particles no prompt. Ideal para vídeos de tecnologia, IA, lançamentos digitais e introduções de alto impacto.",
    bestFor: "SaaS, Inteligência Artificial, Eventos Tech, Lançamentos",
    palette: {
      background: "#060b19",
      surface: "#111c38",
      text: "#f8fafc",
      primary: "#38bdf8",
      accent: "#818cf8",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO PARTICLES (/particles): Fundo noturno profundo (#060b19) com constelação de partículas SVG (#md-fx-1 a #md-fx-6) flutuando em diferentes escalas e opacidades, anéis orbitais luminosos e entrada das palavras com expansão energética.",
    presetDesign: {
      template: "kinetic-title",
      font: "sans",
      textAnimation: "scale-pop",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#060b19",
        text: "#f8fafc",
        primary: "#38bdf8",
        accent: "#818cf8",
      },
    },
  },
  {
    id: "liquid-morph",
    number: 2,
    name: "Liquid Morph",
    labelPt: "Metamorfose Líquida",
    command: "/liquid-morph",
    aliases: ["liquid morph", "liquid-morph", "metamorfose liquida", "/liquid-morph"],
    category: "20-styles",
    pillBg: "#3b66f5",
    pillText: "#ffffff",
    badge: "LIQUID MORPH",
    whatItDoes:
      "Gera formas orgânicas fluidas (blobs líquidos em SVG) que se deformam, giram e se fundem continuamente atrás dos cartões e títulos com movimento hipnótico.",
    howToUse:
      "Selecione 'Liquid Morph' ou digite /liquid-morph. Excelente para marcas criativas, beleza, design, moda, apps modernos e transições suaves.",
    bestFor: "Moda, Cosméticos, Estúdios Criativos, Apps Mobile",
    palette: {
      background: "#081229",
      surface: "#132347",
      text: "#ffffff",
      primary: "#3b82f6",
      accent: "#06b6d4",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO LIQUID MORPH (/liquid-morph): Formas orgânicas fluidas em SVG (blobs curvos com gradientes azul/ciano) que escalam, giram e mudam de proporção com ease sine.inOut, combinadas com tipografia fluida.",
    presetDesign: {
      template: "split-reveal",
      font: "sans",
      textAnimation: "slide-up",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#081229",
        text: "#ffffff",
        primary: "#3b82f6",
        accent: "#06b6d4",
      },
    },
  },
  {
    id: "neon-glow",
    number: 3,
    name: "Neon Glow",
    labelPt: "Brilho Neon Cyberpunk",
    command: "/neon-glow",
    aliases: ["neon glow", "neon-glow", "brilho neon", "/neon-glow"],
    category: "20-styles",
    pillBg: "#1e1b4b",
    pillText: "#ffffff",
    badge: "NEON GLOW",
    whatItDoes:
      "Aplica contornos luminosos intensos (efeito tubo de neon e laser), sombras brilhantes pulsantes e alto contraste noturno para chamar atenção imediata no feed.",
    howToUse:
      "Clique em 'Neon Glow' ou use /neon-glow no prompt. Perfeito para ofertas relâmpago, vida noturna, games, música, cripto e anúncios de alta retenção.",
    bestFor: "Games, Baladas/Eventos, Ofertas Black Friday, Fitness",
    palette: {
      background: "#070414",
      surface: "#150d30",
      text: "#ffffff",
      primary: "#a855f7",
      accent: "#00f5d4",
    },
    textReveal: "letters",
    treatment: "graphic",
    promptDirective:
      "ESTILO NEON GLOW (/neon-glow): Molduras e textos com efeito neon intenso (text-shadow e box-shadow multicamadas em roxo #a855f7 e ciano #00f5d4), linhas de laser pulsantes e fundo escuro profundo.",
    presetDesign: {
      template: "kinetic-title",
      font: "sans",
      textAnimation: "glitch",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#070414",
        text: "#ffffff",
        primary: "#a855f7",
        accent: "#00f5d4",
      },
    },
  },
  {
    id: "y2k-chrome",
    number: 4,
    name: "Y2K Chrome",
    labelPt: "Cromado Futurista Y2K",
    command: "/y2k-chrome",
    aliases: ["y2k chrome", "y2k-chrome", "cromado y2k", "/y2k-chrome"],
    category: "20-styles",
    pillBg: "#b0c4de",
    pillText: "#0f172a",
    badge: "Y2K CHROME 2000",
    whatItDoes:
      "Recria a estética futurista anos 2000 com superfícies metálicas prateadas, estrelas de 4 pontas (sparkles), elipses orbitais inclinadas e reflexos cromados.",
    howToUse:
      "Ative 'Y2K Chrome' ou digite /y2k-chrome. Muito usado em estética Gen-Z, streetwear, música pop/eletrônica, acessórios e lançamentos virais no TikTok/Reels.",
    bestFor: "Streetwear, Estética Gen-Z, TikTok/Reels Virais, Música",
    palette: {
      background: "#0f172a",
      surface: "#1e293b",
      text: "#f8fafc",
      primary: "#cbd5e1",
      accent: "#38bdf8",
    },
    textReveal: "letters",
    treatment: "graphic",
    promptDirective:
      "ESTILO Y2K CHROME (/y2k-chrome): Estética metálica anos 2000 com gradientes prateados/cromados, estrelas de 4 pontas (sparkles SVG), anéis elípticos inclinados e bordas brilhantes espelhadas.",
    presetDesign: {
      template: "kinetic-title",
      font: "sans",
      textAnimation: "scale-pop",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#0f172a",
        text: "#f8fafc",
        primary: "#cbd5e1",
        accent: "#38bdf8",
      },
    },
  },
  {
    id: "kinetic-type",
    number: 5,
    name: "Kinetic Type",
    labelPt: "Tipografia Cinética",
    command: "/kinetic-type",
    aliases: ["kinetic type", "kinetic-type", "tipografia cinetica", "tipografia cinética", "/kinetic-type"],
    category: "20-styles",
    pillBg: "#fde047",
    pillText: "#111827",
    badge: "KINETIC TYPE",
    whatItDoes:
      "Transforma as palavras na atração principal do vídeo: textos gigantes entram em ritmo acelerado, alternando peso, escala, rotação e faixas de contraste amarelo/preto.",
    howToUse:
      "Clique em 'Kinetic Type' ou digite /kinetic-type. Ideal quando você quer transmitir uma mensagem forte, manifesto, gancho de vendas ou anúncio rápido sem depender de fotos.",
    bestFor: "Ganchos de Vendas, Manifestos, Reels Dinâmicos, Cortes de Podcast",
    palette: {
      background: "#0a0a0a",
      surface: "#171717",
      text: "#ffffff",
      primary: "#fde047",
      accent: "#f97316",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO KINETIC TYPE (/kinetic-type): Tipografia cinética gigante ocupando o palco inteiro, palavras entrando com impacto rítmico (back.out), faixas de destaque amarelo vibrante (#fde047) com texto preto e cortes rápidos.",
    presetDesign: {
      template: "kinetic-title",
      font: "sans",
      textAnimation: "scale-pop",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#0a0a0a",
        text: "#ffffff",
        primary: "#fde047",
        accent: "#f97316",
      },
    },
  },
  {
    id: "paper-cutout",
    number: 6,
    name: "Paper Cutout",
    labelPt: "Recorte de Papel / Colagem",
    command: "/paper-cutout",
    aliases: ["paper cutout", "paper-cutout", "recorte de papel", "colagem", "/paper-cutout"],
    category: "20-styles",
    pillBg: "#f5b041",
    pillText: "#111827",
    badge: "PAPER CUTOUT",
    whatItDoes:
      "Simula recortes de papel artesanal e colagem em camadas com bordas brancas recortadas, sombras projetadas realistas e movimento estilo stop-motion.",
    howToUse:
      "Selecione 'Paper Cutout' ou digite /paper-cutout. Ótimo para storytelling criativo, conteúdo educativo, gastronomia, cultura e marcas humanizadas.",
    bestFor: "Storytelling, Educação, Gastronomia, Marcas Artesanais",
    palette: {
      background: "#fef3c7",
      surface: "#ffffff",
      text: "#1f2937",
      primary: "#ea580c",
      accent: "#2563eb",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO PAPER CUTOUT (/paper-cutout): Colagem de recortes de papel em camadas sobre fundo creme (#fef3c7), cartões e etiquetas inclinadas com borda branca espessa e sombra curta dura, entrando com leve rotação stop-motion.",
    presetDesign: {
      template: "quote-card",
      font: "serif",
      textAnimation: "scale-pop",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#1f2937",
        text: "#fef3c7",
        primary: "#f59e0b",
        accent: "#ef4444",
      },
    },
  },
  {
    id: "holographic",
    number: 7,
    name: "Holographic",
    labelPt: "Holográfico Iridescente",
    command: "/holographic",
    aliases: ["holographic", "holografico", "holográfico", "/holographic"],
    category: "20-styles",
    pillBg: "#b3a8f8",
    pillText: "#111827",
    badge: "HOLOGRAPHIC PRISM",
    whatItDoes:
      "Cria reflexos furta-cor e gradientes iridescentes (lavanda, rosa, ciano e dourado suave) que brilham como um cartão holográfico premium em movimento.",
    howToUse:
      "Clique em 'Holographic' ou digite /holographic. Recomendado para produtos premium, beleza, Web3, ingressos VIP, estética futurista clean e lançamentos exclusivos.",
    bestFor: "Beleza/Skincare, Produtos VIP, Moda, Eventos Exclusivos",
    palette: {
      background: "#0f0c24",
      surface: "#1e1b4b",
      text: "#ffffff",
      primary: "#c084fc",
      accent: "#38bdf8",
    },
    textReveal: "letters",
    treatment: "graphic",
    promptDirective:
      "ESTILO HOLOGRAPHIC (/holographic): Superfícies iridescentes furta-cor com gradientes multi-stop (lilás #c084fc, ciano #38bdf8, rosa #f472b6), feixes de luz prismáticos e brilho suave translúcido.",
    presetDesign: {
      template: "split-reveal",
      font: "sans",
      textAnimation: "slide-up",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#0f0c24",
        text: "#ffffff",
        primary: "#c084fc",
        accent: "#38bdf8",
      },
    },
  },
  {
    id: "isometric",
    number: 8,
    name: "Isometric",
    labelPt: "3D Isométrico",
    command: "/isometric",
    aliases: ["isometric", "isometrico", "isométrico", "/isometric"],
    category: "20-styles",
    pillBg: "#8ec5fc",
    pillText: "#0f172a",
    badge: "ISOMETRIC 3D",
    whatItDoes:
      "Constrói blocos, plataformas e grades em perspectiva isométrica 3D (30°) que se encaixam e flutuam em camadas para explicar sistemas, processos ou produtos.",
    howToUse:
      "Clique em 'Isometric' ou digite /isometric. Ideal para vídeos explicativos B2B, LinkedIn, arquitetura de software, logística, finanças e engenharia.",
    bestFor: "LinkedIn B2B, SaaS, Finanças, Logística, Engenharia",
    palette: {
      background: "#0b192c",
      surface: "#162a45",
      text: "#f8fafc",
      primary: "#60a5fa",
      accent: "#34d399",
    },
    textReveal: "block",
    treatment: "graphic",
    promptDirective:
      "ESTILO ISOMETRIC (/isometric): Ilustração de cubos e plataformas 3D isométricas em SVG (losangos e faces laterais sombreadas), acompanhadas de cartões informativos que flutuam no eixo Y.",
    presetDesign: {
      template: "split-reveal",
      font: "sans",
      textAnimation: "slide-up",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#0b192c",
        text: "#f8fafc",
        primary: "#60a5fa",
        accent: "#34d399",
      },
    },
  },
  {
    id: "ascii-art",
    number: 9,
    name: "ASCII art",
    labelPt: "Arte ASCII / Terminal Hacker",
    command: "/ascii-art",
    aliases: ["ascii art", "ascii-art", "ascii", "/ascii-art"],
    category: "20-styles",
    pillBg: "#111812",
    pillText: "#ffffff",
    badge: "ASCII // TERMINAL",
    whatItDoes:
      "Estiliza o vídeo como um terminal de código futurista com fonte monoespaçada, molduras feitas de caracteres ASCII (+---+, //, ###), cursor piscante e estética dev/hacker.",
    howToUse:
      "Selecione 'ASCII art' ou digite /ascii-art. Perfeito para desenvolvedores, inteligência artificial, cibersegurança, automação e comunidades tech.",
    bestFor: "Devs, Programação, Cibersegurança, Automação, IA",
    palette: {
      background: "#050806",
      surface: "#0d1610",
      text: "#dcfce7",
      primary: "#22c55e",
      accent: "#4ade80",
    },
    textReveal: "letters",
    treatment: "graphic",
    promptDirective:
      "ESTILO ASCII ART (/ascii-art): Estética de terminal matrix/hacker com fonte monoespaçada, arte e divisórias em caracteres ASCII ([===], //, :::, +++), verde fosforescente (#22c55e) sobre preto (#050806).",
    presetDesign: {
      template: "lower-third",
      font: "mono",
      textAnimation: "typewriter",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#050806",
        text: "#dcfce7",
        primary: "#22c55e",
        accent: "#4ade80",
      },
    },
  },
  {
    id: "clay-3d",
    number: 10,
    name: "Clay 3D",
    labelPt: "Clay 3D / Massinha Soft",
    command: "/clay-3d",
    aliases: ["clay 3d", "clay-3d", "claymation", "/clay-3d"],
    category: "20-styles",
    pillBg: "#fb8c48",
    pillText: "#111827",
    badge: "CLAY 3D SOFT",
    whatItDoes:
      "Aplica aparência de elementos 3D fofos e arredondados (estilo massinha/claymorphism) com sombras internas suaves, bordas super curvas e movimento elástico (bounce).",
    howToUse:
      "Clique em 'Clay 3D' ou digite /clay-3d. Excelente para aplicativos amigáveis, educação infantil, startups, fintechs modernas e carrosséis animados no Instagram.",
    bestFor: "Apps, Startups, Educação, Produtos Digitais Amigáveis",
    palette: {
      background: "#1e1b2e",
      surface: "#2d2644",
      text: "#fff7ed",
      primary: "#fb923c",
      accent: "#f472b6",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO CLAY 3D (/clay-3d): Estética Claymorphism 3D com formas super arredondadas (border-radius 32px), sombras internas volumétricas dando aspecto de massinha 3D macia e animações elásticas suaves (back.out).",
    presetDesign: {
      template: "quote-card",
      font: "sans",
      textAnimation: "scale-pop",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#1e1b2e",
        text: "#fff7ed",
        primary: "#fb923c",
        accent: "#f472b6",
      },
    },
  },
  {
    id: "retro-vhs",
    number: 11,
    name: "Retro VHS",
    labelPt: "Retrô VHS Anos 90",
    command: "/retro-vhs",
    aliases: ["retro vhs", "retro-vhs", "vhs", "/retro-vhs"],
    category: "20-styles",
    pillBg: "#1e293b",
    pillText: "#ffffff",
    badge: "REC // VHS 1998",
    whatItDoes:
      "Adiciona interface de filmadora antiga anos 90 com indicador 'REC', timecode 'PLAY 00:04:12', linhas de scanline horizontais e leve aberração cromática retrô.",
    howToUse:
      "Selecione 'Retro VHS' ou digite /retro-vhs. Muito forte para bastidores, nostalgia, lifestyle, música, moda urbana e storytelling documental.",
    bestFor: "Bastidores, Moda Urbana, Música, Documentários, Nostalgia",
    palette: {
      background: "#090d16",
      surface: "#161f33",
      text: "#f1f5f9",
      primary: "#ef4444",
      accent: "#38bdf8",
    },
    textReveal: "letters",
    treatment: "graphic",
    promptDirective:
      "ESTILO RETRO VHS (/retro-vhs): Moldura de filmadora VHS anos 90 com indicador 'REC', cantoneiras de viewfinder, timecode monoespaçado 'PLAY SLP 00:00:08', scanlines sutis e desvio cromático vermelho/ciano.",
    presetDesign: {
      template: "lower-third",
      font: "mono",
      textAnimation: "glitch",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#090d16",
        text: "#f1f5f9",
        primary: "#ef4444",
        accent: "#38bdf8",
      },
    },
  },
  {
    id: "comic-book",
    number: 12,
    name: "Comic Book",
    labelPt: "Quadrinhos / Pop-Art",
    command: "/comic-book",
    aliases: ["comic book", "comic-book", "quadrinhos", "pop art", "/comic-book"],
    category: "20-styles",
    pillBg: "#facc15",
    pillText: "#111827",
    badge: "COMIC POP!",
    whatItDoes:
      "Cria estética de história em quadrinhos (HQ) com painéis angulares, contornos pretos grossos, balões de impacto amarelo/vermelho e entrada explosiva.",
    howToUse:
      "Clique em 'Comic Book' ou digite /comic-book. Perfeito para promoções relâmpago, entretenimento, cultura geek, curiosidades e chamadas super divertidas.",
    bestFor: "Promoções, Cultura Pop/Geek, Curiosidades, Entretenimento",
    palette: {
      background: "#111827",
      surface: "#fef08a",
      text: "#ffffff",
      primary: "#facc15",
      accent: "#ef4444",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO COMIC BOOK (/comic-book): Visual de quadrinhos Pop-Art com explosões estreladas em SVG, caixas de diálogo amarelas (#facc15) e vermelhas (#ef4444) com borda preta de 4px e sombra dura.",
    presetDesign: {
      template: "kinetic-title",
      font: "sans",
      textAnimation: "scale-pop",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#111827",
        text: "#ffffff",
        primary: "#facc15",
        accent: "#ef4444",
      },
    },
  },
  {
    id: "split-flap",
    number: 13,
    name: "Split Flap",
    labelPt: "Painel de Aeroporto (Split Flap)",
    command: "/split-flap",
    aliases: ["split flap", "split-flap", "painel de aeroporto", "/split-flap"],
    category: "20-styles",
    pillBg: "#18181b",
    pillText: "#ffffff",
    badge: "DEPARTURES // FLAP",
    whatItDoes:
      "Simula aqueles painéis mecânicos clássicos de aeroportos e estações de trem onde cada palavra ou bloco gira em cartões escuros divididos ao meio.",
    howToUse:
      "Selecione 'Split Flap' ou digite /split-flap. Sensacional para agências de viagens, eventos, contagens regressivas, agendas de shows e anúncios de datas.",
    bestFor: "Turismo/Viagens, Eventos, Agendas, Lançamentos com Data",
    palette: {
      background: "#09090b",
      surface: "#18181b",
      text: "#fafafa",
      primary: "#f59e0b",
      accent: "#10b981",
    },
    textReveal: "letters",
    treatment: "graphic",
    promptDirective:
      "ESTILO SPLIT FLAP (/split-flap): Painel mecânico de aeroporto com blocos escuros (#18181b), linha divisória central horizontal estilo charneira mecânica, tipografia monoespaçada amarela/branca e entrada sequencial.",
    presetDesign: {
      template: "lower-third",
      font: "mono",
      textAnimation: "typewriter",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#09090b",
        text: "#fafafa",
        primary: "#f59e0b",
        accent: "#10b981",
      },
    },
  },
  {
    id: "hand-drawn",
    number: 14,
    name: "Hand Drawn",
    labelPt: "Desenho à Mão / Sketch",
    command: "/hand-drawn",
    aliases: ["hand drawn", "hand-drawn", "desenho a mao", "sketch", "/hand-drawn"],
    category: "20-styles",
    pillBg: "#f8fafc",
    pillText: "#0f172a",
    badge: "HAND DRAWN SKETCH",
    whatItDoes:
      "Adiciona sublinhados rabiscados à mão, setas desenhadas em SVG, círculos de marca-texto ao redor das palavras-chave e estética de caderno criativo.",
    howToUse:
      "Clique em 'Hand Drawn' ou digite /hand-drawn. Ideal para aulas, mentorias, dicas práticas, psicologia, escrita criativa e explicações de quadro branco.",
    bestFor: "Mentorias, Cursos, Dicas Práticas, Criadores de Conteúdo",
    palette: {
      background: "#0f172a",
      surface: "#1e293b",
      text: "#f8fafc",
      primary: "#fbbf24",
      accent: "#38bdf8",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO HAND DRAWN (/hand-drawn): Traços desenhados à mão em SVG (setas curvas, sublinhados duplos irregulares e círculos rabiscados destacando palavras importantes) com estética editorial autêntica.",
    presetDesign: {
      template: "quote-card",
      font: "serif",
      textAnimation: "slide-up",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#0f172a",
        text: "#f8fafc",
        primary: "#fbbf24",
        accent: "#38bdf8",
      },
    },
  },
  {
    id: "blueprint",
    number: 15,
    name: "Blueprint",
    labelPt: "Planta Técnica / Engenharia",
    command: "/blueprint",
    aliases: ["blueprint", "planta tecnica", "planta técnica", "/blueprint"],
    category: "20-styles",
    pillBg: "#0d5c91",
    pillText: "#ffffff",
    badge: "BLUEPRINT // CAD 1:100",
    whatItDoes:
      "Cria o visual de uma planta arquitetônica/engenharia azul com grade milimetrada, linhas de cota técnica, miras de precisão e especificações em monoespaçado.",
    howToUse:
      "Selecione 'Blueprint' ou digite /blueprint. Excelente para arquitetura, engenharia, construção civil, indústria, automóveis e explicações técnicas passo a passo.",
    bestFor: "Arquitetura, Engenharia, Imobiliárias, Indústria, B2B",
    palette: {
      background: "#062c49",
      surface: "#0b436c",
      text: "#f0f9ff",
      primary: "#38bdf8",
      accent: "#bae6fd",
    },
    textReveal: "block",
    treatment: "graphic",
    promptDirective:
      "ESTILO BLUEPRINT (/blueprint): Fundo azul técnico (#062c49) com linhas de grade arquitetônica em SVG, cotas de medida, miras de precisão e bordas tracejadas estilo CAD.",
    presetDesign: {
      template: "split-reveal",
      font: "mono",
      textAnimation: "typewriter",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#062c49",
        text: "#f0f9ff",
        primary: "#38bdf8",
        accent: "#bae6fd",
      },
    },
  },
  {
    id: "physics",
    number: 16,
    name: "Physics",
    labelPt: "Física & Gravidade",
    command: "/physics",
    aliases: ["physics", "fisica", "física", "gravidade", "/physics"],
    category: "20-styles",
    pillBg: "#1d82f5",
    pillText: "#ffffff",
    badge: "PHYSICS ENGINE",
    whatItDoes:
      "Simula gravidade, queda livre, quique no chão (bounce.out) e colisão elástica entre os blocos de texto e elementos geométricos da cena.",
    howToUse:
      "Clique em 'Physics' ou digite /physics. Ótimo para vídeos dinâmicos que precisam prender a atenção nos primeiros 2 segundos com movimento físico inesperado.",
    bestFor: "Reels de Retenção, Esportes, Bebidas, Apps Dinâmicos",
    palette: {
      background: "#091526",
      surface: "#132847",
      text: "#ffffff",
      primary: "#3b82f6",
      accent: "#f59e0b",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO PHYSICS (/physics): Animações com gravidade e impacto físico usando eases bounce.out e elastic.out, esferas e pílulas que caem do topo e quicam sobre os cartões principais.",
    presetDesign: {
      template: "kinetic-title",
      font: "sans",
      textAnimation: "scale-pop",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#091526",
        text: "#ffffff",
        primary: "#3b82f6",
        accent: "#f59e0b",
      },
    },
  },
  {
    id: "pixel-art",
    number: 17,
    name: "Pixel art",
    labelPt: "Pixel Art 8-Bit Arcade",
    command: "/pixel-art",
    aliases: ["pixel art", "pixel-art", "8bit", "8-bit", "/pixel-art"],
    category: "20-styles",
    pillBg: "#6366f1",
    pillText: "#ffffff",
    badge: "8-BIT PIXEL ARCADE",
    whatItDoes:
      "Aplica estética retrô de videogame 8-bit/16-bit com blocos pixelados em SVG, barra de energia (HP/XP), cantos quadrados em degraus e cores vibrantes de fliperama.",
    howToUse:
      "Selecione 'Pixel art' ou digite /pixel-art. Ideal para gamificação, desafios, comunidades gamer, tecnologia retrô e campanhas criativas.",
    bestFor: "Games, Gamificação, Comunidades Geek, Desafios",
    palette: {
      background: "#131129",
      surface: "#221e47",
      text: "#ffffff",
      primary: "#818cf8",
      accent: "#34d399",
    },
    textReveal: "letters",
    treatment: "graphic",
    promptDirective:
      "ESTILO PIXEL ART (/pixel-art): Molduras em degraus pixelados 8-bit, ícones de blocos em grade SVG, barra de nível/XP estilo arcade e transições discretas de videogame.",
    presetDesign: {
      template: "lower-third",
      font: "mono",
      textAnimation: "typewriter",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#131129",
        text: "#ffffff",
        primary: "#818cf8",
        accent: "#34d399",
      },
    },
  },
  {
    id: "bauhaus",
    number: 18,
    name: "Bauhaus",
    labelPt: "Bauhaus Geométrico",
    command: "/bauhaus",
    aliases: ["bauhaus", "/bauhaus"],
    category: "20-styles",
    pillBg: "#dc2626",
    pillText: "#ffffff",
    badge: "BAUHAUS 1919",
    whatItDoes:
      "Combina formas geométricas puras (círculos, semicírculos, triângulos e grades ortogonais) nas cores primárias modernistas (vermelho, azul, amarelo e preto).",
    howToUse:
      "Clique em 'Bauhaus' ou digite /bauhaus. Excelente para design, arquitetura, arte, museus, agências de publicidade e marcas com forte identidade visual.",
    bestFor: "Design, Arquitetura, Agências, Editorial, Cultura",
    palette: {
      background: "#111111",
      surface: "#1f1f1f",
      text: "#f8fafc",
      primary: "#ef4444",
      accent: "#eab308",
    },
    textReveal: "block",
    treatment: "graphic",
    promptDirective:
      "ESTILO BAUHAUS (/bauhaus): Composição geométrica modernista com círculos, arcos e blocos retangulares em vermelho (#ef4444), amarelo (#eab308) e azul (#2563eb) deslizando em encaixe matemático.",
    presetDesign: {
      template: "split-reveal",
      font: "sans",
      textAnimation: "slide-up",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#111111",
        text: "#f8fafc",
        primary: "#ef4444",
        accent: "#eab308",
      },
    },
  },
  {
    id: "art-deco",
    number: 19,
    name: "Art déco",
    labelPt: "Art Déco Luxo Dourado",
    command: "/art-deco",
    aliases: ["art deco", "art déco", "art-deco", "/art-deco"],
    category: "20-styles",
    pillBg: "#11423b",
    pillText: "#ffffff",
    badge: "ART DECO LUXURY",
    whatItDoes:
      "Cria molduras simétricas de alto luxo com linhas duplas douradas, leques geométricos radiantes, losangos clássicos e tipografia serifada elegante.",
    howToUse:
      "Selecione 'Art déco' ou digite /art-deco. Perfeito para joalherias, imóveis de alto padrão, advocacia, clínicas de estética premium, vinhos e eventos de gala.",
    bestFor: "Imóveis de Luxo, Estética Premium, Joias, Advocacia, Eventos VIP",
    palette: {
      background: "#071f1b",
      surface: "#0d332d",
      text: "#fefce8",
      primary: "#d4af37",
      accent: "#facc15",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO ART DECO (/art-deco): Fundo verde-esmeralda escuro (#071f1b) com molduras geométricas simétricas e raios solares Art Déco em ouro metálico (#d4af37), tipografia serifada clássica e movimentos solenes.",
    presetDesign: {
      template: "quote-card",
      font: "serif",
      textAnimation: "slide-up",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#071f1b",
        text: "#fefce8",
        primary: "#d4af37",
        accent: "#facc15",
      },
    },
  },
  {
    id: "neo-brutalism",
    number: 20,
    name: "Neo-brutalism",
    labelPt: "Neo-Brutalismo Web",
    command: "/neo-brutalism",
    aliases: ["neo-brutalism", "neo brutalism", "neobrutalismo", "neo-brutalismo", "/neo-brutalism"],
    category: "20-styles",
    pillBg: "#fde047",
    pillText: "#111827",
    badge: "NEO-BRUTALISM",
    whatItDoes:
      "Aplica a tendência de design mais forte da web atual: blocos de cores vibrantes (amarelo ácido, lilás, verde-limão), bordas pretas grossas e sombras duras deslocadas (offset shadow).",
    howToUse:
      "Clique em 'Neo-brutalism' ou digite /neo-brutalism. Altíssima conversão para startups, Gumroad/infoprodutos, marketing digital, cursos e criadores modernos.",
    bestFor: "Infoprodutos, Marketing Digital, Startups, Carrosséis/Reels",
    palette: {
      background: "#18181b",
      surface: "#fde047",
      text: "#ffffff",
      primary: "#fde047",
      accent: "#a855f7",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO NEO-BRUTALISM (/neo-brutalism): Cartões e badges com cores vibrantes (#fde047, #a855f7, #4ade80), bordas pretas sólidas de 4px e sombra dura deslocada (box-shadow: 10px 10px 0px #000000), tipografia bold de alto impacto.",
    presetDesign: {
      template: "kinetic-title",
      font: "sans",
      textAnimation: "scale-pop",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#18181b",
        text: "#ffffff",
        primary: "#fde047",
        accent: "#a855f7",
      },
    },
  },

  // ============================================================================
  // +8 COMANDOS EXTRAS PRO (PARA DEIXAR O MOTION STUDIO COMPLETO)
  // ============================================================================
  {
    id: "glassmorphism-3d",
    number: 21,
    name: "Glassmorphism 3D",
    labelPt: "Vidro Translúcido Apple Vision",
    command: "/glassmorphism",
    aliases: ["glassmorphism", "glassmorphism 3d", "vidro fosco", "/glassmorphism"],
    category: "pro-extra",
    pillBg: "#0284c7",
    pillText: "#ffffff",
    badge: "VISION GLASS 3D",
    whatItDoes:
      "Cria painéis de vidro translúcido (estilo Apple VisionOS / iOS) com bordas especulares finas e esferas luminosas desfocadas passando por trás do vidro.",
    howToUse:
      "Clique em 'Glassmorphism 3D' ou digite /glassmorphism. Ideal para apresentações corporativas elegantes, SaaS, fintechs, clínicas e demonstrações de interface.",
    bestFor: "Fintechs, Apps iOS/SaaS, Apresentações Executivas, Saúde",
    palette: {
      background: "#040d1a",
      surface: "#0f243d",
      text: "#f8fafc",
      primary: "#38bdf8",
      accent: "#818cf8",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO GLASSMORPHISM 3D (/glassmorphism): Painéis translúcidos com borda especular clara (rgba(255,255,255,0.28)), orbes luminosos coloridos ao fundo e flutuação suave.",
    presetDesign: {
      template: "split-reveal",
      font: "sans",
      textAnimation: "slide-up",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#040d1a",
        text: "#f8fafc",
        primary: "#38bdf8",
        accent: "#818cf8",
      },
    },
  },
  {
    id: "bento-grid",
    number: 22,
    name: "Bento Grid Motion",
    labelPt: "Bento Grid (Estilo Apple Keynote)",
    command: "/bento-grid",
    aliases: ["bento grid", "bento-grid", "bento", "/bento-grid"],
    category: "pro-extra",
    pillBg: "#334155",
    pillText: "#ffffff",
    badge: "BENTO KEYNOTE",
    whatItDoes:
      "Organiza as informações em um mosaico modular de cartões arredondados (estilo apresentações da Apple) que se revelam em sequência sincronizada.",
    howToUse:
      "Selecione 'Bento Grid Motion' ou digite /bento-grid. Perfeito para listar benefícios de um produto, resumo de recursos, métricas e comparativos no LinkedIn ou Instagram.",
    bestFor: "Lançamento de Produtos, Resumo de Benefícios, LinkedIn, Tech",
    palette: {
      background: "#090a0f",
      surface: "#141722",
      text: "#f8fafc",
      primary: "#6366f1",
      accent: "#22d3ee",
    },
    textReveal: "block",
    treatment: "graphic",
    promptDirective:
      "ESTILO BENTO GRID (/bento-grid): Grade modular estilo Apple Keynote com múltiplos cartões arredondados revelando métricas, ícones e títulos em sequência organizada.",
    presetDesign: {
      template: "split-reveal",
      font: "sans",
      textAnimation: "scale-pop",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#090a0f",
        text: "#f8fafc",
        primary: "#6366f1",
        accent: "#22d3ee",
      },
    },
  },
  {
    id: "cyber-glitch",
    number: 23,
    name: "Cyber Glitch",
    labelPt: "Glitch Digital & RGB Split",
    command: "/cyber-glitch",
    aliases: ["cyber glitch", "cyber-glitch", "glitch", "/cyber-glitch"],
    category: "pro-extra",
    pillBg: "#db2777",
    pillText: "#ffffff",
    badge: "CYBER GLITCH // RGB",
    whatItDoes:
      "Gera cortes elétricos rápidos, deslocamento de canais RGB (ciano/magenta) e barras de interferência digital para vídeos cheios de adrenalina.",
    howToUse:
      "Clique em 'Cyber Glitch' ou digite /cyber-glitch. Muito usado em trailers, cortes de impacto, alertas urgentes, esportes radicais e música eletrônica.",
    bestFor: "Trailers, Alertas Urgentes, Esportes, E-sports, Eventos",
    palette: {
      background: "#07030d",
      surface: "#160a26",
      text: "#ffffff",
      primary: "#f43f5e",
      accent: "#06b6d4",
    },
    textReveal: "letters",
    treatment: "graphic",
    promptDirective:
      "ESTILO CYBER GLITCH (/cyber-glitch): Cortes elétricos com barras de interferência ciano (#06b6d4) e magenta (#f43f5e), micro-tremores horizontais e entrada rápida.",
    presetDesign: {
      template: "kinetic-title",
      font: "mono",
      textAnimation: "glitch",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#07030d",
        text: "#ffffff",
        primary: "#f43f5e",
        accent: "#06b6d4",
      },
    },
  },
  {
    id: "synthwave-outrun",
    number: 24,
    name: "Synthwave Outrun",
    labelPt: "Synthwave Anos 80 / Outrun",
    command: "/synthwave",
    aliases: ["synthwave", "outrun", "anos 80", "/synthwave"],
    category: "pro-extra",
    pillBg: "#7e22ce",
    pillText: "#ffffff",
    badge: "SYNTHWAVE 1984",
    whatItDoes:
      "Cria um horizonte anos 80 com sol listrado em gradiente laranja/magenta e grade neon em perspectiva no chão avançando em direção à câmera.",
    howToUse:
      "Selecione 'Synthwave Outrun' ou digite /synthwave. Excelente para estética retrô-futurista, canais de tecnologia, games, música e vídeos temáticos.",
    bestFor: "Canais de Tech/Games, Música, Eventos Temáticos, YouTube",
    palette: {
      background: "#0d0221",
      surface: "#1d0b3b",
      text: "#ffffff",
      primary: "#ff2a85",
      accent: "#00f0ff",
    },
    textReveal: "words",
    treatment: "graphic",
    promptDirective:
      "ESTILO SYNTHWAVE OUTRUN (/synthwave): Sol retrô anos 80 em SVG com listras horizontais e grade neon ciano/magenta no horizonte inferior sobre céu roxo profundo (#0d0221).",
    presetDesign: {
      template: "kinetic-title",
      font: "sans",
      textAnimation: "scale-pop",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#0d0221",
        text: "#ffffff",
        primary: "#ff2a85",
        accent: "#00f0ff",
      },
    },
  },
  {
    id: "data-hud",
    number: 25,
    name: "Data HUD Sci-Fi",
    labelPt: "HUD Tecnológico & Telemetria",
    command: "/data-hud",
    aliases: ["data hud", "data-hud", "hud", "sci-fi", "/data-hud"],
    category: "pro-extra",
    pillBg: "#0d9488",
    pillText: "#ffffff",
    badge: "HUD TELEMETRY",
    whatItDoes:
      "Exibe anéis de radar giratórios, medidores de progresso, miras circulares e indicadores de dados estilo Homem de Ferro / telemetria avançada.",
    howToUse:
      "Clique em 'Data HUD Sci-Fi' ou digite /data-hud. Perfeito para análises financeiras, dashboards, inteligência artificial, performance automotiva e segurança.",
    bestFor: "Finanças/Trading, IA, Automotivo, Dashboards, Performance",
    palette: {
      background: "#031114",
      surface: "#072227",
      text: "#ecfeff",
      primary: "#14b8a6",
      accent: "#38bdf8",
    },
    textReveal: "letters",
    treatment: "graphic",
    promptDirective:
      "ESTILO DATA HUD (/data-hud): Interface de telemetria Sci-Fi com anéis tracejados giratórios em SVG, cantoneiras táticas e indicadores técnicos monoespaçados.",
    presetDesign: {
      template: "lower-third",
      font: "mono",
      textAnimation: "typewriter",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#031114",
        text: "#ecfeff",
        primary: "#14b8a6",
        accent: "#38bdf8",
      },
    },
  },
  {
    id: "origami-fold",
    number: 26,
    name: "Origami Fold",
    labelPt: "Dobradura Geométrica (Origami)",
    command: "/origami-fold",
    aliases: ["origami fold", "origami-fold", "origami", "/origami-fold"],
    category: "pro-extra",
    pillBg: "#e11d48",
    pillText: "#ffffff",
    badge: "ORIGAMI FOLD",
    whatItDoes:
      "Anima painéis facetados poligonais (estilo dobradura de papel origami / low-poly) que se desdobram suavemente para revelar o conteúdo de cada cena.",
    howToUse:
      "Selecione 'Origami Fold' ou digite /origami-fold. Ótimo para marcas sofisticadas, design de produto, arquitetura e transições elegantes.",
    bestFor: "Design, Marcas Corporativas, Arquitetura, Storytelling",
    palette: {
      background: "#18101c",
      surface: "#2a1c30",
      text: "#fff1f2",
      primary: "#fb7185",
      accent: "#fbbf24",
    },
    textReveal: "block",
    treatment: "graphic",
    promptDirective:
      "ESTILO ORIGAMI FOLD (/origami-fold): Polígonos facetados em SVG (triângulos adjacentes em tons de coral e dourado) que se desdobram com escala e rotação sincronizada.",
    presetDesign: {
      template: "split-reveal",
      font: "serif",
      textAnimation: "slide-up",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#18101c",
        text: "#fff1f2",
        primary: "#fb7185",
        accent: "#fbbf24",
      },
    },
  },
  {
    id: "spotlight-stage",
    number: 27,
    name: "Spotlight Stage",
    labelPt: "Palco Iluminado (Spotlight)",
    command: "/spotlight",
    aliases: ["spotlight", "spotlight stage", "palco", "/spotlight"],
    category: "pro-extra",
    pillBg: "#ca8a04",
    pillText: "#ffffff",
    badge: "STAGE SPOTLIGHT",
    whatItDoes:
      "Cria um palco escuro cinematográfico com um feixe de luz cônico vindo do topo que ilumina diretamente a foto do seu produto ou a mensagem principal.",
    howToUse:
      "Clique em 'Spotlight Stage' ou digite /spotlight. Ideal quando você envia uma foto de produto (tênis, relógio, prato gourmet, livro) e quer destacá-la como estrela.",
    bestFor: "E-commerce, Fotos de Produto, Gastronomia, Lançamentos VIP",
    palette: {
      background: "#070709",
      surface: "#141418",
      text: "#fefce8",
      primary: "#eab308",
      accent: "#f8fafc",
    },
    textReveal: "words",
    treatment: "realistic",
    promptDirective:
      "ESTILO SPOTLIGHT STAGE (/spotlight): Feixe de luz cônico dramático em SVG vindo do topo sobre palco escuro (#070709), destacando a imagem e o título com aura dourada.",
    presetDesign: {
      template: "split-reveal",
      font: "serif",
      textAnimation: "slide-up",
      showParticles: true,
      showProgressBar: true,
      colors: {
        background: "#070709",
        text: "#fefce8",
        primary: "#eab308",
        accent: "#f8fafc",
      },
    },
  },
  {
    id: "swiss-grid",
    number: 28,
    name: "Minimal Swiss Grid",
    labelPt: "Design Suíço Editorial",
    command: "/swiss-grid",
    aliases: ["swiss grid", "swiss-grid", "design suico", "design suíço", "/swiss-grid"],
    category: "pro-extra",
    pillBg: "#dc2626",
    pillText: "#ffffff",
    badge: "SWISS INTERNATIONAL",
    whatItDoes:
      "Aplica o clássico Design Internacional Suíço: linhas divisórias finas visíveis, numeração grande (01, 02, 03), alinhamento matemático rigoroso e tipografia limpa.",
    howToUse:
      "Selecione 'Minimal Swiss Grid' ou digite /swiss-grid. Perfeito para carrosséis em vídeo no LinkedIn, consultorias, escritórios, moda minimalista e portfólios.",
    bestFor: "LinkedIn, Consultorias, Moda Minimalista, Portfólios, Editorial",
    palette: {
      background: "#0c0c0e",
      surface: "#18181c",
      text: "#ffffff",
      primary: "#ef4444",
      accent: "#a1a1aa",
    },
    textReveal: "block",
    treatment: "graphic",
    promptDirective:
      "ESTILO MINIMAL SWISS GRID (/swiss-grid): Grade editorial suíça com linhas ortogonais finas visíveis (1px), numeração gigante de seção (01 // 02 // 03) e tipografia sans-serif rigorosamente alinhada.",
    presetDesign: {
      template: "lower-third",
      font: "sans",
      textAnimation: "slide-up",
      showParticles: false,
      showProgressBar: true,
      colors: {
        background: "#0c0c0e",
        text: "#ffffff",
        primary: "#ef4444",
        accent: "#a1a1aa",
      },
    },
  },
];

/**
 * Detecta se o texto/prompt do usuário contém algum dos 28 comandos ou nomes de estilo.
 */
export function detectMotionStyleCommand(promptText: string): MotionStyleCommand | null {
  if (!promptText || !promptText.trim()) return null;
  const normalized = promptText.toLowerCase();

  // 1. Prioridade para comando explícito com barra (ex: /neon-glow, /particles)
  for (const style of MOTION_STYLE_COMMANDS) {
    if (normalized.includes(style.command.toLowerCase())) {
      return style;
    }
  }

  // 2. Busca por nome exato ou alias delimitado
  for (const style of MOTION_STYLE_COMMANDS) {
    for (const alias of style.aliases) {
      const cleanAlias = alias.toLowerCase().trim();
      if (!cleanAlias) continue;
      const escaped = cleanAlias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
      if (regex.test(normalized)) {
        return style;
      }
    }
  }

  return null;
}

function escapeHtmlText(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function extractCleanTopicLines(rawPrompt: string, style: MotionStyleCommand, count: number): string[] {
  let cleaned = rawPrompt || "";
  cleaned = cleaned.replace(new RegExp(style.command, "gi"), " ");
  cleaned = cleaned.replace(/\[ESTILO MOTION:[^\]]*\]/gi, " ");
  cleaned = cleaned.replace(/ESTILO\s+[A-Z0-9\s\-/()]+\s*:/gi, " ");

  const rawParts = cleaned
    .split(/\n+|(?=[-•]\s*Cena\s*\d)|[.!?]+\s+|\s+\|\s+/i)
    .map((part) => part.replace(/^[-•*]\s*/, "").trim())
    .filter((part) => part.length > 2);

  const fallbacks = [
    `${style.name} — ${style.labelPt}`,
    style.whatItDoes.slice(0, 95),
    `Destaque profissional com ${style.name} no PostMulti IA`,
    `Ideal para ${style.bestFor}`,
    `Ritmo visual dinâmico e alta retenção`,
    `Pronto para publicar em todas as redes`,
  ];

  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const candidate = rawParts[i] || rawParts[0] || fallbacks[i % fallbacks.length];
    const cleanLine = candidate.replace(/^Cena\s*\d+\s*(?:\([^)]*\))?\s*[:—-]?\s*/i, "").trim() || candidate;
    out.push(cleanLine);
  }
  return out;
}

function buildStyleSvgElements(
  style: MotionStyleCommand,
  width: number,
  height: number,
  primary: string,
  accent: string
): string {
  const cx = Math.round(width * 0.5);
  const cy = Math.round(height * 0.5);
  const rMain = Math.round(Math.min(width, height) * 0.28);

  switch (style.id) {
    case "particles":
      return (
        `<circle id="md-orb-1" class="md-shape" cx="${Math.round(width * 0.2)}" cy="${Math.round(height * 0.22)}" r="18" fill="${primary}" opacity="0.75" />` +
        `<circle id="md-orb-2" class="md-shape" cx="${Math.round(width * 0.82)}" cy="${Math.round(height * 0.2)}" r="26" fill="${accent}" opacity="0.55" />` +
        `<circle id="md-fx-3" class="md-shape" cx="${Math.round(width * 0.78)}" cy="${Math.round(height * 0.78)}" r="20" fill="${primary}" opacity="0.65" />` +
        `<circle id="md-fx-4" class="md-shape" cx="${Math.round(width * 0.18)}" cy="${Math.round(height * 0.75)}" r="30" fill="${accent}" opacity="0.45" />` +
        `<circle id="md-fx-orbit" class="md-shape" cx="${cx}" cy="${cy}" r="${rMain}" fill="none" stroke="${primary}" stroke-width="2" stroke-dasharray="12 18" opacity="0.32" />`
      );

    case "liquid-morph":
      return (
        `<ellipse id="md-orb-1" class="md-shape" cx="${Math.round(width * 0.72)}" cy="${Math.round(height * 0.26)}" rx="${Math.round(rMain * 0.95)}" ry="${Math.round(rMain * 0.68)}" fill="${primary}" opacity="0.32" />` +
        `<ellipse id="md-orb-2" class="md-shape" cx="${Math.round(width * 0.28)}" cy="${Math.round(height * 0.74)}" rx="${Math.round(rMain * 0.85)}" ry="${Math.round(rMain * 0.62)}" fill="${accent}" opacity="0.28" />`
      );

    case "blueprint":
    case "swiss-grid":
    case "isometric":
      return (
        `<g id="md-orb-1" class="md-shape" stroke="${primary}" stroke-width="1.5" opacity="0.25">` +
        `<line x1="0" y1="${Math.round(height * 0.2)}" x2="${width}" y2="${Math.round(height * 0.2)}" />` +
        `<line x1="0" y1="${cy}" x2="${width}" y2="${cy}" />` +
        `<line x1="0" y1="${Math.round(height * 0.8)}" x2="${width}" y2="${Math.round(height * 0.8)}" />` +
        `<line x1="${Math.round(width * 0.2)}" y1="0" x2="${Math.round(width * 0.2)}" y2="${height}" />` +
        `<line x1="${cx}" y1="0" x2="${cx}" y2="${height}" />` +
        `<line x1="${Math.round(width * 0.8)}" y1="0" x2="${Math.round(width * 0.8)}" y2="${height}" />` +
        `</g>` +
        `<circle id="md-orb-2" class="md-shape" cx="${cx}" cy="${cy}" r="${rMain}" fill="none" stroke="${accent}" stroke-width="2" stroke-dasharray="14 10" opacity="0.35" />`
      );

    case "bauhaus":
    case "origami-fold":
      return (
        `<circle id="md-orb-1" class="md-shape" cx="${Math.round(width * 0.82)}" cy="${Math.round(height * 0.2)}" r="${Math.round(rMain * 0.72)}" fill="${primary}" opacity="0.36" />` +
        `<rect id="md-orb-2" class="md-shape" x="${Math.round(width * 0.08)}" y="${Math.round(height * 0.7)}" width="${Math.round(rMain * 1.1)}" height="${Math.round(rMain * 1.1)}" fill="${accent}" opacity="0.3" />`
      );

    case "synthwave-outrun":
      return (
        `<circle id="md-orb-1" class="md-shape" cx="${cx}" cy="${Math.round(height * 0.42)}" r="${Math.round(rMain * 0.88)}" fill="${primary}" opacity="0.38" />` +
        `<g id="md-orb-2" class="md-shape" stroke="${accent}" stroke-width="2" opacity="0.36">` +
        `<line x1="0" y1="${Math.round(height * 0.72)}" x2="${width}" y2="${Math.round(height * 0.72)}" />` +
        `<line x1="0" y1="${Math.round(height * 0.84)}" x2="${width}" y2="${Math.round(height * 0.84)}" />` +
        `<line x1="${cx}" y1="${Math.round(height * 0.65)}" x2="${Math.round(width * 0.1)}" y2="${height}" />` +
        `<line x1="${cx}" y1="${Math.round(height * 0.65)}" x2="${Math.round(width * 0.9)}" y2="${height}" />` +
        `</g>`
      );

    case "spotlight-stage":
      return (
        `<polygon id="md-orb-1" class="md-shape" points="${Math.round(width * 0.36)},0 ${Math.round(width * 0.64)},0 ${Math.round(width * 0.92)},${height} ${Math.round(width * 0.08)},${height}" fill="${primary}" opacity="0.22" />` +
        `<circle id="md-orb-2" class="md-shape" cx="${cx}" cy="${Math.round(height * 0.78)}" r="${Math.round(rMain * 0.85)}" fill="${accent}" opacity="0.14" />`
      );

    default:
      return (
        `<circle id="md-orb-1" class="md-shape" cx="${Math.round(width * 0.8)}" cy="${Math.round(height * 0.22)}" r="${Math.round(Math.min(width, height) * 0.24)}" fill="${primary}" opacity="0.22" />` +
        `<circle id="md-orb-2" class="md-shape" cx="${Math.round(width * 0.2)}" cy="${Math.round(height * 0.78)}" r="${Math.round(Math.min(width, height) * 0.2)}" fill="${accent}" opacity="0.18" />`
      );
  }
}

function buildStyleCardCss(style: MotionStyleCommand, isPortrait: boolean, width: number, height: number): string {
  const basePadding = isPortrait ? "36px 32px" : "28px 36px";
  const maxWidth = Math.round(width * 0.86);

  switch (style.id) {
    case "neo-brutalism":
    case "comic-book":
      return [
        `.md-card{width:100%;max-width:${maxWidth}px;border-radius:18px;padding:${basePadding};background:${style.palette.surface};color:#111827;border:5px solid #000000;box-shadow:12px 12px 0px #000000;display:flex;flex-direction:column;gap:18px}`,
        `.md-badge{align-self:flex-start;padding:8px 18px;border-radius:10px;background:${style.palette.accent};color:#ffffff;border:3px solid #000000;box-shadow:4px 4px 0px #000000;font-size:${isPortrait ? 22 : 18}px;font-weight:900;letter-spacing:0.06em}`,
        `.md-title{margin:0;color:#111827;font-size:${isPortrait ? 52 : 44}px;line-height:1.1;font-weight:900;text-transform:uppercase;letter-spacing:-0.02em}`,
        `.md-subtitle{margin:0;color:#1f2937;font-size:${isPortrait ? 28 : 24}px;line-height:1.35;font-weight:800}`,
      ].join("");

    case "neon-glow":
    case "cyber-glitch":
      return [
        `.md-card{width:100%;max-width:${maxWidth}px;border-radius:24px;padding:${basePadding};background:rgba(10,6,26,0.88);border:2px solid var(--md-primary);box-shadow:0 0 36px var(--md-primary);display:flex;flex-direction:column;gap:18px}`,
        `.md-badge{align-self:flex-start;padding:8px 18px;border-radius:999px;background:transparent;color:var(--md-accent);border:2px solid var(--md-accent);box-shadow:0 0 18px var(--md-accent);font-size:${isPortrait ? 22 : 18}px;font-weight:800;letter-spacing:0.1em}`,
        `.md-title{margin:0;color:var(--md-text);text-shadow:0 0 22px var(--md-primary);font-size:${isPortrait ? 52 : 44}px;line-height:1.12;font-weight:900;letter-spacing:-0.01em}`,
        `.md-subtitle{margin:0;color:var(--md-accent);font-size:${isPortrait ? 28 : 24}px;line-height:1.35;font-weight:700}`,
      ].join("");

    case "clay-3d":
      return [
        `.md-card{width:100%;max-width:${maxWidth}px;border-radius:42px;padding:${basePadding};background:${style.palette.surface};border:3px solid rgba(255,255,255,0.22);box-shadow:0 28px 60px rgba(0,0,0,0.48),inset 0 8px 16px rgba(255,255,255,0.22),inset 0 -10px 20px rgba(0,0,0,0.35);display:flex;flex-direction:column;gap:18px}`,
        `.md-badge{align-self:flex-start;padding:10px 20px;border-radius:999px;background:var(--md-primary);color:#111827;box-shadow:inset 0 4px 8px rgba(255,255,255,0.45);font-size:${isPortrait ? 22 : 18}px;font-weight:900;letter-spacing:0.06em}`,
        `.md-title{margin:0;color:var(--md-text);font-size:${isPortrait ? 52 : 44}px;line-height:1.12;font-weight:900}`,
        `.md-subtitle{margin:0;color:var(--md-accent);font-size:${isPortrait ? 28 : 24}px;line-height:1.35;font-weight:700}`,
      ].join("");

    case "ascii-art":
    case "split-flap":
    case "retro-vhs":
    case "blueprint":
    case "pixel-art":
    case "data-hud":
      return [
        `.md-card{width:100%;max-width:${maxWidth}px;border-radius:10px;padding:${basePadding};background:${style.palette.surface};border:2px solid var(--md-primary);box-shadow:0 24px 60px rgba(0,0,0,0.65);font-family:Courier New,monospace;display:flex;flex-direction:column;gap:18px}`,
        `.md-badge{align-self:flex-start;padding:8px 16px;border-radius:6px;background:var(--md-primary);color:#041019;font-family:Courier New,monospace;font-size:${isPortrait ? 22 : 18}px;font-weight:900;letter-spacing:0.08em}`,
        `.md-title{margin:0;color:var(--md-text);font-family:Courier New,monospace;font-size:${isPortrait ? 48 : 40}px;line-height:1.14;font-weight:900;text-transform:uppercase}`,
        `.md-subtitle{margin:0;color:var(--md-accent);font-family:Courier New,monospace;font-size:${isPortrait ? 26 : 22}px;line-height:1.35;font-weight:700}`,
      ].join("");

    case "art-deco":
    case "origami-fold":
    case "spotlight-stage":
    case "hand-drawn":
      return [
        `.md-card{width:100%;max-width:${maxWidth}px;border-radius:12px;padding:${basePadding};background:${style.palette.surface};border:2px solid var(--md-primary);box-shadow:0 28px 70px rgba(0,0,0,0.65);font-family:Georgia,serif;display:flex;flex-direction:column;gap:18px}`,
        `.md-badge{align-self:flex-start;padding:8px 18px;border-radius:4px;background:var(--md-primary);color:#090d16;font-size:${isPortrait ? 21 : 17}px;font-weight:800;letter-spacing:0.12em}`,
        `.md-title{margin:0;color:var(--md-text);font-family:Georgia,serif;font-size:${isPortrait ? 52 : 44}px;line-height:1.12;font-weight:900}`,
        `.md-subtitle{margin:0;color:var(--md-accent);font-size:${isPortrait ? 28 : 24}px;line-height:1.35;font-weight:700}`,
      ].join("");

    default:
      return [
        `.md-card{width:100%;max-width:${maxWidth}px;border-radius:28px;padding:${basePadding};background:rgba(12,18,34,0.86);border:2px solid var(--md-primary);box-shadow:0 28px 70px rgba(0,0,0,0.55);display:flex;flex-direction:column;gap:18px}`,
        `.md-badge{align-self:flex-start;padding:8px 16px;border-radius:999px;background:var(--md-primary);color:#041019;font-size:${isPortrait ? 22 : 18}px;font-weight:800;letter-spacing:0.08em}`,
        `.md-title{margin:0;color:var(--md-text);font-size:${isPortrait ? 52 : 44}px;line-height:1.12;font-weight:900;letter-spacing:-0.02em}`,
        `.md-subtitle{margin:0;color:var(--md-accent);font-size:${isPortrait ? 28 : 24}px;line-height:1.35;font-weight:700}`,
      ].join("");
  }
}

/**
 * Constrói uma composição GSAP + HTML/SVG completa, válida e segura para qualquer um dos 28 estilos.
 */
export function buildStyledMotionComposition(
  style: MotionStyleCommand,
  request: MotionCompositionRequest
): MotionComposition {
  const { width, height } = FORMATOS[request.aspectRatio] || FORMATOS["9:16"];
  const duration = Math.min(60, Math.max(2, request.durationSeconds || 8));
  const visual = normalizeMotionVisual({
    background: request.visual?.background || style.palette.background,
    text: request.visual?.text || style.palette.text,
    primary: request.visual?.primary || style.palette.primary,
    accent: request.visual?.accent || style.palette.accent,
    sceneCount: request.visual?.sceneCount || 3,
    textReveal: request.visual?.textReveal || style.textReveal,
    treatment: request.visual?.treatment || style.treatment,
  });

  const sceneCount = Math.min(8, Math.max(1, visual.sceneCount || 3));
  const rawLines = extractCleanTopicLines(request.prompt, style, sceneCount);
  const sceneStep = Number((duration / sceneCount).toFixed(2));

  const svgDecor = buildStyleSvgElements(
    style,
    width,
    height,
    escapeHtmlText(visual.primary),
    escapeHtmlText(visual.accent)
  );

  const markupParts: string[] = [
    `<div id="md-bg" class="md-bg"><svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><defs><linearGradient id="md-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${escapeHtmlText(visual.background)}" /><stop offset="100%" stop-color="${escapeHtmlText(style.palette.surface)}" /></linearGradient></defs><rect x="0" y="0" width="${width}" height="${height}" fill="url(#md-grad)" />${svgDecor}</svg></div>`,
  ];

  const entryEase =
    style.id === "physics"
      ? "bounce.out"
      : style.id === "clay-3d" || style.id === "kinetic-type" || style.id === "comic-book" || style.id === "neo-brutalism"
      ? "back.out"
      : "power3.out";

  const timeline: MotionTween[] = [
    {
      method: "fromTo",
      target: "#md-orb-1",
      at: 0,
      duration: Number(Math.min(duration, Math.max(0.8, duration * 0.9)).toFixed(2)),
      ease: "sine.inOut",
      from: { scale: 0.92, x: -18, y: 12 },
      to: { scale: 1.08, x: 18, y: -12 },
    },
  ];

  for (let i = 0; i < sceneCount; i += 1) {
    const start = Number((i * sceneStep).toFixed(2));
    const end = i === sceneCount - 1 ? duration : Number(((i + 1) * sceneStep).toFixed(2));
    const slotDuration = Math.max(0.5, Number((end - start).toFixed(2)));
    const enterDur = Number(Math.min(0.55, slotDuration * 0.32).toFixed(2));
    const exitDur = Number(Math.min(0.35, slotDuration * 0.22).toFixed(2));
    const lineText = rawLines[i] || rawLines[0] || `${style.name} — Cena ${i + 1}`;
    const headline = escapeHtmlText(lineText.slice(0, 68));
    const subtext = escapeHtmlText(
      (lineText.length > 68
        ? lineText.slice(68, 160)
        : `${style.labelPt} · Cena 0${i + 1} (${style.command})`
      ).trim()
    );
    const asset = request.assets.length > 0 ? request.assets[i % request.assets.length] : null;
    const isFirst = i === 0;
    const sceneId = `md-scene-${i + 1}`;
    const cardId = `md-card-${i + 1}`;
    const titleId = isFirst ? "md-title" : `md-title-${i + 1}`;
    const subId = `md-sub-${i + 1}`;
    const badgeId = `md-badge-${i + 1}`;
    const mediaId = isFirst ? "md-photo" : `md-photo-${i + 1}`;

    let mediaMarkup = "";
    if (asset) {
      if (asset.kind === "video") {
        const vidDur = Number(Math.max(0.4, Math.min(duration - start, slotDuration)).toFixed(2));
        mediaMarkup = `<div class="md-media-wrap"><video id="${mediaId}" class="md-video md-photo" src="${escapeHtmlText(asset.url)}" muted="muted" playsinline="playsinline" preload="auto" data-start="${start}" data-duration="${vidDur}" data-media-start="0"></video></div>`;
      } else {
        mediaMarkup = `<div class="md-media-wrap"><img id="${mediaId}" class="md-photo" src="${escapeHtmlText(asset.url)}" alt="${escapeHtmlText(asset.name || "Mídia")}" /></div>`;
      }
    }

    markupParts.push(
      `<div id="${sceneId}" class="md-scene" style="opacity:${isFirst ? "1" : "0"}"><div id="${cardId}" class="md-card"><span id="${badgeId}" class="md-badge">${escapeHtmlText(style.badge)} · 0${i + 1}</span>${mediaMarkup}<h1 id="${titleId}" class="md-title">${headline}</h1><p id="${subId}" class="md-subtitle">${subtext}</p></div></div>`
    );

    if (isFirst) {
      timeline.push({
        method: "fromTo",
        target: `#${cardId}`,
        at: 0,
        duration: enterDur,
        ease: entryEase,
        from: { y: 40, scale: 0.94, opacity: 0.2 },
        to: { y: 0, scale: 1, opacity: 1 },
      });
    } else {
      timeline.push(
        {
          method: "set",
          target: `#${sceneId}`,
          at: 0,
          duration: 0,
          ease: "none",
          to: { opacity: 0 },
        },
        {
          method: "fromTo",
          target: `#${sceneId}`,
          at: start,
          duration: enterDur,
          ease: entryEase,
          from: { opacity: 0, y: 48, scale: 0.95 },
          to: { opacity: 1, y: 0, scale: 1 },
        }
      );
    }

    timeline.push({
      method: "fromTo",
      target: `#${titleId}`,
      at: Number(Math.min(duration - enterDur, start + 0.05).toFixed(2)),
      duration: enterDur,
      ease: entryEase,
      from: { y: 24, opacity: 0 },
      to: { y: 0, opacity: 1 },
    });

    if (asset) {
      timeline.push({
        method: "fromTo",
        target: `#${mediaId}`,
        at: start,
        duration: Number(Math.max(0.3, Math.min(slotDuration, duration - start)).toFixed(2)),
        ease: "sine.out",
        from: { scale: 0.96 },
        to: { scale: 1.03 },
      });
    }

    if (i < sceneCount - 1) {
      const exitAt = Number(Math.max(start + enterDur, end - exitDur).toFixed(2));
      if (exitAt + exitDur <= duration) {
        timeline.push({
          method: "to",
          target: `#${sceneId}`,
          at: exitAt,
          duration: exitDur,
          ease: "power2.in",
          to: { opacity: 0, y: -32 },
        });
      }
    }
  }

  const isPortrait = height >= width;
  const css = [
    `#md-bg{position:absolute;inset:0;overflow:hidden}`,
    `.md-scene{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:${Math.round(width * 0.07)}px}`,
    `.md-media-wrap{width:100%;height:${Math.round(height * (isPortrait ? 0.34 : 0.42))}px;border-radius:20px;overflow:hidden;border:2px solid var(--md-accent);background:#050811}`,
    `.md-photo,.md-video{width:100%;height:100%;object-fit:cover;display:block}`,
    buildStyleCardCss(style, isPortrait, width, height),
  ].join("");

  const titleName = `${style.name} · ${(rawLines[0] || request.prompt).slice(0, 60).trim()}`;
  return validateMotionComposition(
    {
      version: 1,
      name: titleName,
      markup: markupParts.join(""),
      css,
      timeline,
    },
    request
  );
}
