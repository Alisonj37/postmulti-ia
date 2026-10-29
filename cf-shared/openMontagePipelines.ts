import type { AspectRatio } from "./hyperframes";
import type { MotionVisualOptions } from "./motionOptions";

export type OpenMontagePipelineId =
  | "linkedin-b2b-explainer"
  | "reels-tiktok-viral"
  | "product-ad-commercial"
  | "youtube-documentary"
  | "executive-data-showreel";

export interface OpenMontageStageDef {
  stage: number;
  name: string;
  role: string;
  timeRangeLabel: string;
  visualDirective: string;
}

export interface OpenMontagePipelineDef {
  id: OpenMontagePipelineId;
  name: string;
  shortName: string;
  badge: string;
  platform: "linkedin" | "instagram" | "tiktok" | "youtube" | "multi";
  aspectRatio: AspectRatio;
  durationSeconds: number;
  sceneCount: number;
  musicMood: string;
  voiceStyle: string;
  captionStyle: "capcut" | "lower" | "minimal";
  visual: MotionVisualOptions;
  description: string;
  stages: OpenMontageStageDef[];
  buildMotionPrompt: (topic?: string) => string;
}

export const OPENMONTAGE_PIPELINES: OpenMontagePipelineDef[] = [
  {
    id: "linkedin-b2b-explainer",
    name: "LinkedIn B2B Explainer & Autoridade",
    shortName: "LinkedIn B2B (16:9)",
    badge: "16:9 · 30s · 4 Cenas",
    platform: "linkedin",
    aspectRatio: "16:9",
    durationSeconds: 30,
    sceneCount: 4,
    musicMood: "calmo",
    voiceStyle: "antonio",
    captionStyle: "lower",
    visual: {
      background: "#0b1325",
      text: "#f8fafc",
      primary: "#2563eb",
      accent: "#38bdf8",
      sceneCount: 4,
      textReveal: "words",
      treatment: "realistic",
    },
    description:
      "Pipeline executivo para LinkedIn: gancho de negócios com métrica real, diagnóstico em Split Screen, 3 pilares estratégicos e chamada corporativa.",
    stages: [
      {
        stage: 1,
        name: "Gancho Executivo & Métrica",
        role: "Capturar decisores nos primeiros 4 segundos com um dado ou tese forte de mercado.",
        timeRangeLabel: "0s – 7s",
        visualDirective: "Headline executiva centralizada com indicador numérico animado e badge corporativo.",
      },
      {
        stage: 2,
        name: "Diagnóstico de Mercado",
        role: "Contrastar o gargalo tradicional com a nova abordagem eficiente.",
        timeRangeLabel: "7s – 15s",
        visualDirective: "Split Screen dinâmico comparando o cenário antigo vs. operação inteligente.",
      },
      {
        stage: 3,
        name: "Arquitetura em 3 Pilares",
        role: "Entregar os 3 pontos práticos escaneáveis com autoridade técnica.",
        timeRangeLabel: "15s – 24s",
        visualDirective: "Cards glassmorphism entrando em sequência coordenada com números 01, 02 e 03.",
      },
      {
        stage: 4,
        name: "Fechamento & CTA Estratégico",
        role: "Estimular comentários qualificados e conexão profissional no LinkedIn.",
        timeRangeLabel: "24s – 30s",
        visualDirective: "Card institucional centralizado com pergunta executiva e selo de autoridade.",
      },
    ],
    buildMotionPrompt: (topic) => {
      const tema = (topic || "Automação Inteligente e Produtividade B2B").trim();
      return [
        `Pipeline OpenMontage [LinkedIn B2B Explainer 16:9] sobre: ${tema}.`,
        `- Cena 1 (0s a 7s): Gancho Executivo — Apresente o título principal sobre "${tema}" com tipografia corporativa forte, selo "INSIGHT EXECUTIVO" no topo e um card de métrica de impacto entrando suavemente.`,
        `- Cena 2 (7s a 15s): Diagnóstico — Divida em Split Screen profissional mostrando o gargalo tradicional à esquerda e o ganho de eficiência à direita com transição fluida.`,
        `- Cena 3 (15s a 24s): 3 Pilares Práticos — Revele 3 cards executivos numerados (01, 02, 03) com os diferenciais estratégicos de "${tema}".`,
        `- Cena 4 (24s a 30s): Conclusão & CTA LinkedIn — Feche com quadro institucional centralizado, resumo de valor e chamada para comentar e conectar no LinkedIn.`,
      ].join("\n");
    },
  },
  {
    id: "reels-tiktok-viral",
    name: "Reels / TikTok / Shorts Viral",
    shortName: "Reels & TikTok (9:16)",
    badge: "9:16 · 20s · 4 Cenas",
    platform: "instagram",
    aspectRatio: "9:16",
    durationSeconds: 20,
    sceneCount: 4,
    musicMood: "energetico",
    voiceStyle: "francisca",
    captionStyle: "capcut",
    visual: {
      background: "#090d16",
      text: "#ffffff",
      primary: "#06b6d4",
      accent: "#f97316",
      sceneCount: 4,
      textReveal: "words",
      treatment: "realistic",
    },
    description:
      "Pipeline vertical de alta retenção: quebra de padrão nos primeiros 2s, cortes visuais a cada 5s, legendas estilo CapCut e loop de retenção.",
    stages: [
      {
        stage: 1,
        name: "Hook de 2 Segundos",
        role: "Parar o scroll imediatamente com afirmação contraintuitiva ou revelação visual.",
        timeRangeLabel: "0s – 5s",
        visualDirective: "Título gigante na zona segura vertical com zoom dinâmico e badge de alerta.",
      },
      {
        stage: 2,
        name: "Virada Visual",
        role: "Explicar o segredo principal mudando a posição dos elementos na tela.",
        timeRangeLabel: "5s – 10s",
        visualDirective: "Inversão de layout (topo/base) com destaque luminoso e palavras sincronizadas.",
      },
      {
        stage: 3,
        name: "Aplicação Prática",
        role: "Mostrar o passo exato que gera resultado rápido para quem assiste.",
        timeRangeLabel: "10s – 15s",
        visualDirective: "Card central em perspectiva com destaque em cor vibrante e checklist direto.",
      },
      {
        stage: 4,
        name: "CTA de Salvamento",
        role: "Incentivar salvar e compartilhar o vídeo para impulsionar o algoritmo.",
        timeRangeLabel: "15s – 20s",
        visualDirective: "Fechamento magnético com botão visual 'Salve para usar depois'.",
      },
    ],
    buildMotionPrompt: (topic) => {
      const tema = (topic || "O segredo para triplicar a retenção nos seus vídeos").trim();
      return [
        `Pipeline OpenMontage [Reels & TikTok Viral 9:16] sobre: ${tema}.`,
        `- Cena 1 (0s a 5s): Gancho Quebra de Padrão — Entrada rápida com título impactante sobre "${tema}", badge vibrante no topo e movimento de câmera dinâmico.`,
        `- Cena 2 (5s a 10s): Revelação — Troque a posição visual com card iluminado destacando por que a maioria erra nisso e qual é o ajuste certo.`,
        `- Cena 3 (10s a 15s): Passo Prático — Mostre os 3 pontos diretos na zona segura central (1080x1920) sem cortar texto nas bordas.`,
        `- Cena 4 (15s a 20s): CTA Viral — Card final com chamada forte: "Salve este vídeo e siga o perfil para mais".`,
      ].join("\n");
    },
  },
  {
    id: "product-ad-commercial",
    name: "Product Ad & Review de Afiliado",
    shortName: "Product Ad (9:16)",
    badge: "9:16 · 15s · 3 Cenas",
    platform: "multi",
    aspectRatio: "9:16",
    durationSeconds: 15,
    sceneCount: 3,
    musicMood: "alegre",
    voiceStyle: "francisca",
    captionStyle: "capcut",
    visual: {
      background: "#0f172a",
      text: "#f8fafc",
      primary: "#10b981",
      accent: "#f59e0b",
      sceneCount: 3,
      textReveal: "words",
      treatment: "realistic",
    },
    description:
      "Pipeline comercial de conversão para produtos e afiliados: destaque de estúdio, 3 benefícios reais e oferta com chamada imediata.",
    stages: [
      {
        stage: 1,
        name: "Desejo & Produto em Destaque",
        role: "Apresentar o produto com iluminação de estúdio e promessa clara.",
        timeRangeLabel: "0s – 5s",
        visualDirective: "Foto/vídeo do produto centralizado com sombra profunda e selo 'VALE A PENA?'.",
      },
      {
        stage: 2,
        name: "3 Benefícios Comprovados",
        role: "Destacar qualidade, desempenho e custo-benefício em badges flutuantes.",
        timeRangeLabel: "5s – 10s",
        visualDirective: "3 selos de benefícios flutuando ao redor do produto com transição rápida.",
      },
      {
        stage: 3,
        name: "Oferta & Link Oficial",
        role: "Converter o espectador para clicar no link da bio ou descrição.",
        timeRangeLabel: "10s – 15s",
        visualDirective: "Card de oferta com destaque dourado/esmeralda e CTA 'Link Oficial na Bio'.",
      },
    ],
    buildMotionPrompt: (topic) => {
      const tema = (topic || "Review Completo e Oferta Especial do Produto").trim();
      return [
        `Pipeline OpenMontage [Product Ad Comercial 9:16] sobre: ${tema}.`,
        `- Cena 1 (0s a 5s): Vitrine de Estúdio — Apresente "${tema}" em destaque central com brilho de contorno, moldura premium e título magnético.`,
        `- Cena 2 (5s a 10s): Benefícios Reais — Revele 3 badges animados destacando qualidade, desempenho e custo-benefício.`,
        `- Cena 3 (10s a 15s): Conversão & Oferta — Mostre chamada de ação clara com selo de oportunidade e convite para acessar o link oficial.`,
      ].join("\n");
    },
  },
  {
    id: "youtube-documentary",
    name: "YouTube Storytelling & Documentário",
    shortName: "Documentário (16:9)",
    badge: "16:9 · 45s · 6 Cenas",
    platform: "youtube",
    aspectRatio: "16:9",
    durationSeconds: 45,
    sceneCount: 6,
    musicMood: "epico",
    voiceStyle: "antonio",
    captionStyle: "lower",
    visual: {
      background: "#090d16",
      text: "#f1f5f9",
      primary: "#3b82f6",
      accent: "#f59e0b",
      sceneCount: 6,
      textReveal: "words",
      treatment: "realistic",
    },
    description:
      "Pipeline cinematográfico horizontal (16:9) em 6 atos: abertura documental, contexto, virada, análise comparativa, síntese e inscrição.",
    stages: [
      {
        stage: 1,
        name: "Abertura Cinematográfica",
        role: "Introduzir a grande questão do vídeo com atmosfera documental.",
        timeRangeLabel: "0s – 7s",
        visualDirective: "Título widescreen cinematográfico com movimento lento de câmera.",
      },
      {
        stage: 2,
        name: "Contexto & Origem",
        role: "Situar o espectador nos fatos essenciais.",
        timeRangeLabel: "7s – 15s",
        visualDirective: "Quadro de mídia à esquerda e linha do tempo contextual à direita.",
      },
      {
        stage: 3,
        name: "A Grande Virada",
        role: "Revelar o fator de transformação central.",
        timeRangeLabel: "15s – 23s",
        visualDirective: "Inversão de lados com destaque luminoso no ponto de inflexão.",
      },
      {
        stage: 4,
        name: "Dados & Evidências",
        role: "Comprovar a tese com indicadores claros.",
        timeRangeLabel: "23s – 31s",
        visualDirective: "Painel comparativo horizontal com barras e indicadores animados.",
      },
      {
        stage: 5,
        name: "Lição Prática",
        role: "Resumir o que o espectador deve aplicar hoje.",
        timeRangeLabel: "31s – 38s",
        visualDirective: "Card síntese em destaque central com tipografia limpa.",
      },
      {
        stage: 6,
        name: "Encerramento YouTube",
        role: "Convidar para inscrição no canal e leitura complementar.",
        timeRangeLabel: "38s – 45s",
        visualDirective: "Tela final horizontal com chamada para inscrever-se e curtir.",
      },
    ],
    buildMotionPrompt: (topic) => {
      const tema = (topic || "A Revolução Silenciosa da Inteligência Artificial nos Negócios").trim();
      return [
        `Pipeline OpenMontage [YouTube Documentário 16:9] em 6 cenas sobre: ${tema}.`,
        `- Cena 1 (0s a 7s): Abertura Cinematográfica — Título widescreen imponente sobre "${tema}" com atmosfera documental.`,
        `- Cena 2 (7s a 15s): Contexto Factual — Mídia na esquerda e pontos de contexto histórico na direita.`,
        `- Cena 3 (15s a 23s): A Virada — Inverta os lados revelando a mudança central do setor.`,
        `- Cena 4 (23s a 31s): Dados e Evidências — Mostre indicadores visuais comparando o impacto real.`,
        `- Cena 5 (31s a 38s): Síntese Prática — Destaque a principal lição acionável no centro do palco 16:9.`,
        `- Cena 6 (38s a 45s): Fechamento YouTube — Card final convidando a se inscrever no canal e ativar as notificações.`,
      ].join("\n");
    },
  },
  {
    id: "executive-data-showreel",
    name: "Showreel Executivo de Dados & SaaS",
    shortName: "Showreel Dados (16:9)",
    badge: "16:9 · 25s · 4 Cenas",
    platform: "linkedin",
    aspectRatio: "16:9",
    durationSeconds: 25,
    sceneCount: 4,
    musicMood: "eletronico",
    voiceStyle: "antonio",
    captionStyle: "minimal",
    visual: {
      background: "#070b14",
      text: "#f8fafc",
      primary: "#0ea5e9",
      accent: "#8b5cf6",
      sceneCount: 4,
      textReveal: "words",
      treatment: "graphic",
    },
    description:
      "Pipeline inspirado em lançamentos de SaaS e relatórios executivos (LinkedIn/Apresentações): KPIs animados, fluxo em etapas e design geométrico.",
    stages: [
      {
        stage: 1,
        name: "KPI & Headline Principal",
        role: "Impactar com o número principal e proposta de valor.",
        timeRangeLabel: "0s – 6s",
        visualDirective: "Tipografia cinética com card de métrica em destaque.",
      },
      {
        stage: 2,
        name: "Comparativo Antes vs. Depois",
        role: "Evidenciar o ganho de velocidade e economia.",
        timeRangeLabel: "6s – 12s",
        visualDirective: "Dois painéis lado a lado contrastando tempo e resultado.",
      },
      {
        stage: 3,
        name: "Fluxo em 3 Etapas",
        role: "Demonstrar como o sistema funciona de ponta a ponta.",
        timeRangeLabel: "12s – 19s",
        visualDirective: "Três blocos conectados por linhas animadas em sequência.",
      },
      {
        stage: 4,
        name: "Assinatura da Marca",
        role: "Consolidar a marca e chamada para demonstração.",
        timeRangeLabel: "19s – 25s",
        visualDirective: "Fechamento limpo com marca centralizada e CTA executivo.",
      },
    ],
    buildMotionPrompt: (topic) => {
      const tema = (topic || "Resultados do Trimestre e Nova Plataforma Digital").trim();
      return [
        `Pipeline OpenMontage [Showreel Executivo de Dados 16:9] sobre: ${tema}.`,
        `- Cena 1 (0s a 6s): Headline & KPI — Destaque o indicador principal de "${tema}" com tipografia cinética limpa.`,
        `- Cena 2 (6s a 12s): Comparativo — Mostre lado a lado a evolução de performance e eficiência.`,
        `- Cena 3 (12s a 19s): Fluxo em 3 Etapas — Apresente os 3 passos numerados conectados visualmente.`,
        `- Cena 4 (19s a 25s): Fechamento — Encerre com assinatura executiva e chamada para ação.`,
      ].join("\n");
    },
  },
];

export function getOpenMontagePipeline(id?: string | null): OpenMontagePipelineDef {
  return OPENMONTAGE_PIPELINES.find((p) => p.id === id) || OPENMONTAGE_PIPELINES[0];
}

export function inferPipelineForPlatform(platformOrRatio?: string): OpenMontagePipelineDef {
  const clean = (platformOrRatio || "").toLowerCase().trim();
  if (clean.includes("linkedin") || clean === "16:9") return getOpenMontagePipeline("linkedin-b2b-explainer");
  if (clean.includes("youtube")) return getOpenMontagePipeline("youtube-documentary");
  if (clean.includes("product") || clean.includes("produto") || clean.includes("review")) {
    return getOpenMontagePipeline("product-ad-commercial");
  }
  return getOpenMontagePipeline("reels-tiktok-viral");
}

export interface VideoQualityGateInput {
  aspectRatio: AspectRatio;
  durationSeconds: number;
  sceneCount: number;
  hasNarration: boolean;
  hasMusic: boolean;
  captionCount: number;
  targetPlatform?: "linkedin" | "instagram" | "tiktok" | "youtube" | "multi";
}

export interface VideoQualityCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface VideoQualityGateReport {
  score: number;
  readyForBroadcast: boolean;
  summary: string;
  checks: VideoQualityCheck[];
}

/**
 * Quality Gate inspirado no estágio de validação pós-composição do OpenMontage:
 * audita proporção da plataforma, ritmo de cenas, presença de voz/trilha e legendas sincronizadas.
 */
export function evaluateVideoQualityGate(input: VideoQualityGateInput): VideoQualityGateReport {
  const checks: VideoQualityCheck[] = [];

  // 1. Formato vs Plataforma
  const platform = input.targetPlatform || (input.aspectRatio === "16:9" ? "linkedin" : "instagram");
  const validFormat =
    platform === "linkedin"
      ? input.aspectRatio === "16:9" || input.aspectRatio === "9:16" || input.aspectRatio === "1:1"
      : platform === "youtube"
        ? input.aspectRatio === "16:9" || input.aspectRatio === "9:16"
        : platform === "instagram" || platform === "tiktok"
          ? input.aspectRatio === "9:16" || input.aspectRatio === "4:5" || input.aspectRatio === "1:1"
          : true;

  checks.push({
    id: "aspect-ratio",
    label: "Formato Nativo da Rede",
    passed: validFormat,
    detail: validFormat
      ? `Proporção ${input.aspectRatio} validada (${FORMATOS_LABEL[input.aspectRatio] || input.aspectRatio}).`
      : `Atenção: ajuste a proporção ${input.aspectRatio} para o padrão da rede escolhida.`,
  });

  // 2. Ritmo e densidade de cenas (ideal: 3 a 10 segundos por cena)
  const avgSceneSeconds = input.durationSeconds / Math.max(1, input.sceneCount);
  const goodPacing = input.sceneCount >= 2 && avgSceneSeconds >= 2.5 && avgSceneSeconds <= 12;
  checks.push({
    id: "scene-pacing",
    label: "Ritmo Multi-Cenas",
    passed: goodPacing,
    detail: `${input.sceneCount} cenas em ${input.durationSeconds}s (~${avgSceneSeconds.toFixed(1)}s por cena).`,
  });

  // 3. Voz / Áudio
  const hasAudio = input.hasNarration || input.hasMusic;
  checks.push({
    id: "audio-track",
    label: "Locução & Trilha Sonora",
    passed: hasAudio,
    detail: input.hasNarration
      ? input.hasMusic
        ? "Locução neural + música de fundo sincronizadas."
        : "Locução neural ativa."
      : input.hasMusic
        ? "Trilha sonora ativa (gere a voz se quiser locução falada)."
        : "Pendente: gere a voz/narração ou escolha uma trilha no painel de áudio.",
  });

  // 4. Legendas sincronizadas
  const hasCaptions = input.captionCount > 0;
  checks.push({
    id: "synced-captions",
    label: "Legendas Sincronizadas",
    passed: hasCaptions,
    detail: hasCaptions
      ? `${input.captionCount} blocos de legenda sincronizados na zona segura.`
      : "Serão geradas automaticamente junto com a voz do vídeo.",
  });

  const passedCount = checks.filter((c) => c.passed).length;
  const score = Math.round((passedCount / checks.length) * 100);

  return {
    score,
    readyForBroadcast: passedCount >= 3,
    summary:
      score === 100
        ? "Pronto para Broadcast (100% validado: Formato + Cenas + Voz + Legendas)"
        : `Qualidade do Pipeline: ${score}% (${passedCount}/${checks.length} critérios prontos)`,
    checks,
  };
}

const FORMATOS_LABEL: Record<AspectRatio, string> = {
  "9:16": "1080×1920 Vertical — Reels, TikTok, Shorts, LinkedIn Mobile",
  "16:9": "1920×1080 Horizontal — LinkedIn B2B, YouTube, Apresentações",
  "1:1": "1080×1080 Quadrado — Feed Multi-Redes",
  "4:5": "1080×1350 Retrato — Feed Instagram & LinkedIn",
};
