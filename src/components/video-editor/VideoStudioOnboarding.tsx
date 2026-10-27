import { useState, useEffect } from "react";
import {
  Clapperboard,
  Scissors,
  MoveHorizontal,
  Sparkles,
  Type,
  Film,
  Smartphone,
  Monitor,
  Square,
  Check,
  ChevronRight,
  ChevronLeft,
  Compass,
  X,
  Play,
  GripVertical,
  Clock,
  Wand2,
  Eye,
  Layers,
  ArrowLeftRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";

const STORAGE_KEY = "pmia_videostudio_onboarding_v1";

export type OnboardingQuickAction =
  | "upload"
  | "library"
  | "captions"
  | "silence"
  | "delogo"
  | "safezone"
  | "focus-timeline";

export interface VideoStudioOnboardingProps {
  /** Permite controlar abertura externamente (ex.: botão "Guia Passo a Passo" na barra do estúdio). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Troca a aba do VideoStudio quando o usuário clica em um modo no guia. */
  onSelectStudioMode?: (mode: "editor" | "automatic" | "series" | "ai" | "talking") => void;
  /** Executa uma ação rápida dentro do Editor CapCut Pro. */
  onQuickAction?: (action: OnboardingQuickAction) => void;
  /** Versão compacta para exibir dentro da barra superior do editor. */
  variant?: "studio-banner" | "editor-inline";
}

interface OnboardingStep {
  id: string;
  number: string;
  shortTitle: string;
  title: string;
  subtitle: string;
  highlights: string[];
  ctaLabel: string;
  quickAction?: OnboardingQuickAction;
  targetMode?: "editor" | "automatic" | "series" | "ai" | "talking";
}

const STEPS: OnboardingStep[] = [
  {
    id: "timeline",
    number: "01",
    shortTitle: "Linha do Tempo CapCut",
    title: "01. Domine a Nova Linha do Tempo Visual Interativa",
    subtitle:
      "A trilha multitrack funciona exatamente como no CapCut: cada clipe é um bloco proporcional que você pode arrastar para reordenar e puxar nas bordas para ajustar a duração ao vivo.",
    highlights: [
      "Arraste e solte (Drag & Drop) qualquer clipe horizontalmente na trilha V1 para mudar a ordem da sequência.",
      "Puxe as alças laterais ciano nas extremidades do clipe para estender ou encurtar sua duração com precisão de décimos de segundo.",
      "Use o controle de Zoom (50% a 250%) e clique na régua de tempo para posicionar a agulha instantaneamente.",
    ],
    ctaLabel: "Ir para a Linha do Tempo",
    quickAction: "focus-timeline",
    targetMode: "editor",
  },
  {
    id: "split-transitions",
    number: "02",
    shortTitle: "Cortes & Transições",
    title: "02. Divida Clipes no Cursor e Aplique Transições",
    subtitle:
      "Faça cortes cirúrgicos em qualquer ponto da fala ou cena e conecte clipes vizinhos com transições suaves de estúdio.",
    highlights: [
      "Posicione a agulha azul onde desejar e clique em 'Dividir' (Split) para partir o clipe em duas partes independentes.",
      "Clique no conector '⧓' entre dois clipes na timeline para escolher entre Corte Seco, Fade, Wipe ← ou Wipe →.",
      "Clique em qualquer bloco da timeline para editar nome, tempo exato em segundos e transição no Inspetor à direita.",
    ],
    ctaLabel: "Testar Cortes no Editor",
    quickAction: "focus-timeline",
    targetMode: "editor",
  },
  {
    id: "fx-captions",
    number: "03",
    shortTitle: "Legendas & Trilha FX",
    title: "03. Ordem de Eventos: Legendas Karaokê, Silêncio e Delogo",
    subtitle:
      "A trilha superior FX / Texto organiza todos os efeitos aplicados sobre o projeto para que você visualize e gerencie cada camada.",
    highlights: [
      "Legendas com Karaokê: transcreve a fala automaticamente com IA e destaca cada palavra pronunciada na cor escolhida.",
      "Corte de Silêncio: detecta e remove pausas mortas e hesitações automaticamente para dar ritmo dinâmico ao vídeo.",
      "Delogo Visual & Chroma Key: remova marcas d'água desenhando um retângulo direto sobre o monitor ou remova o fundo verde.",
    ],
    ctaLabel: "Adicionar Legenda Karaokê",
    quickAction: "captions",
    targetMode: "editor",
  },
  {
    id: "aspect-safezone",
    number: "04",
    shortTitle: "Proporções & Margens",
    title: "04. Formatos 9:16, 16:9 e Margens de Segurança do TikTok",
    subtitle:
      "Adapte o monitor de prévia para a rede social de destino e garanta que botões de curtir ou legendas do app não cubram seu conteúdo.",
    highlights: [
      "Alterne com 1 clique entre 9:16 (TikTok/Reels/Shorts), 16:9 (YouTube), 1:1 (Feed) e 4:5 (Retrato).",
      "Ative 'Margens TikTok' para visualizar as linhas guias onde ficam os ícones laterais e a descrição inferior das redes.",
      "Importe mídias do computador, da sua Biblioteca ou colando links diretos do Google Drive.",
    ],
    ctaLabel: "Alternar Margens TikTok",
    quickAction: "safezone",
    targetMode: "editor",
  },
  {
    id: "studio-modes",
    number: "05",
    shortTitle: "Modos IA & Exportação",
    title: "05. Ecossistema Completo de Vídeo com IA e Publicação Direta",
    subtitle:
      "Além da montagem manual estilo CapCut, o VideoStudio reúne geradores automáticos e publicação multicanal sem sair da tela.",
    highlights: [
      "Combine vídeos gerados nas abas Vídeo Automático (HyperFrames), Séries em Lote, Cenas IA (Veo) e Talking Objects.",
      "Use o 'Diretor IA' na gaveta lateral para descrever edições em português e deixar a IA montar os efeitos na timeline.",
      "Clique em 'Exportar Vídeo' para renderizar em alta definição com FFmpeg e publicar ou agendar direto nos seus canais.",
    ],
    ctaLabel: "Começar a Editar Agora",
    quickAction: "upload",
    targetMode: "editor",
  },
];

export function VideoStudioOnboarding({
  open: controlledOpen,
  onOpenChange,
  onSelectStudioMode,
  onQuickAction,
  variant = "studio-banner",
}: VideoStudioOnboardingProps) {
  const [internalOpen, setInternalOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) !== "dismissed";
    } catch {
      return true;
    }
  });

  const [stepIndex, setStepIndex] = useState(0);

  // Estado interativo do mini-simulador da timeline dentro do passo 01/02
  const [demoClips, setDemoClips] = useState([
    { id: "c1", name: "Gancho_Inicial.mp4", duration: 3.5, type: "video" as const },
    { id: "c2", name: "Demonstracao_Produto.mp4", duration: 5.0, type: "video" as const },
    { id: "c3", name: "CTA_Final.png", duration: 2.5, type: "image" as const },
  ]);
  const [demoSelectedId, setDemoSelectedId] = useState("c1");
  const [demoTransition, setDemoTransition] = useState<"cut" | "fade" | "wipeleft">("fade");
  const [demoAspect, setDemoAspect] = useState<"9:16" | "16:9" | "1:1">("9:16");
  const [demoSafeZone, setDemoSafeZone] = useState(true);

  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const setOpenState = (next: boolean) => {
    if (controlledOpen === undefined) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
    try {
      if (!next) {
        localStorage.setItem(STORAGE_KEY, "dismissed");
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      /* localStorage indisponível */
    }
  };

  useEffect(() => {
    if (controlledOpen === true) {
      setInternalOpen(true);
    }
  }, [controlledOpen]);

  const currentStep = STEPS[stepIndex];

  const swapDemoClips = () => {
    setDemoClips((prev) => [prev[1], prev[0], prev[2]]);
  };

  const adjustDemoDuration = (id: string, delta: number) => {
    setDemoClips((prev) =>
      prev.map((c) =>
        c.id === id
          ? { ...c, duration: Number(Math.max(1.0, Math.min(12.0, c.duration + delta)).toFixed(1)) }
          : c,
      ),
    );
  };

  const cycleDemoTransition = () => {
    setDemoTransition((prev) => (prev === "cut" ? "fade" : prev === "fade" ? "wipeleft" : "cut"));
  };

  const handlePrimaryAction = () => {
    if (currentStep.targetMode && onSelectStudioMode) {
      onSelectStudioMode(currentStep.targetMode);
    }
    if (currentStep.quickAction && onQuickAction) {
      onQuickAction(currentStep.quickAction);
    }
    if (stepIndex === STEPS.length - 1) {
      setOpenState(false);
    }
  };

  // Quando fechado e controlado pela barra superior, não duplica um segundo banner
  if (!isOpen) {
    if (controlledOpen !== undefined) return null;
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-[#0B0F19] px-4 py-2.5 text-xs text-slate-300">
        <div className="flex items-center gap-2.5 min-w-0">
          <Compass className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="truncate">
            Novo no Estúdio CapCut Pro? Veja como arrastar clipes, ajustar durações e usar a nova linha do tempo.
          </span>
        </div>
        <button
          onClick={() => {
            setStepIndex(0);
            setOpenState(true);
          }}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
        >
          <Compass className="w-3.5 h-3.5" />
          <span>Abrir Guia Passo a Passo</span>
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="Guia Passo a Passo do VideoStudio"
      className="rounded-xl border border-slate-800 bg-[#0A0E17] text-slate-100 shadow-2xl overflow-hidden"
    >
      {/* Cabeçalho do Guia com navegação de etapas */}
      <div className="px-4 py-3 bg-[#0D121F] border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
            <Compass className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
              <span>Guia Interativo do Estúdio</span>
              <span aria-hidden="true">·</span>
              <span>
                Passo {stepIndex + 1} de {STEPS.length}
              </span>
            </div>
          </div>
        </div>

        {/* Seletor de Passos */}
        <div className="flex items-center gap-1 bg-[#070A10] p-1 rounded-lg border border-slate-800/80 overflow-x-auto max-w-full">
          {STEPS.map((s, idx) => {
            const active = idx === stepIndex;
            const done = idx < stepIndex;
            return (
              <button
                key={s.id}
                onClick={() => setStepIndex(idx)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  active
                    ? "bg-cyan-500 text-slate-950 font-semibold"
                    : done
                    ? "text-cyan-400 hover:bg-slate-800/70"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
                }`}
              >
                <span className="font-mono tabular-nums text-[11px]">{s.number}</span>
                <span className="hidden sm:inline">{s.shortTitle}</span>
              </button>
            );
          })}
        </div>

        {/* Botão Fechar / Pular */}
        <button
          onClick={() => setOpenState(false)}
          className="px-2.5 py-1 rounded-lg text-xs text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1"
          title="Ocultar guia passo a passo"
        >
          <span>Ocultar guia</span>
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Corpo Principal do Passo Atual */}
      <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Coluna Esquerda: Explicação do Passo e Destaques (7 cols) */}
        <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <h2 className="text-lg sm:text-xl font-bold text-slate-100 tracking-tight">
              {currentStep.title}
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">{currentStep.subtitle}</p>

            <ul className="space-y-2.5 pt-1">
              {currentStep.highlights.map((item, i) => (
                <li key={i} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-300">
                  <span className="w-5 h-5 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 font-mono text-[11px] tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                    {i + 1}
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Barra de Ações e Navegação do Passo */}
          <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={stepIndex === 0}
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="border-slate-800 bg-slate-900/70 hover:bg-slate-800 text-slate-200 text-xs gap-1 whitespace-nowrap shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Anterior
              </Button>

              {stepIndex < STEPS.length - 1 ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setStepIndex((i) => Math.min(STEPS.length - 1, i + 1))}
                  className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs gap-1 whitespace-nowrap shrink-0"
                >
                  Próximo Passo
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setOpenState(false)}
                  className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  Concluir Guia
                </Button>
              )}
            </div>

            { variant === "editor-inline" && onQuickAction && (
              <button
                type="button"
                onClick={handlePrimaryAction}
                className="text-xs font-medium text-cyan-400 hover:text-cyan-300 underline-offset-4 hover:underline whitespace-nowrap shrink-0 flex items-center gap-1"
              >
                <span>{currentStep.ctaLabel}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Coluna Direita: Demonstração Visual Interativa do Passo (5 cols) */}
        <div className="lg:col-span-5 rounded-xl border border-slate-800/90 bg-[#07090F] p-4 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between text-[11px] text-slate-400 border-b border-slate-800/80 pb-2">
            <span className="font-medium text-slate-200 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-cyan-400" />
              Simulador Interativo da Funcionalidade
            </span>
            <span className="font-mono tabular-nums text-cyan-400">
              Total: {demoClips.reduce((acc, c) => acc + c.duration, 0).toFixed(1)}s
            </span>
          </div>

          {/* Conteúdo interativo específico por passo */}
          {(stepIndex === 0 || stepIndex === 1) && (
            <div className="space-y-3">
              {/* Mini Régua de Tempo */}
              <div className="h-5 rounded bg-[#0D111A] border border-slate-800/80 px-2 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 relative">
                <span>00:00.0</span>
                <span>00:04.0</span>
                <span>00:08.0</span>
                <span>00:11.0</span>
                <div className="absolute top-0 bottom-0 left-1/3 w-0.5 bg-cyan-400" />
              </div>

              {/* Mini Trilha de Clipes Interativa */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Clique em um clipe para ajustar ou inverta a ordem:</span>
                  <button
                    type="button"
                    onClick={swapDemoClips}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    Inverter Clipes 1 e 2
                  </button>
                </div>

                <div className="flex items-center gap-1 overflow-x-auto py-1">
                  {demoClips.map((clip, idx) => {
                    const selected = clip.id === demoSelectedId;
                    return (
                      <div key={clip.id} className="flex items-center shrink-0">
                        <div
                          onClick={() => setDemoSelectedId(clip.id)}
                          className={`relative h-14 px-2.5 py-1.5 rounded-lg border cursor-pointer transition-all flex flex-col justify-between ${
                            selected
                              ? "border-cyan-400 bg-slate-800/90 ring-1 ring-cyan-400"
                              : "border-slate-800 bg-slate-900/80 hover:border-slate-700"
                          }`}
                          style={{ width: `${Math.max(88, clip.duration * 22)}px` }}
                        >
                          <div className="flex items-center justify-between gap-1 text-[10px] text-slate-200">
                            <span className="flex items-center gap-1 truncate">
                              <GripVertical className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                              <span className="truncate">{clip.name}</span>
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                            <span className="text-slate-500">#{idx + 1}</span>
                            <span className="text-cyan-300 font-semibold">{clip.duration.toFixed(1)}s</span>
                          </div>
                          {/* Alças laterais demonstrativas */}
                          <div className="absolute inset-y-0 left-0 w-1.5 bg-cyan-500/80 rounded-l" />
                          <div className="absolute inset-y-0 right-0 w-1.5 bg-cyan-500/80 rounded-r" />
                        </div>

                        {idx < demoClips.length - 1 && (
                          <button
                            type="button"
                            onClick={cycleDemoTransition}
                            className="mx-0.5 w-5 h-5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold flex items-center justify-center shrink-0 hover:bg-cyan-500 hover:text-slate-950 transition-colors"
                            title="Clique para trocar a transição entre os clipes"
                          >
                            ⧓
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Controles rápidos de teste de duração e transição */}
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Duração do selecionado:</span>
                  <button
                    type="button"
                    onClick={() => adjustDemoDuration(demoSelectedId, -0.5)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono tabular-nums"
                  >
                    -0.5s
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustDemoDuration(demoSelectedId, 0.5)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 font-mono tabular-nums"
                  >
                    +0.5s
                  </button>
                </div>
                <span className="text-slate-400 font-mono">
                  Transição: <strong className="text-cyan-300">{demoTransition}</strong>
                </span>
              </div>
            </div>
          )}

          {stepIndex === 2 && (
            <div className="space-y-2.5">
              <div className="text-[11px] text-slate-400">
                Exemplo de eventos empilhados na trilha <strong className="text-slate-200">FX / Texto</strong>:
              </div>
              <div className="space-y-1.5">
                <div className="p-2 rounded-lg bg-slate-900 border border-amber-500/40 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-amber-300 font-medium">
                    <Type className="w-3.5 h-3.5" />
                    Legenda Automática (Karaokê #FFD60A)
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">00:00 - Fim</span>
                </div>
                <div className="p-2 rounded-lg bg-slate-900 border border-emerald-500/40 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-emerald-300 font-medium">
                    <Scissors className="w-3.5 h-3.5" />
                    Corte Automático de Silêncio (-35dB)
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">Ativo</span>
                </div>
                <div className="p-2 rounded-lg bg-slate-900 border border-cyan-500/40 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-cyan-300 font-medium">
                    <Sparkles className="w-3.5 h-3.5" />
                    Delogo (Remoção de Marca d'Água)
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">Região X/Y</span>
                </div>
              </div>
            </div>
          )}

          {stepIndex === 3 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
                  {(["9:16", "16:9", "1:1"] as const).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setDemoAspect(ratio)}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors ${
                        demoAspect === ratio ? "bg-cyan-500 text-slate-950 font-semibold" : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setDemoSafeZone((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] flex items-center gap-1 transition-colors ${
                    demoSafeZone
                      ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-300"
                      : "border-slate-800 bg-slate-900 text-slate-400"
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  Margens TikTok
                </button>
              </div>

              <div className="h-28 rounded-lg bg-black border border-slate-800 flex items-center justify-center p-2">
                <div
                  className={`relative border border-slate-700 bg-slate-900/90 rounded flex items-center justify-center transition-all ${
                    demoAspect === "9:16"
                      ? "w-14 h-24"
                      : demoAspect === "16:9"
                      ? "w-36 h-20"
                      : "w-20 h-20"
                  }`}
                >
                  <span className="text-[10px] font-mono text-slate-400">{demoAspect}</span>
                  {demoSafeZone && (
                    <div className="absolute inset-1 border border-dashed border-cyan-400/50 rounded-sm pointer-events-none" />
                  )}
                </div>
              </div>
            </div>
          )}

          {stepIndex === 4 && (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => onSelectStudioMode?.("editor")}
                className="p-2.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-left hover:bg-cyan-500/15 transition-colors"
              >
                <div className="font-semibold text-cyan-300 flex items-center gap-1.5">
                  <Clapperboard className="w-3.5 h-3.5" /> Editor CapCut Pro
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">Timeline multitrack e cortes</div>
              </button>
              <button
                type="button"
                onClick={() => onSelectStudioMode?.("automatic")}
                className="p-2.5 rounded-lg border border-slate-800 bg-slate-900/80 text-left hover:border-slate-700 transition-colors"
              >
                <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-cyan-400" /> HyperFrames IA
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">Vídeo automático por roteiro</div>
              </button>
              <button
                type="button"
                onClick={() => onSelectStudioMode?.("series")}
                className="p-2.5 rounded-lg border border-slate-800 bg-slate-900/80 text-left hover:border-slate-700 transition-colors"
              >
                <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-cyan-400" /> Séries em Lote
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">Episódios contínuos com IA</div>
              </button>
              <button
                type="button"
                onClick={() => onSelectStudioMode?.("ai")}
                className="p-2.5 rounded-lg border border-slate-800 bg-slate-900/80 text-left hover:border-slate-700 transition-colors"
              >
                <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Wand2 className="w-3.5 h-3.5 text-cyan-400" /> Cenas & LipSync
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">Geração Veo e objetos falantes</div>
              </button>
            </div>
          )}

          <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
            <span>Atalho rápido: tecla Espaço pausa/reproduz a prévia</span>
            <span className="font-mono tabular-nums">
              {stepIndex + 1}/{STEPS.length}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

export default VideoStudioOnboarding;
