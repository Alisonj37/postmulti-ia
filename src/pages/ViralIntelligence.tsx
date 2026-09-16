import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, BarChart3, FileText, Lightbulb, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { analyzeViralOpportunity, generateViralScript, listViralOpportunities, type ViralAnalysis, type ViralOpportunityRecord, type ViralScriptBrief, type ViralSignals } from "@/services/viralIntelligence";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const INITIAL_SIGNALS: ViralSignals = {
  growth: 70,
  competition: 45,
  freshness: 75,
  formatFit: 80,
  evidenceQuality: 60,
};

const SIGNALS: Array<{ key: keyof ViralSignals; label: string; hint: string }> = [
  { key: "growth", label: "Crescimento", hint: "O interesse parece estar aumentando?" },
  { key: "competition", label: "Competição", hint: "Quantos criadores já falam do assunto?" },
  { key: "freshness", label: "Atualidade", hint: "É relevante agora?" },
  { key: "formatFit", label: "Aderência ao formato", hint: "Funciona bem em vídeo/post curto?" },
  { key: "evidenceQuality", label: "Qualidade das evidências", hint: "Há fontes públicas confiáveis?" },
];

export default function ViralIntelligence() {
  const navigate = useNavigate();
  const [topic, setTopic] = useState("");
  const [niche, setNiche] = useState("");
  const [country, setCountry] = useState("Brasil");
  const [platform, setPlatform] = useState("TikTok");
  const [sourceUrls, setSourceUrls] = useState("");
  const [signals, setSignals] = useState<ViralSignals>(INITIAL_SIGNALS);
  const [analysis, setAnalysis] = useState<ViralAnalysis | null>(null);
  const [brief, setBrief] = useState<ViralScriptBrief | null>(null);
  const [history, setHistory] = useState<ViralOpportunityRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [generatingBrief, setGeneratingBrief] = useState(false);

  // Falhar silenciosamente aqui é intencional: enquanto a feature flag está
  // desligada, a página continua um rollout seguro e não assusta o usuário.
  useEffect(() => {
    void listViralOpportunities().then(setHistory).catch(() => undefined);
  }, []);

  const scoreColor = useMemo(() => {
    if (!analysis) return "text-[var(--text-primary)]";
    return analysis.band === "alta" ? "text-emerald-400" : analysis.band === "media" ? "text-amber-400" : "text-rose-400";
  }, [analysis]);

  const analyze = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    try {
      const result = await analyzeViralOpportunity({
        topic, niche, country, platform, signals,
        sourceUrls: sourceUrls.split(/\n|,/).map((url) => url.trim()).filter(Boolean),
      });
      setAnalysis(result);
      setBrief(null);
      setHistory((current) => [result.record, ...current.filter((item) => item.id !== result.record.id)].slice(0, 8));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível analisar.");
    } finally {
      setLoading(false);
    }
  };

  const sendToStudio = (idea: ViralAnalysis["ideas"][number]) => {
    const brief = [
      `Tema: ${topic}`,
      `Nicho: ${niche} | País: ${country} | Plataforma: ${platform}`,
      `Ângulo: ${idea.angle}`,
      `Hook: ${idea.hook}`,
      `Estrutura: ${idea.outline.join(" → ")}`,
      `CTA: ${idea.cta}`,
      "Crie um conteúdo original; use este briefing como estratégia, não copie uma referência.",
    ].join("\n");
    navigate("/estudio", { state: { scrapedTitle: idea.title, scrapedContent: brief } });
  };

  const generateBrief = async () => {
    if (!analysis) return;
    setGeneratingBrief(true);
    try {
      const result = await generateViralScript(analysis.record.id);
      setBrief(result.brief);
      toast.success("Briefing e roteiro gerados para revisão.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o briefing.");
    } finally {
      setGeneratingBrief(false);
    }
  };

  const sendBriefToStudio = () => {
    if (!brief) return;
    const content = [
      "Tema: " + (analysis?.record.input.topic || topic),
      "Hook: " + brief.hook,
      "Problema: " + brief.problem,
      "Promessa: " + brief.promise,
      "Desenvolvimento: " + brief.development.join(" → "),
      "Prova: " + brief.proof,
      "CTA: " + brief.cta,
      "",
      "Roteiro:\n" + brief.script,
      "",
      "Crie conteúdo original a partir desta estratégia. Revise antes de gerar ou publicar.",
    ].join("\n");
    navigate("/estudio", { state: { scrapedTitle: brief.title, scrapedContent: content } });
  };

  return (
    <main className="max-w-6xl mx-auto p-4 md:p-8 space-y-6">
      <section className="rounded-2xl border border-[var(--border-subtle)] p-6 md:p-8" style={{ background: "var(--bg-elevated)" }}>
        <div className="flex gap-3 items-start">
          <div className="p-2 rounded-xl" style={{ background: "var(--accent-glow)" }}><Sparkles className="w-6 h-6 text-[var(--accent-primary)]" /></div>
          <div>
            <p className="text-sm text-[var(--accent-primary)] font-semibold">Viral Intelligence · Beta controlado</p>
            <h1 className="text-2xl md:text-3xl font-bold mt-1">Radar de oportunidades</h1>
            <p className="text-[var(--text-secondary)] mt-2 max-w-3xl">Transforme sinais e fontes públicas autorizadas em uma prioridade editorial explicável. Esta versão não faz coleta automática nem copia conteúdo de terceiros.</p>
          </div>
        </div>
      </section>

      <div className="grid lg:grid-cols-[1.05fr_.95fr] gap-6">
        <form onSubmit={analyze} className="rounded-2xl border border-[var(--border-subtle)] p-6 space-y-5" style={{ background: "var(--bg-elevated)" }}>
          <div><h2 className="font-semibold text-lg">Avaliar uma oportunidade</h2><p className="text-sm text-[var(--text-secondary)] mt-1">Dê notas de 0 a 100 com base no que você observou.</p></div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-2"><Label htmlFor="topic">Tema</Label><Input id="topic" required minLength={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Ex.: smartphones para criadores" /></div>
            <div className="space-y-2"><Label htmlFor="niche">Nicho</Label><Input id="niche" required value={niche} onChange={(e) => setNiche(e.target.value)} placeholder="Tecnologia" /></div>
            <div className="space-y-2"><Label htmlFor="platform">Plataforma</Label><Input id="platform" required value={platform} onChange={(e) => setPlatform(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="country">País</Label><Input id="country" required value={country} onChange={(e) => setCountry(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="sources">Fontes públicas (opcional)</Label><Input id="sources" value={sourceUrls} onChange={(e) => setSourceUrls(e.target.value)} placeholder="https://... , https://..." /></div>
          </div>
          <div className="space-y-4">
            {SIGNALS.map(({ key, label, hint }) => (
              <div key={key} className="space-y-1">
                <div className="flex justify-between gap-3 text-sm"><span className="font-medium">{label}</span><span className="text-[var(--accent-primary)]">{signals[key]}</span></div>
                <input className="w-full accent-[var(--accent-primary)]" type="range" min="0" max="100" value={signals[key]} onChange={(e) => setSignals((current) => ({ ...current, [key]: Number(e.target.value) }))} aria-label={label} />
                <p className="text-xs text-[var(--text-muted)]">{hint}</p>
              </div>
            ))}
          </div>
          <Button type="submit" className="w-full" disabled={loading}>{loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <BarChart3 className="w-4 h-4 mr-2" />}Analisar oportunidade</Button>
        </form>

        <section className="rounded-2xl border border-[var(--border-subtle)] p-6" style={{ background: "var(--bg-elevated)" }}>
          {!analysis ? <div className="h-full min-h-72 flex flex-col items-center justify-center text-center text-[var(--text-secondary)]"><Lightbulb className="w-10 h-10 mb-3 text-[var(--accent-primary)]" /><p className="font-medium text-[var(--text-primary)]">Seu próximo conteúdo começa com uma hipótese.</p><p className="text-sm mt-1 max-w-sm">Analise sinais, entenda a prioridade e gere ângulos originais para o seu público.</p></div> : (
            <div className="space-y-5">
              <div className="flex items-end justify-between"><div><p className="text-sm text-[var(--text-secondary)]">Opportunity Score</p><p className={`text-5xl font-bold ${scoreColor}`}>{analysis.score}</p></div><div className="text-right text-sm"><p className="font-semibold capitalize">{analysis.band} oportunidade</p><p className="text-[var(--text-secondary)]">Confiança: {analysis.confidence}%</p></div></div>
              <p className="text-sm text-[var(--text-secondary)]">{analysis.recommendation}</p>
              <div className="space-y-2">{analysis.factors.map((factor) => <div key={factor.label} className="flex justify-between text-sm"><span>{factor.label}</span><span className="text-[var(--text-secondary)]">{factor.value}/100 · {Math.round(factor.weight * 100)}%</span></div>)}</div>
              <div className="border-t border-[var(--border-subtle)] pt-5 space-y-3"><h2 className="font-semibold">Ideias originais</h2>{analysis.ideas.map((idea) => <article key={idea.title} className="rounded-xl border border-[var(--border-subtle)] p-4 space-y-2"><h3 className="font-semibold">{idea.title}</h3><p className="text-sm text-[var(--text-secondary)]">“{idea.hook}”</p><p className="text-xs text-[var(--text-muted)]">{idea.angle}</p><Button type="button" size="sm" variant="outline" onClick={() => sendToStudio(idea)}>Levar ao Content Studio <ArrowRight className="w-3.5 h-3.5 ml-1" /></Button></article>)}</div>
              <div className="border-t border-[var(--border-subtle)] pt-5 space-y-3">
                <div>
                  <h2 className="font-semibold">Briefing e roteiro</h2>
                  <p className="text-sm text-[var(--text-secondary)] mt-1">Geração original com a chave da sua conta. Nada é publicado ou renderizado automaticamente.</p>
                </div>
                <Button type="button" onClick={generateBrief} disabled={generatingBrief}>
                  {generatingBrief ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <FileText className="w-4 h-4 mr-2" />}
                  Gerar para revisão
                </Button>
                {brief && <article className="rounded-xl border border-[var(--border-subtle)] p-4 space-y-3">
                  <div><h3 className="font-semibold">{brief.title}</h3><p className="text-sm text-[var(--accent-primary)] mt-1">Hook: {brief.hook}</p></div>
                  <p className="text-sm text-[var(--text-secondary)]"><span className="font-medium text-[var(--text-primary)]">Problema:</span> {brief.problem}</p>
                  <p className="text-sm text-[var(--text-secondary)]"><span className="font-medium text-[var(--text-primary)]">Promessa:</span> {brief.promise}</p>
                  <p className="text-sm text-[var(--text-secondary)]"><span className="font-medium text-[var(--text-primary)]">Desenvolvimento:</span> {brief.development.join(" → ")}</p>
                  <p className="text-sm text-[var(--text-secondary)]"><span className="font-medium text-[var(--text-primary)]">Prova:</span> {brief.proof}</p>
                  <p className="text-sm text-[var(--text-secondary)]"><span className="font-medium text-[var(--text-primary)]">CTA:</span> {brief.cta}</p>
                  <pre className="text-sm whitespace-pre-wrap rounded-lg p-3 bg-[var(--bg-base)]">{brief.script}</pre>
                  <p className="text-xs text-[var(--text-muted)]">{brief.scenes.length} cenas sugeridas · revise antes de criar mídia ou publicar.</p>
                  <Button type="button" size="sm" variant="outline" onClick={sendBriefToStudio}>Revisar no Content Studio <ArrowRight className="w-3.5 h-3.5 ml-1" /></Button>
                </article>}
              </div>
            </div>
          )}
        </section>
      </div>

      {history.length > 0 && (
        <section className="rounded-2xl border border-[var(--border-subtle)] p-6" style={{ background: "var(--bg-elevated)" }}>
          <h2 className="font-semibold text-lg">Histórico desta conta</h2>
          <p className="text-sm text-[var(--text-secondary)] mt-1">Oportunidades salvas ficam visíveis apenas para a sua conta.</p>
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3 mt-4">
            {history.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTopic(item.input.topic);
                  setNiche(item.input.niche);
                  setCountry(item.input.country);
                  setPlatform(item.input.platform);
                  setSignals(item.input.signals);
                  setAnalysis({ ...item.analysis, source: item.source, sourceUrls: item.sourceUrls, record: item });
                  setBrief(null);
                }}
                className="text-left rounded-xl border border-[var(--border-subtle)] p-4 hover:border-[var(--accent-primary)] transition"
              >
                <div className="flex justify-between gap-3"><span className="font-medium line-clamp-1">{item.input.topic}</span><span className="text-[var(--accent-primary)] font-bold">{item.analysis.score}</span></div>
                <p className="text-sm text-[var(--text-secondary)] mt-1">{item.input.platform} · {item.input.niche}</p>
                <p className="text-xs text-[var(--text-muted)] mt-2">{new Date(item.createdAt).toLocaleDateString("pt-BR")}</p>
              </button>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
