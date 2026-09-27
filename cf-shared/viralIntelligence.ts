export type OpportunitySignal = {
  growth: number;
  competition: number;
  freshness: number;
  formatFit: number;
  evidenceQuality: number;
};

export type OpportunityInput = {
  topic: string;
  niche: string;
  country: string;
  platform: string;
  signals: OpportunitySignal;
};

export type OpportunityBand = "alta" | "media" | "baixa";

export type OpportunityIdea = {
  title: string;
  hook: string;
  angle: string;
  outline: string[];
  cta: string;
};

export type OpportunityAnalysis = {
  score: number;
  band: OpportunityBand;
  confidence: number;
  factors: Array<{ label: string; value: number; weight: number; contribution: number }>;
  recommendation: string;
  ideas: OpportunityIdea[];
};

/** A pontuação é deliberadamente explicável: nenhum dado é apresentado como
 * tendência real sem fonte autorizada. Nesta primeira fase os sinais vêm do
 * usuário ou de um conector futuro, nunca de scraping oculto. */
export function clampSignal(value: number): number {
  return Math.round(Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0)));
}

export function analyzeOpportunity(input: OpportunityInput): OpportunityAnalysis {
  const s = {
    growth: clampSignal(input.signals.growth),
    competition: clampSignal(input.signals.competition),
    freshness: clampSignal(input.signals.freshness),
    formatFit: clampSignal(input.signals.formatFit),
    evidenceQuality: clampSignal(input.signals.evidenceQuality),
  };
  const factors = [
    { label: "Crescimento", value: s.growth, weight: 0.3, contribution: s.growth * 0.3 },
    { label: "Atualidade", value: s.freshness, weight: 0.2, contribution: s.freshness * 0.2 },
    { label: "Aderência ao formato", value: s.formatFit, weight: 0.2, contribution: s.formatFit * 0.2 },
    { label: "Qualidade das evidências", value: s.evidenceQuality, weight: 0.2, contribution: s.evidenceQuality * 0.2 },
    { label: "Espaço competitivo", value: 100 - s.competition, weight: 0.1, contribution: (100 - s.competition) * 0.1 },
  ];
  const score = Math.round(factors.reduce((total, factor) => total + factor.contribution, 0));
  const band: OpportunityBand = score >= 75 ? "alta" : score >= 50 ? "media" : "baixa";
  const confidence = Math.round((s.evidenceQuality * 0.65) + (s.freshness * 0.35));
  const topic = input.topic.trim();

  return {
    score,
    band,
    confidence,
    factors,
    recommendation: band === "alta"
      ? "Vale criar agora: escolha um ângulo, produza uma versão original e acompanhe a resposta do público."
      : band === "media"
        ? "Há potencial, mas vale validar o ângulo e buscar mais evidências antes de priorizar a produção."
        : "Não é prioridade agora. Melhore as evidências ou procure um ângulo mais atual e menos disputado.",
    ideas: buildOriginalIdeas(topic, input.platform),
  };
}

export function buildOriginalIdeas(topic: string, platform: string): OpportunityIdea[] {
  const clean = topic.replace(/\s+/g, " ").trim();
  return [
    {
      title: `${clean}: o erro que atrasa resultados`,
      // O tema entra entre aspas: encaixado no meio da frase ("antes de tentar
      // smartphones para criadores") ele quebrava a gramática.
      hook: `Sobre "${clean}": o erro que quase todo mundo comete — e como evitar.`,
      angle: "Quebra de crença com orientação prática.",
      outline: ["Erro comum", "Por que ele acontece", "Alternativa prática", "Primeiro passo hoje"],
      cta: "Salve para aplicar no próximo conteúdo.",
    },
    {
      title: `${clean}: teste simples em 3 passos`,
      hook: `"${clean}" vale a pena para você? Descubra com este teste de 3 passos.`,
      angle: "Checklist rápido e demonstrável.",
      outline: ["Critério 1", "Critério 2", "Critério 3", "Como interpretar o resultado"],
      cta: "Envie para quem precisa testar isso.",
    },
    {
      title: `O que mudou em ${clean}`,
      hook: `"${clean}" mudou nos últimos meses — e quem não percebeu está perdendo espaço.`,
      angle: `Atualização e comparação adaptada para ${platform}.`,
      outline: ["Mudança observada", "Impacto para o público", "Formato recomendado", "Próxima ação"],
      cta: "Comente qual ângulo você quer ver primeiro.",
    },
  ];
}
