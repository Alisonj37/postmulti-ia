export type ViralSignals = {
  growth: number;
  competition: number;
  freshness: number;
  formatFit: number;
  evidenceQuality: number;
};

export type ViralIdea = {
  title: string;
  hook: string;
  angle: string;
  outline: string[];
  cta: string;
};

export type ViralAnalysis = {
  score: number;
  band: "alta" | "media" | "baixa";
  confidence: number;
  recommendation: string;
  factors: Array<{ label: string; value: number; weight: number; contribution: number }>;
  ideas: ViralIdea[];
  source: "manual";
  sourceUrls: string[];
  record: ViralOpportunityRecord;
};

export type ViralOpportunityRecord = {
  id: string;
  createdAt: number;
  input: {
    topic: string;
    niche: string;
    country: string;
    platform: string;
    signals: ViralSignals;
  };
  analysis: Omit<ViralAnalysis, "source" | "sourceUrls" | "record">;
  source: "manual";
  sourceUrls: string[];
};

export async function analyzeViralOpportunity(input: {
  topic: string;
  niche: string;
  country: string;
  platform: string;
  signals: ViralSignals;
  sourceUrls?: string[];
}): Promise<ViralAnalysis> {
  const response = await fetch("/api/viral-intelligence", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(payload.error || "Não foi possível analisar a oportunidade."));
  return payload as ViralAnalysis;
}

export async function listViralOpportunities(): Promise<ViralOpportunityRecord[]> {
  const response = await fetch("/api/viral-intelligence");
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(payload.error || "Não foi possível carregar o histórico."));
  return Array.isArray(payload.opportunities) ? payload.opportunities as ViralOpportunityRecord[] : [];
}


export type ViralScriptBrief = {
  title: string;
  hook: string;
  problem: string;
  promise: string;
  development: string[];
  proof: string;
  cta: string;
  script: string;
  scenes: Array<{ visual: string; narration: string }>;
};

export async function generateViralScript(opportunityId: string): Promise<{ opportunityId: string; brief: ViralScriptBrief }> {
  const response = await fetch("/api/viral-intelligence-script", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ opportunityId }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(payload.error || "Não foi possível gerar o briefing e roteiro."));
  return payload as { opportunityId: string; brief: ViralScriptBrief };
}
