import {
  Zap,
  Sparkles,
  Film,
  Mic,
  Music,
  CheckCircle2,
  Loader2,
  Play,
  Layers,
  Clock,
  Wand2,
  Eye,
  Volume2,
  Type,
} from "lucide-react";
import type { AspectRatio } from "../../../cf-shared/hyperframes";
import type {
  MotionEffect,
  SceneLayout,
  TemplateSceneInput,
  TransitionKind,
} from "../../../cf-shared/hyperframesTemplates";

export interface HyperframesQuickPreset {
  id: string;
  label: string;
  badge: string;
  templateId: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  sceneDurationSeconds: number;
  layout: SceneLayout;
  motion: MotionEffect;
  transition: TransitionKind;
  musicMood: string;
  title: string;
  subtitle: string;
  cta: string;
  topic: string;
  script: string;
  scenes: Array<
    TemplateSceneInput & {
      query: string;
      aprovada?: boolean;
    }
  >;
}

export const HYPERFRAMES_QUICK_PRESETS: HyperframesQuickPreset[] = [
  {
    id: "preset-linkedin-b2b",
    label: "🏢 LinkedIn B2B (16:9)",
    badge: "30s · 16:9",
    templateId: "article-to-video-v1",
    aspectRatio: "16:9",
    durationSeconds: 30,
    sceneDurationSeconds: 7.5,
    layout: "split-media-text",
    motion: "zoomIn",
    transition: "crossfade",
    musicMood: "calmo",
    title: "3 Pilares Estratégicos para Escalar Resultados com Inteligência Artificial",
    subtitle: "Diagnóstico executivo, eficiência operacional e aplicação prática nos negócios",
    cta: "Comente sua opinião e conecte-se no LinkedIn",
    topic: "Como empresas estão automatizando processos e escalando produtividade com IA",
    script:
      "Empresas que integraram fluxos inteligentes na operação reduziram o tempo de execução em mais de setenta por cento. " +
      "O primeiro pilar é eliminar tarefas manuais repetitivas. " +
      "O segundo é padronizar a comunicação em todos os canais corporativos. " +
      "E o terceiro é acompanhar indicadores em tempo real para decisões rápidas. " +
      "Deixe seu comentário abaixo sobre como sua equipe está aplicando essa virada.",
    scenes: [
      {
        headline: "Gancho Executivo: +70% de Eficiência Operacional",
        body: "O impacto direto da automação inteligente nas equipes de alta performance.",
        query: "executive business presentation modern office",
        layout: "split-media-text",
        motion: "zoomIn",
        aprovada: true,
      },
      {
        headline: "Pilar 01: Fim do Retrabalho Manual",
        body: "Processos padronizados liberam tempo para decisões estratégicas.",
        query: "corporate analytics dashboard screen",
        layout: "headline-overlay",
        motion: "panRight",
        aprovada: true,
      },
      {
        headline: "Pilar 02 & 03: Escala e Dados em Tempo Real",
        body: "Previsibilidade comercial e presença multicanal consistente.",
        query: "business team meeting boardroom",
        layout: "split-media-text",
        motion: "panLeft",
        aprovada: true,
      },
      {
        headline: "Conecte-se e Comente",
        body: "Qual desses pilares é prioridade na sua operação este trimestre?",
        query: "modern corporate building glass architecture",
        layout: "closing-card",
        motion: "scaleIn",
        aprovada: true,
      },
    ],
  },
  {
    id: "preset-noticia-urgente",
    label: "01. Giro de Notícia",
    badge: "15s · 9:16",
    templateId: "news-vertical-v1",
    aspectRatio: "9:16",
    durationSeconds: 15,
    sceneDurationSeconds: 5,
    layout: "breaking-news",
    motion: "zoomIn",
    transition: "crossfade",
    musicMood: "urgente",
    title: "Mudança importante no mercado digital hoje",
    subtitle: "Entenda em 15 segundos o que muda na prática para criadores e empresas",
    cta: "Siga o perfil para atualizações diárias",
    topic: "Nova tendência de inteligência artificial e automação para criadores digitais",
    script:
      "Acabou de sair uma atualização importante que muda a rotina de quem produz conteúdo. " +
      "Agora é possível automatizar o roteiro, a narração e as cenas em poucos segundos. " +
      "Siga nosso perfil e comente aqui para receber o passo a passo completo.",
    scenes: [
      {
        headline: "Mudança importante no mercado hoje",
        body: "O que antes levava horas na edição agora acontece em poucos cliques.",
        query: "technology news studio digital screen",
        layout: "breaking-news",
        motion: "zoomIn",
        aprovada: true,
      },
      {
        headline: "Como funciona na prática",
        body: "Roteiro estruturado, voz sincronizada e cenas montadas automaticamente.",
        query: "modern workspace laptop analytics",
        layout: "headline-overlay",
        motion: "panRight",
        aprovada: true,
      },
      {
        headline: "Salve e acompanhe",
        body: "Siga o perfil para receber os próximos alertas e tutoriais.",
        query: "smartphone social media creator",
        layout: "closing-card",
        motion: "scaleIn",
        aprovada: true,
      },
    ],
  },
  {
    id: "preset-curiosidade-viral",
    label: "02. Você Sabia?",
    badge: "20s · 9:16",
    templateId: "short-video-v1",
    aspectRatio: "9:16",
    durationSeconds: 20,
    sceneDurationSeconds: 5,
    layout: "headline-overlay",
    motion: "zoomIn",
    transition: "fade",
    musicMood: "curioso",
    title: "O detalhe invisível que prende a atenção nos primeiros 3 segundos",
    subtitle: "Por que alguns vídeos curtos retêm 3x mais público até o final",
    cta: "Salve este vídeo para aplicar no próximo post",
    topic: "Psicologia da retenção em vídeos curtos para Reels e TikTok",
    script:
      "Você já reparou que os vídeos mais assistidos mudam o enquadramento a cada quatro segundos? " +
      "O cérebro humano responde imediatamente ao movimento contínuo de câmera e legendas sincronizadas. " +
      "Quando você combina gancho visual forte com ritmo dinâmico, a retenção dobra. " +
      "Salve este vídeo para usar essa estrutura hoje mesmo.",
    scenes: [
      {
        headline: "O segredo dos primeiros 3 segundos",
        body: "Por que o cérebro decide continuar assistindo ou deslizar o feed.",
        query: "brain light synapses technology",
        layout: "headline-overlay",
        motion: "zoomIn",
        aprovada: true,
      },
      {
        headline: "Mudança visual a cada 5 segundos",
        body: "Alternar cenas e movimento de câmera renova a atenção do espectador.",
        query: "cinema camera lens studio lighting",
        layout: "media-fullscreen",
        motion: "panLeft",
        aprovada: true,
      },
      {
        headline: "Voz + Legenda Sincronizada",
        body: "A leitura acompanhando a fala mantém o foco mesmo com som baixo.",
        query: "podcast microphone recording studio",
        layout: "split-media-text",
        motion: "slideUp",
        aprovada: true,
      },
      {
        headline: "Teste no seu próximo vídeo",
        body: "Salve para consultar antes de publicar seu próximo conteúdo.",
        query: "creative team success celebration",
        layout: "closing-card",
        motion: "scaleIn",
        aprovada: true,
      },
    ],
  },
  {
    id: "preset-review-produto",
    label: "03. Review & Oferta",
    badge: "15s · 9:16",
    templateId: "product-review-v1",
    aspectRatio: "9:16",
    durationSeconds: 15,
    sceneDurationSeconds: 5,
    layout: "split-media-text",
    motion: "zoomIn",
    transition: "slide",
    musicMood: "animado",
    title: "Vale a pena? Testamos na prática os 3 pontos principais",
    subtitle: "Qualidade de construção, desempenho real e custo-benefício",
    cta: "Toque no link da bio para ver a oferta com desconto",
    topic: "Review rápido de produto com destaque de benefícios e chamada para oferta",
    script:
      "Se você estava em dúvida se este produto realmente entrega o que promete, olha este teste rápido. " +
      "O acabamento surpreende, a bateria dura o dia inteiro e o custo-benefício é um dos melhores da categoria. " +
      "Deixei o link oficial com desconto especial direto na bio, corre para conferir.",
    scenes: [
      {
        headline: "Realmente vale o investimento?",
        body: "Colocamos à prova no uso diário para mostrar o que ninguém conta.",
        query: "minimalist gadget product photography studio",
        layout: "media-top",
        motion: "zoomIn",
        aprovada: true,
      },
      {
        headline: "Desempenho e Acabamento Premium",
        body: "Construção sólida, alta velocidade e excelente durabilidade.",
        query: "modern electronics closeup design",
        layout: "split-media-text",
        motion: "panRight",
        aprovada: true,
      },
      {
        headline: "Link Oficial na Bio",
        body: "Aproveite a condição especial enquanto ainda está no estoque.",
        query: "shopping bag luxury package",
        layout: "closing-card",
        motion: "scaleIn",
        aprovada: true,
      },
    ],
  },
  {
    id: "preset-tutorial-passos",
    label: "04. Tutorial 3 Passos",
    badge: "30s · 9:16",
    templateId: "short-video-v1",
    aspectRatio: "9:16",
    durationSeconds: 30,
    sceneDurationSeconds: 10,
    layout: "media-fullscreen",
    motion: "zoomIn",
    transition: "crossfade",
    musicMood: "inspirador",
    title: "3 passos simples para produzir uma semana de vídeos em 20 minutos",
    subtitle: "Método prático para manter consistência sem travar na edição",
    cta: "Comente EU QUERO para receber o checklist",
    topic: "Como planejar e produzir conteúdo em lote para redes sociais",
    script:
      "Produzir vídeos todos os dias não precisa tomar a sua tarde inteira se você seguir estes três passos. " +
      "Primeiro, separe três temas principais que o seu público mais pergunta. " +
      "Segundo, gere os roteiros e a locução de uma só vez mantendo a mesma identidade visual. " +
      "Terceiro, agende tudo para a semana e acompanhe as métricas com tranquilidade.",
    scenes: [
      {
        headline: "Passo 1: Escolha 3 Dúvidas Reais",
        body: "Transforme as perguntas mais comuns dos clientes em temas diretos.",
        query: "notebook planning strategy desk coffee",
        layout: "headline-overlay",
        motion: "zoomIn",
        aprovada: true,
      },
      {
        headline: "Passo 2: Roteiro e Voz em Lote",
        body: "Monte a estrutura narrativa e gere a locução sincronizada em segundos.",
        query: "video editing monitor workstation dark",
        layout: "split-media-text",
        motion: "panLeft",
        aprovada: true,
      },
      {
        headline: "Passo 3: Exporte e Agende a Semana",
        body: "Mantenha presença diária em todas as redes com consistência profissional.",
        query: "calendar schedule digital marketing success",
        layout: "closing-card",
        motion: "scaleIn",
        aprovada: true,
      },
    ],
  },
  {
    id: "preset-youtube-horizontal",
    label: "05. Resumo YouTube 16:9",
    badge: "30s · 16:9",
    templateId: "article-to-video-v1",
    aspectRatio: "16:9",
    durationSeconds: 30,
    sceneDurationSeconds: 10,
    layout: "split-media-text",
    motion: "zoomIn",
    transition: "crossfade",
    musicMood: "calmo",
    title: "Resumo Executivo: As 3 Transformações do Mercado neste Trimestre",
    subtitle: "Análise direta dos dados, impacto operacional e próximos passos",
    cta: "Inscreva-se no canal e acesse o artigo completo",
    topic: "Resumo executivo em vídeo horizontal sobre inovação e produtividade",
    script:
      "Bem-vindo ao nosso resumo executivo. Neste vídeo reunimos os três principais indicadores do trimestre. " +
      "Observamos um crescimento acelerado na adoção de fluxos automatizados de mídia e vídeo. " +
      "Empresas que padronizaram seus templates reduziram o tempo de publicação em mais de setenta por cento.",
    scenes: [
      {
        headline: "Panorama do Trimestre",
        body: "Os três indicadores essenciais que estão guiando as decisões do setor.",
        query: "corporate boardroom presentation screen",
        layout: "split-media-text",
        motion: "zoomIn",
        aprovada: true,
      },
      {
        headline: "Eficiência Operacional em Alta",
        body: "Padronização visual reduz retrabalho e acelera campanhas multicanal.",
        query: "data analytics dashboard monitor office",
        layout: "headline-overlay",
        motion: "panRight",
        aprovada: true,
      },
      {
        headline: "Leia o Relatório Completo",
        body: "Inscreva-se no canal e confira o link na descrição para todos os dados.",
        query: "modern architecture business building",
        layout: "closing-card",
        motion: "scaleIn",
        aprovada: true,
      },
    ],
  },
];

interface HyperframesTurboBarProps {
  topic: string;
  onTopicChange: (value: string) => void;
  turboRunning: boolean;
  turboStepLabel: string;
  onRunTurbo: () => void;
  onApplyPreset: (preset: HyperframesQuickPreset) => void;
  activePresetId: string | null;
  disabled?: boolean;
}

export function HyperframesTurboBar({
  topic,
  onTopicChange,
  turboRunning,
  turboStepLabel,
  onRunTurbo,
  onApplyPreset,
  activePresetId,
  disabled,
}: HyperframesTurboBarProps) {
  return (
    <div className="rounded-xl border border-cyan-500/30 bg-[#0B101B] p-3.5 sm:p-4 space-y-3.5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shrink-0">
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-xs sm:text-sm font-bold text-slate-100 leading-tight">
              Criação Expressa CapCut & HyperFrames
            </h2>
            <p className="text-[11px] text-slate-400">
              Escolha um modelo pronto em 1 toque ou digite o tema para gerar roteiro, voz, música e cenas de uma só vez.
            </p>
          </div>
        </div>
      </div>

      {/* Presets Instantâneos de 1 Toque */}
      <div className="space-y-1.5">
        <span className="text-[11px] font-medium text-slate-400 block">
          Modelos Rápidos (carrega estrutura + cenas na hora):
        </span>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {HYPERFRAMES_QUICK_PRESETS.map((preset) => {
            const isActive = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled || turboRunning}
                onClick={() => onApplyPreset(preset)}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-all flex items-center gap-2 whitespace-nowrap shrink-0 ${
                  isActive
                    ? "border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-sm"
                    : "border-slate-800 bg-[#0F1624] text-slate-300 hover:border-slate-700 hover:text-white"
                }`}
              >
                <span>{preset.label}</span>
                <span className="text-[10px] font-mono tabular-nums text-slate-400">
                  {preset.badge}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Barra Turbo 1-Clique: Tema -> Roteiro + Narração + Trilha + Cenas */}
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={topic}
          onChange={(e) => onTopicChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !disabled && !turboRunning) {
              e.preventDefault();
              onRunTurbo();
            }
          }}
          placeholder="Digite o tema do vídeo (ex: 5 erros ao anunciar no Instagram)..."
          disabled={disabled || turboRunning}
          className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#070A12] border border-slate-800 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 outline-none"
        />
        <button
          type="button"
          onClick={onRunTurbo}
          disabled={disabled || turboRunning}
          className="h-10 px-4 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 shadow-md shadow-cyan-500/15"
        >
          {turboRunning ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin text-slate-950" />
              <span>{turboStepLabel || "Montando vídeo completo..."}</span>
            </>
          ) : (
            <>
              <Wand2 className="w-4 h-4 text-slate-950" />
              <span>Montar Vídeo Completo (1-Clique)</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

interface StoryboardSceneItem {
  headline?: string;
  body?: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  layout?: string;
  motion?: string;
  aprovada?: boolean;
  generationStatus?: string;
}

interface HyperframesStoryboardTimelineProps {
  scenes: StoryboardSceneItem[];
  totalDurationSeconds: number;
  currentTimeSeconds: number;
  narrationUrl: string;
  narrationSeconds: number;
  timedCaptionsCount: number;
  musicUrl: string;
  musicCredit: string;
  onSeekToSecond: (seconds: number) => void;
  onToggleApproveScene: (index: number) => void;
  onOpenAudioSection: () => void;
}

export function HyperframesStoryboardTimeline({
  scenes,
  totalDurationSeconds,
  currentTimeSeconds,
  narrationUrl,
  narrationSeconds,
  timedCaptionsCount,
  musicUrl,
  musicCredit,
  onSeekToSecond,
  onToggleApproveScene,
  onOpenAudioSection,
}: HyperframesStoryboardTimelineProps) {
  const count = Math.max(1, scenes.length);
  const perSceneSec = Math.round((totalDurationSeconds / count) * 10) / 10;

  return (
    <div className="mx-auto w-full max-w-2xl rounded-xl border border-slate-800/90 bg-[#0A0E17] p-3.5 space-y-3 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-cyan-400" />
          <span className="text-xs font-semibold text-slate-200">
            Timeline Multi-Pista HyperFrames
          </span>
          <span className="text-xs text-slate-500">·</span>
          <span className="text-xs font-mono tabular-nums text-cyan-400">
            {scenes.length} {scenes.length === 1 ? "cena" : "cenas"} · {totalDurationSeconds}s
          </span>
        </div>

        <span className="text-[11px] text-slate-400">
          Clique em qualquer cena para saltar na prévia
        </span>
      </div>

      {/* Pista V1: Cenas do Storyboard */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span className="font-mono text-slate-300 flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-cyan-400" /> V1 · Cenas & Câmera
          </span>
          <span className="font-mono tabular-nums">
            Agulha: {currentTimeSeconds.toFixed(1)}s / {totalDurationSeconds}s
          </span>
        </div>

        {scenes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 bg-[#070A12] p-3 text-center text-xs text-slate-400">
            Selecione um dos <strong className="text-slate-200">Modelos Rápidos</strong> acima ou clique em{" "}
            <strong className="text-cyan-400">Montar Vídeo Completo</strong> para preencher as cenas na timeline.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {scenes.map((scene, idx) => {
              const startSec = Math.round(idx * perSceneSec * 10) / 10;
              const endSec = Math.round(Math.min(totalDurationSeconds, (idx + 1) * perSceneSec) * 10) / 10;
              const isCurrent =
                currentTimeSeconds >= startSec &&
                (idx === scenes.length - 1 ? currentTimeSeconds <= endSec + 0.2 : currentTimeSeconds < endSec);
              const isApproved = scene.aprovada !== false;

              return (
                <div
                  key={idx}
                  onClick={() => onSeekToSecond(startSec)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSeekToSecond(startSec);
                    }
                  }}
                  className={`group cursor-pointer rounded-lg border p-2.5 transition-all text-left flex flex-col justify-between gap-2 ${
                    isCurrent
                      ? "border-cyan-400 bg-cyan-500/15 shadow-sm"
                      : isApproved
                      ? "border-slate-800 bg-[#0F1523] hover:border-slate-700"
                      : "border-slate-800/50 bg-slate-950/60 opacity-55"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11px] font-mono tabular-nums font-bold text-cyan-400 shrink-0">
                        #{idx + 1}
                      </span>
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {scene.headline || `Cena ${idx + 1}`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleApproveScene(idx);
                      }}
                      title={isApproved ? "Cena ativa no vídeo (clique para ignorar)" : "Cena ignorada (clique para ativar)"}
                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded border shrink-0 ${
                        isApproved
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                          : "border-slate-700 bg-slate-900 text-slate-500"
                      }`}
                    >
                      {isApproved ? "Ativa" : "Pular"}
                    </button>
                  </div>

                  {scene.mediaUrl ? (
                    <div className="relative h-14 w-full overflow-hidden rounded bg-black border border-slate-800/80">
                      {scene.mediaType === "video" ? (
                        <video src={scene.mediaUrl} className="h-full w-full object-cover" muted playsInline />
                      ) : (
                        <img
                          src={scene.mediaUrl}
                          alt={scene.headline || `Cena ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      )}
                      <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-slate-200">
                        {startSec}s–{endSec}s
                      </span>
                    </div>
                  ) : (
                    <div className="h-14 w-full rounded border border-dashed border-slate-800 bg-[#080B12] flex items-center justify-between px-2.5 text-[11px] text-slate-400">
                      <span className="truncate">{scene.motion || "zoomIn"}</span>
                      <span className="font-mono tabular-nums text-slate-300 shrink-0">
                        {startSec}s–{endSec}s
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pistas A1 e A2: Voz, Legendas Karaokê e Trilha Sonora */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={onOpenAudioSection}
          className={`rounded-lg border p-2.5 text-left transition-colors flex items-center justify-between gap-2 ${
            narrationUrl
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-slate-800 bg-[#0D1320] text-slate-400 hover:border-slate-700"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Mic className={`w-4 h-4 shrink-0 ${narrationUrl ? "text-emerald-400" : "text-slate-500"}`} />
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">
                {narrationUrl ? `A1 · Locução Pronta (${narrationSeconds.toFixed(1)}s)` : "A1 · Locução IA (Sem áudio)"}
              </div>
              <div className="text-[11px] opacity-80 truncate">
                {timedCaptionsCount > 0
                  ? `${timedCaptionsCount} blocos de legenda sincronizados`
                  : "Clique para configurar voz e legendas"}
              </div>
            </div>
          </div>
          <Volume2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
        </button>

        <button
          type="button"
          onClick={onOpenAudioSection}
          className={`rounded-lg border p-2.5 text-left transition-colors flex items-center justify-between gap-2 ${
            musicUrl
              ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-200"
              : "border-slate-800 bg-[#0D1320] text-slate-400 hover:border-slate-700"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Music className={`w-4 h-4 shrink-0 ${musicUrl ? "text-cyan-400" : "text-slate-500"}`} />
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">
                {musicUrl ? "A2 · Trilha Musical Ativa" : "A2 · Trilha de Fundo (Opcional)"}
              </div>
              <div className="text-[11px] opacity-80 truncate">
                {musicCredit || (musicUrl ? "Mixagem automática ativada" : "Clique para escolher o clima musical")}
              </div>
            </div>
          </div>
          <Clock className="w-3.5 h-3.5 shrink-0 opacity-70" />
        </button>
      </div>
    </div>
  );
}
