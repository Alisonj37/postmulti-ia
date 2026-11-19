import { lazy, Suspense, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Clapperboard,
  Compass,
  Film,
  Images,
  Layers,
  Loader2,
  MessageSquareText,
  Sparkles,
  Wand2,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIdioma } from "@/contexts/IdiomaContext";
import { VideoStudioOnboarding } from "@/components/video-editor/VideoStudioOnboarding";

const VideoEditorPro = lazy(() => import("@/pages/VideoEditorPro"));
const HyperframesStudio = lazy(() => import("@/pages/HyperframesStudio"));
const KieAiVideoSection = lazy(() => import("@/components/KieAiVideoSection"));
const KieAiTalkingSection = lazy(() => import("@/components/KieAiTalkingSection"));
const SeriesStudio = lazy(() => import("@/pages/SeriesStudio"));

type StudioMode = "editor" | "series" | "automatic" | "ai" | "talking";

function normalizeMode(value: string | null): StudioMode {
  if (value === "series" || value === "automatic" || value === "ai" || value === "talking") return value;
  return "editor";
}

function ModeFallback() {
  return (
    <div className="flex min-h-64 items-center justify-center rounded-xl border border-border bg-card/40">
      <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        <span>Carregando estúdio...</span>
      </div>
    </div>
  );
}

export default function VideoStudio() {
  const { t } = useIdioma();
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = normalizeMode(searchParams.get("mode"));
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(false);

  const changeMode = (next: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("mode", normalizeMode(next));
    setSearchParams(params, { replace: true });
  };

  /**
   * Os 5 modos do estúdio organizados do fluxo mais direto (editar/automático)
   * para produções específicas (cena única, avatar falando e séries).
   */
  const MODOS = [
    {
      id: "editor" as const,
      titulo: "Editor CapCut",
      resumo: "Cortes, timeline e legendas",
      dica: "Envie clipes ou imagens, organize na linha do tempo e exporte em MP4 pronto para postar.",
      descricao: "",
      Icone: Clapperboard,
      largura: "max-w-none",
      cabecalhoProprio: true,
    },
    {
      id: "automatic" as const,
      titulo: t("videoStudio.automatico"),
      resumo: t("videoStudio.automaticoResumo"),
      dica: "Informe o tema e deixe a IA montar roteiro, cenas, voz e legendas em um vídeo completo.",
      descricao: "",
      Icone: Sparkles,
      largura: "max-w-none",
      cabecalhoProprio: true,
    },
    {
      id: "ai" as const,
      titulo: t("videoStudio.cena"),
      resumo: t("videoStudio.veo"),
      dica: "Ideal para gerar 1 take curto realista por prompt (com ou sem foto de referência).",
      descricao: t("videoStudio.cenaDescricao"),
      Icone: Wand2,
      largura: "max-w-4xl",
      cabecalhoProprio: false,
    },
    {
      id: "talking" as const,
      titulo: t("videoStudio.falando"),
      resumo: t("videoStudio.lipsync"),
      dica: "Envie 1 retrato ou produto + texto/áudio para gerar fala sincronizada com lip-sync.",
      descricao: t("videoStudio.falandoDescricao"),
      Icone: MessageSquareText,
      largura: "max-w-4xl",
      cabecalhoProprio: false,
    },
    {
      id: "series" as const,
      titulo: t("videoStudio.series"),
      resumo: t("videoStudio.seriesResumo"),
      dica: "Cadastre os personagens uma única vez e produza episódios em sequência mantendo consistência.",
      descricao: t("videoStudio.seriesDescricao"),
      Icone: Layers,
      largura: "max-w-5xl",
      cabecalhoProprio: false,
    },
  ];

  const conteudo: Record<StudioMode, JSX.Element> = {
    editor: <VideoEditorPro />,
    series: <SeriesStudio />,
    automatic: <HyperframesStudio />,
    ai: <KieAiVideoSection />,
    talking: <KieAiTalkingSection />,
  };

  const ativo = MODOS.find((m) => m.id === mode) ?? MODOS[0];

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg border border-primary/30 bg-primary/10 flex items-center justify-center shrink-0">
              <Film className="w-4 h-4 text-primary" />
            </span>
            <span className="truncate">{t("videoStudio.titulo")}</span>
          </h1>
          <p className="text-muted-foreground text-xs sm:text-sm mt-1">
            {t("videoStudio.subtitulo")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/biblioteca"
            className="px-3 py-2 rounded-lg border border-border bg-card hover:bg-accent text-xs font-medium text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Images className="w-3.5 h-3.5" />
            <span>Biblioteca</span>
          </Link>
          <button
            type="button"
            onClick={() => setOnboardingOpen((prev) => !prev)}
            className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              onboardingOpen
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border bg-card hover:bg-accent text-foreground"
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-primary" />
            <span>{onboardingOpen ? "Ocultar guia" : "Guia rápido"}</span>
          </button>
        </div>
      </header>

      <VideoStudioOnboarding
        open={onboardingOpen}
        onOpenChange={setOnboardingOpen}
        onSelectStudioMode={(targetMode) => changeMode(targetMode)}
      />

      <Tabs value={mode} onValueChange={changeMode} className="space-y-4">
        <div className="rounded-xl border border-border bg-card/70 p-1.5 space-y-2">
          <TabsList className="flex sm:grid sm:grid-cols-5 h-auto w-full gap-1.5 overflow-x-auto bg-transparent p-0">
            {MODOS.map(({ id, titulo, resumo, Icone }) => (
              <TabsTrigger
                key={id}
                value={id}
                className="h-auto min-w-[168px] sm:min-w-0 shrink-0 sm:shrink justify-start gap-2.5 rounded-lg border border-transparent px-3 py-2.5 text-left transition-colors hover:bg-accent/40 data-[state=active]:border-primary/40 data-[state=active]:bg-primary/10 data-[state=active]:text-foreground data-[state=active]:shadow-none"
              >
                <Icone className="h-4 w-4 shrink-0 text-primary" />
                <span className="min-w-0">
                  <span className="block text-xs sm:text-sm font-semibold leading-tight truncate">{titulo}</span>
                  <span className="hidden md:block truncate text-[11px] font-normal text-muted-foreground mt-0.5">{resumo}</span>
                </span>
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="px-2.5 py-1.5 rounded-lg bg-background/50 border border-border/60 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="truncate">
              <strong className="font-medium text-foreground">{ativo.titulo}:</strong> {ativo.dica}
            </span>
          </div>
        </div>

        {MODOS.map(({ id, titulo, descricao, largura, cabecalhoProprio }) => (
          <TabsContent
            key={id}
            value={id}
            // O HyperFrames é uma página inteira; sem zerar a margem dele o
            // estúdio ganharia um segundo recuo dentro desta aba.
            className={`mt-0 ${id === "automatic" ? "[&>div>div]:max-w-none [&>div>div]:p-0" : ""}`}
          >
            <div className={`mx-auto w-full space-y-4 ${largura}`}>
              {!cabecalhoProprio && (
                <div className="rounded-xl border border-border bg-card/60 px-4 py-3">
                  <h2 className="text-base sm:text-lg font-semibold text-foreground">{titulo}</h2>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">{descricao}</p>
                </div>
              )}
              <Suspense fallback={<ModeFallback />}>{conteudo[id]}</Suspense>
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
