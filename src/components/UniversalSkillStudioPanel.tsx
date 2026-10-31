import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wand2,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import {
  UNIVERSAL_SKILL_PROVIDERS,
  buildOneClickInstallBashScript,
  buildUniversalPostMultiSkillMarkdown,
  type UniversalSkillProviderId,
} from "../../cf-shared/universalSkillPack";
import { MOTION_STYLE_COMMANDS } from "../../cf-shared/motionStyleCatalog";
import { VIDEO_USE_COLOR_GRADES } from "../../cf-shared/videoUseEngine";

interface UniversalSkillStudioPanelProps {
  activeToken?: string;
}

export function UniversalSkillStudioPanel({ activeToken }: UniversalSkillStudioPanelProps) {
  const [selectedProviderId, setSelectedProviderId] = useState<UniversalSkillProviderId>("universal");
  const [copiedId, setCopiedId] = useState<string>("");
  const [showFullMarkdown, setShowFullMarkdown] = useState(false);

  // Live Zero-Credit Simulator state
  const [simMode, setSimMode] = useState<"video" | "svg">("video");
  const [simTitle, setSimTitle] = useState("Estratégia B2B no LinkedIn sem Gastar API");
  const [simScript, setSimScript] = useState(
    "Olá pessoal! Hoje vou mostrar como criar vídeos profissionais para o LinkedIn e Instagram usando o plano mensal do seu provedor, com legendas dinâmicas de 2 palavras e zero gasto de API!",
  );
  const [simMotionCmd, setSimMotionCmd] = useState("/kinetic-type");
  const [simColorGrade, setSimColorGrade] = useState("crisp-studio-b2b");
  const [simAspectRatio, setSimAspectRatio] = useState<"16:9" | "9:16" | "1:1" | "4:5">("16:9");
  const [simVoice, setSimVoice] = useState<"francisca" | "antonio" | "thalita">("antonio");
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<Record<string, unknown> | null>(null);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://seu-dominio.pages.dev";
  const tokenDisplay = activeToken?.trim() || "SEU_TOKEN_MCP";

  const selectedProvider = useMemo(
    () =>
      UNIVERSAL_SKILL_PROVIDERS.find((p) => p.id === selectedProviderId) ||
      UNIVERSAL_SKILL_PROVIDERS[0],
    [selectedProviderId],
  );

  const generatedSkillMd = useMemo(
    () => buildUniversalPostMultiSkillMarkdown(origin, [], tokenDisplay, selectedProviderId),
    [origin, tokenDisplay, selectedProviderId],
  );

  const installBashScript = useMemo(
    () => buildOneClickInstallBashScript(origin, tokenDisplay),
    [origin, tokenDisplay],
  );

  const oneLineInstallerCmd = `curl -fsSL "${origin}/hermes-agent/install-skill.sh" | bash -s -- "${tokenDisplay}"`;

  const claudeCodeAddMcpCmd = `claude mcp add --transport http postmulti "${origin}/mcp-server" --header "Authorization: Bearer ${tokenDisplay}"`;

  const codexAddMcpCmd = `codex mcp add postmulti --url "${origin}/mcp-server" --header "Authorization: Bearer ${tokenDisplay}"`;

  const copyText = async (text: string, id: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success(`${label} copiado para a área de transferência!`);
      setTimeout(() => setCopiedId(""), 2200);
    } catch {
      toast.error("Não foi possível copiar automaticamente.");
    }
  };

  const downloadFile = (filename: string, content: string, mime = "text/markdown;charset=utf-8;") => {
    try {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.setAttribute("download", filename);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(`Arquivo ${filename} baixado com sucesso!`);
    } catch {
      toast.error(`Erro ao baixar ${filename}`);
    }
  };

  const handleRunZeroCreditSimulation = async () => {
    setSimRunning(true);
    setSimResult(null);
    try {
      const payload =
        simMode === "video"
          ? {
              name: "create_zero_credit_motion_video",
              arguments: {
                title: simTitle,
                script_text: simScript,
                aspect_ratio: simAspectRatio,
                motion_style_command: simMotionCmd,
                color_grade_id: simColorGrade,
                voice: simVoice,
                words_per_caption: 2,
                generate_free_narration: true,
              },
            }
          : {
              name: "ingest_host_provider_media",
              arguments: {
                title: `Card Editorial SVG (${selectedProvider.shortName})`,
                provider_source:
                  selectedProviderId === "universal" ? "claude-code" : selectedProviderId,
                svg_markup: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350" width="1080" height="1350"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#090d16"/><stop offset="50%" stop-color="#0f172a"/><stop offset="100%" stop-color="#1e1b4b"/></linearGradient></defs><rect width="1080" height="1350" fill="url(#bg)"/><circle cx="880" cy="240" r="220" fill="#38bdf8" opacity="0.14"/><circle cx="200" cy="1100" r="260" fill="#a855f7" opacity="0.14"/><rect x="80" y="120" width="920" height="1110" rx="42" fill="#0f172a" stroke="#38bdf8" stroke-width="4"/><rect x="140" y="190" width="360" height="58" rx="29" fill="#38bdf8"/><text x="320" y="228" text-anchor="middle" fill="#041019" font-family="Arial, sans-serif" font-size="26" font-weight="900">POSTMULTI IA · ZERO CRÉDITO</text><text x="140" y="420" fill="#f8fafc" font-family="Arial, sans-serif" font-size="68" font-weight="900">Criado pelo Plano</text><text x="140" y="510" fill="#38bdf8" font-family="Arial, sans-serif" font-size="68" font-weight="900">${selectedProvider.shortName}</text><text x="140" y="640" fill="#94a3b8" font-family="Arial, sans-serif" font-size="36" font-weight="600">Sem gastar 1 centavo das suas chaves</text><text x="140" y="695" fill="#94a3b8" font-family="Arial, sans-serif" font-size="36" font-weight="600">de API pagas no servidor!</text><rect x="140" y="980" width="800" height="140" rx="28" fill="#1e293b" stroke="#a855f7" stroke-width="3"/><text x="540" y="1065" text-anchor="middle" fill="#e2e8f0" font-family="Arial, sans-serif" font-size="34" font-weight="800">28 Estilos Motion + Video-Use IA + R2</text></svg>`,
              },
            };

      const res = await apiFetch("/api/hermes-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        results?: Array<{ ok: boolean; result?: Record<string, unknown>; error?: string }>;
        error?: string;
      };
      const first = data.results?.[0];
      if (!first || !first.ok) {
        throw new Error(first?.error || data.error || "Falha ao executar simulação Zero-Crédito.");
      }
      setSimResult(first.result || { ok: true });
      toast.success(
        simMode === "video"
          ? "Vídeo Motion + Video-Use criado com ZERO créditos de API!"
          : "Arte SVG do provedor hospedada na Biblioteca com ZERO créditos de API!",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao testar ferramenta Zero-Crédito");
    } finally {
      setSimRunning(false);
    }
  };

  return (
    <div className="rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-500/10 via-card to-card p-5 space-y-6 shadow-lg">
      {/* Cabeçalho Principal */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border/60 pb-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4" />
            Skill Especializada PostMulti IA · Modo Zero Créditos de API (BYO-Subscription)
          </div>
          <h2 className="text-lg sm:text-xl font-extrabold text-foreground flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-emerald-400 shrink-0" />
            Instalar Skill no Claude Code, Cowork, Work, OpenAI Codex e Google Gemini
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground max-w-4xl leading-relaxed">
            Esta Skill conhece <strong>100% de tudo que existe no PostMulti IA</strong> (as 88+ ferramentas, os{" "}
            <strong>28 comandos Motion Design</strong>, o motor <strong>Video-Use IA</strong> e as{" "}
            <strong>10 Personas de Especialista</strong>). Quando você chama ela dentro do{" "}
            <strong className="text-foreground">Gemini Pro</strong>,{" "}
            <strong className="text-foreground">ChatGPT Plus / Codex</strong> ou{" "}
            <strong className="text-foreground">Claude Code / Cowork / Work</strong>, ela usa{" "}
            <strong className="text-emerald-400">os limites do seu plano mensal daquele provedor</strong> e{" "}
            <strong className="text-emerald-400">NÃO gasta os créditos das suas chaves de API</strong>!
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            onClick={() => downloadFile(selectedProvider.fileName, generatedSkillMd)}
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs gap-1.5 h-9"
          >
            <Download className="w-4 h-4" />
            Baixar {selectedProvider.fileName}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              void copyText(
                generatedSkillMd,
                "skill-md",
                `Conteúdo de ${selectedProvider.fileName}`,
              )
            }
            className="text-xs gap-1.5 h-9 border-emerald-500/40"
          >
            {copiedId === "skill-md" ? (
              <Check className="w-4 h-4 text-emerald-400" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
            Copiar Skill Completa
          </Button>
        </div>
      </div>

      {/* 1. Escolha o Provedor onde você tem Plano Mensal */}
      <div className="space-y-2.5">
        <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
          1. Escolha onde você vai instalar ou usar a Skill do PostMulti IA:
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {UNIVERSAL_SKILL_PROVIDERS.map((prov) => {
            const active = prov.id === selectedProviderId;
            return (
              <button
                key={prov.id}
                type="button"
                onClick={() => setSelectedProviderId(prov.id)}
                className={`rounded-xl border p-3.5 text-left transition-all flex flex-col justify-between gap-2 ${
                  active
                    ? "border-emerald-500 bg-emerald-500/15 shadow-sm"
                    : "border-border/70 bg-background/50 hover:border-emerald-500/40"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-xs sm:text-sm text-foreground">{prov.shortName}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">{prov.fileName}</div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                      active
                        ? "bg-emerald-500 text-slate-950"
                        : "bg-accent/50 text-muted-foreground"
                    }`}
                  >
                    {prov.badge}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground font-mono truncate">
                  {prov.installPathHint}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Como este Provedor executa tudo sem gastar suas APIs */}
      <div className="rounded-xl border border-border/80 bg-background/60 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/50 pb-3">
          <div>
            <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
              <Cpu className="w-4 h-4" />
              Arquitetura de Economia para: {selectedProvider.name}
            </span>
            <p className="text-xs text-muted-foreground mt-0.5">
              {selectedProvider.zeroCreditStrategy}
            </p>
          </div>
          <span className="text-[11px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 px-2.5 py-1 rounded-lg shrink-0">
            Custo nas APIs do PostMulti IA: R$ 0,00
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-lg border border-border/60 bg-card/70 p-3 space-y-1.5">
            <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Film className="w-4 h-4 text-sky-400" />
              Como cria Vídeos (15s a 60s)
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {selectedProvider.videoWorkflow}
            </p>
          </div>

          <div className="rounded-lg border border-border/60 bg-card/70 p-3 space-y-1.5">
            <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <ImageIcon className="w-4 h-4 text-purple-400" />
              Como gera Imagens &amp; Cards
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {selectedProvider.imageWorkflow}
            </p>
          </div>

          <div className="rounded-lg border border-border/60 bg-card/70 p-3 space-y-1.5">
            <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-amber-400" />
              Artigos SEO/AEO &amp; Redes Sociais
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {selectedProvider.articleAndSocialWorkflow}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {selectedProvider.monthlyPlanCapabilities.map((cap, idx) => (
            <span
              key={idx}
              className="inline-flex items-center gap-1.5 text-[11px] bg-emerald-500/10 text-emerald-300 border border-emerald-500/25 px-2.5 py-1 rounded-md"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              {cap}
            </span>
          ))}
        </div>
      </div>

      {/* 3. Comandos Rápidos de Instalação (1 Clique) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-border/80 bg-background/60 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Terminal className="w-4 h-4 text-emerald-400" />
              Instalador Automático no Terminal (Claude Code + Codex + Gemini + Hermes)
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                downloadFile("install-postmulti-skill.sh", installBashScript, "text/x-shellscript")
              }
              className="h-7 text-[11px] gap-1"
            >
              <Download className="w-3 h-3" />
              .sh
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Rode este comando único para instalar a Skill simultaneamente em{" "}
            <code className="text-foreground">~/.claude/skills</code>,{" "}
            <code className="text-foreground">~/.codex/skills</code>,{" "}
            <code className="text-foreground">~/.gemini/skills</code> e{" "}
            <code className="text-foreground">~/.hermes/skills</code>:
          </p>
          <div className="flex items-center gap-2 bg-slate-950/90 border border-border rounded-lg px-3 py-2 font-mono text-xs text-emerald-300 overflow-x-auto">
            <span className="flex-1 whitespace-nowrap">{oneLineInstallerCmd}</span>
            <button
              type="button"
              onClick={() => void copyText(oneLineInstallerCmd, "one-line", "Comando instalador")}
              className="text-muted-foreground hover:text-white shrink-0"
            >
              {copiedId === "one-line" ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>

          <div className="space-y-1.5 pt-1">
            <span className="block text-[11px] font-semibold text-muted-foreground">
              Registrar servidor MCP direto no Claude Code / Codex:
            </span>
            <div className="flex items-center gap-2 bg-slate-950/90 border border-border rounded-lg px-3 py-1.5 font-mono text-[11px] text-sky-300 overflow-x-auto">
              <span className="flex-1 whitespace-nowrap">{claudeCodeAddMcpCmd}</span>
              <button
                type="button"
                onClick={() => void copyText(claudeCodeAddMcpCmd, "claude-mcp", "Comando Claude MCP")}
                className="text-muted-foreground hover:text-white shrink-0"
              >
                {copiedId === "claude-mcp" ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <div className="flex items-center gap-2 bg-slate-950/90 border border-border rounded-lg px-3 py-1.5 font-mono text-[11px] text-amber-300 overflow-x-auto">
              <span className="flex-1 whitespace-nowrap">{codexAddMcpCmd}</span>
              <button
                type="button"
                onClick={() => void copyText(codexAddMcpCmd, "codex-mcp", "Comando Codex MCP")}
                className="text-muted-foreground hover:text-white shrink-0"
              >
                {copiedId === "codex-mcp" ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Downloads Individuais por Provedor */}
        <div className="rounded-xl border border-border/80 bg-background/60 p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-2">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <FileCode2 className="w-4 h-4 text-sky-400" />
              Arquivos de Skill Prontos para Cada Plataforma
            </span>
            <p className="text-xs text-muted-foreground">
              Baixe o arquivo específico para colar na pasta do projeto, nas instruções do Gem (Gemini), no Custom GPT/Codex ou no Claude Cowork/Work:
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadFile(
                    "SKILL.md",
                    buildUniversalPostMultiSkillMarkdown(origin, [], tokenDisplay, "universal"),
                  )
                }
                className="justify-start text-xs h-9 gap-2"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">SKILL.md (Universal)</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadFile(
                    "CLAUDE.md",
                    buildUniversalPostMultiSkillMarkdown(origin, [], tokenDisplay, "claude-code"),
                  )
                }
                className="justify-start text-xs h-9 gap-2"
              >
                <Download className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">CLAUDE.md (Claude Code/Work)</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadFile(
                    "AGENTS.md",
                    buildUniversalPostMultiSkillMarkdown(origin, [], tokenDisplay, "openai-codex"),
                  )
                }
                className="justify-start text-xs h-9 gap-2"
              >
                <Download className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="truncate">AGENTS.md (OpenAI Codex)</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadFile(
                    "GEMINI.md",
                    buildUniversalPostMultiSkillMarkdown(origin, [], tokenDisplay, "google-gemini"),
                  )
                }
                className="justify-start text-xs h-9 gap-2"
              >
                <Download className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                <span className="truncate">GEMINI.md (Google Gemini Pro)</span>
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border/50">
            <span className="text-[11px] text-muted-foreground">
              Inclui os 28 comandos Motion + Video-Use IA + 10 Personas
            </span>
            <button
              type="button"
              onClick={() => setShowFullMarkdown((v) => !v)}
              className="text-xs font-semibold text-emerald-400 hover:underline inline-flex items-center gap-1"
            >
              <Code2 className="w-3.5 h-3.5" />
              {showFullMarkdown ? "Ocultar código da Skill" : "Ver código da Skill"}
            </button>
          </div>
        </div>
      </div>

      {/* Pré-visualização opcional do Markdown completo */}
      {showFullMarkdown && (
        <div className="rounded-xl border border-border bg-slate-950/90 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-emerald-400 font-bold">
              {selectedProvider.fileName} — {selectedProvider.name}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                void copyText(generatedSkillMd, "preview-copy", selectedProvider.fileName)
              }
              className="h-7 text-xs gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              Copiar Tudo
            </Button>
          </div>
          <pre className="text-[11px] font-mono text-slate-300 max-h-80 overflow-y-auto whitespace-pre-wrap leading-relaxed p-2 bg-black/40 rounded-lg border border-border/40">
            {generatedSkillMd}
          </pre>
        </div>
      )}

      {/* 4. Testador ao Vivo do Modo Zero Créditos de API */}
      <div className="rounded-xl border border-emerald-500/30 bg-background/70 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
              <Zap className="w-4 h-4" />
              Testar Ponte Zero-Créditos ao Vivo (Simular Chamada do {selectedProvider.shortName})
            </span>
            <p className="text-xs text-muted-foreground mt-0.5">
              Veja na prática como o {selectedProvider.shortName} cria um vídeo Motion completo com Video-Use IA ou envia uma arte vetorial sem tocar nas suas chaves pagas:
            </p>
          </div>

          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setSimMode("video")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                simMode === "video"
                  ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                  : "border-border bg-card text-muted-foreground"
              }`}
            >
              🎬 Criar Vídeo Motion (R$ 0,00)
            </button>
            <button
              type="button"
              onClick={() => setSimMode("svg")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                simMode === "svg"
                  ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                  : "border-border bg-card text-muted-foreground"
              }`}
            >
              🎨 Hospedar Mídia do Provedor (R$ 0,00)
            </button>
          </div>
        </div>

        {simMode === "video" ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-4 space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground">
                Título do Vídeo (gerado pelo {selectedProvider.shortName}):
              </label>
              <Input
                value={simTitle}
                onChange={(e) => setSimTitle(e.target.value)}
                className="h-9 text-xs"
              />
            </div>

            <div className="md:col-span-3 space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground">
                Comando Motion (28 Estilos):
              </label>
              <select
                value={simMotionCmd}
                onChange={(e) => setSimMotionCmd(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              >
                {MOTION_STYLE_COMMANDS.map((m) => (
                  <option key={m.id} value={m.command}>
                    {m.command} — {m.name} ({m.labelPt})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3 space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground">
                Color Grading ASC CDL (Video-Use):
              </label>
              <select
                value={simColorGrade}
                onChange={(e) => setSimColorGrade(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
              >
                {VIDEO_USE_COLOR_GRADES.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.labelPt} ({g.name})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2 space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground">
                Formato &amp; Voz Grátis:
              </label>
              <div className="flex gap-1">
                <select
                  value={simAspectRatio}
                  onChange={(e) =>
                    setSimAspectRatio(e.target.value as "16:9" | "9:16" | "1:1" | "4:5")
                  }
                  className="w-1/2 h-9 rounded-lg border border-border bg-background px-1.5 text-xs text-foreground"
                >
                  <option value="16:9">16:9</option>
                  <option value="9:16">9:16</option>
                  <option value="1:1">1:1</option>
                  <option value="4:5">4:5</option>
                </select>
                <select
                  value={simVoice}
                  onChange={(e) =>
                    setSimVoice(e.target.value as "francisca" | "antonio" | "thalita")
                  }
                  className="w-1/2 h-9 rounded-lg border border-border bg-background px-1.5 text-xs text-foreground"
                >
                  <option value="antonio">Antonio</option>
                  <option value="francisca">Francisca</option>
                  <option value="thalita">Thalita</option>
                </select>
              </div>
            </div>

            <div className="md:col-span-9">
              <Input
                value={simScript}
                onChange={(e) => setSimScript(e.target.value)}
                placeholder="Roteiro falado..."
                className="h-9 text-xs"
              />
            </div>

            <div className="md:col-span-3">
              <Button
                type="button"
                onClick={() => void handleRunZeroCreditSimulation()}
                disabled={simRunning}
                className="w-full h-9 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold gap-1.5"
              >
                {simRunning ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                Executar Vídeo Zero-Crédito
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Envia um card vetorial SVG completo desenhado pelo provedor ({selectedProvider.shortName}) diretamente para a Biblioteca de Mídia do PostMulti IA usando <code className="text-foreground">ingest_host_provider_media</code>:
            </p>
            <Button
              type="button"
              onClick={() => void handleRunZeroCreditSimulation()}
              disabled={simRunning}
              className="h-9 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold gap-1.5 shrink-0"
            >
              {simRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wand2 className="w-4 h-4" />
              )}
              Testar Ingestão de Mídia Zero-Crédito
            </Button>
          </div>
        )}

        {simResult && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/20 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Executado com Sucesso · Créditos de API Gastos no Servidor: 0
              </span>
              <a
                href="/video-studio?mode=automatic"
                className="text-xs font-bold text-sky-400 hover:underline"
              >
                Abrir no HyperFrames Studio →
              </a>
            </div>
            <pre className="text-[11px] font-mono text-emerald-200/90 max-h-48 overflow-y-auto whitespace-pre-wrap bg-black/40 p-2.5 rounded border border-emerald-500/20">
              {JSON.stringify(simResult, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
