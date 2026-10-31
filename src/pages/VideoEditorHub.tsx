import { lazy, Suspense, useState } from "react";
import { Clapperboard, Compass, Loader2, Repeat2, Scissors } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VideoStudioOnboarding } from "@/components/video-editor/VideoStudioOnboarding";

const VideoEditorPro = lazy(() => import("@/pages/VideoEditorPro"));
const RemixVideo = lazy(() => import("@/pages/RemixVideo"));
const VideoUseStudioPanel = lazy(() => import("@/components/video-editor/VideoUseStudioPanel"));

type EditorMode = "edit" | "remix" | "video-use";

function normalizeMode(value: string | null): EditorMode {
  if (value === "remix") return "remix";
  if (value === "video-use") return "video-use";
  return "edit";
}

function ModeFallback() {
  return (
    <div className="flex min-h-64 items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

export default function VideoEditorHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = normalizeMode(searchParams.get("mode"));
  const [onboardingOpen, setOnboardingOpen] = useState(false);

  const changeMode = (next: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("mode", normalizeMode(next));
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Clapperboard className="w-6 h-6 text-primary" />
            Editor de Vídeo & Motor Video-Use IA
          </h1>
          <p className="text-muted-foreground text-sm">
            Monte na timeline, remixe para republicar ou edite por transcrição e linguagem natural com o motor open-source Video-Use.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setOnboardingOpen((prev) => !prev)}
          className="px-3.5 py-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs font-semibold text-cyan-300 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Compass className="w-4 h-4 text-cyan-400" />
          <span>{onboardingOpen ? "Ocultar Guia Passo a Passo" : "Guia Passo a Passo (Tour CapCut)"}</span>
        </button>
      </div>

      <VideoStudioOnboarding
        open={onboardingOpen}
        onOpenChange={setOnboardingOpen}
      />

      <Tabs value={mode} onValueChange={changeMode} className="space-y-5">
        <TabsList className="grid h-auto w-full max-w-3xl grid-cols-1 sm:grid-cols-3 gap-2 bg-transparent p-0">
          <TabsTrigger
            value="edit"
            className="h-auto gap-2 rounded-xl border border-border bg-card px-4 py-3 data-[state=active]:border-primary data-[state=active]:bg-primary/10"
          >
            <Clapperboard className="h-4 w-4" />
            Montar e editar
          </TabsTrigger>
          <TabsTrigger
            value="video-use"
            className="h-auto gap-2 rounded-xl border border-cyan-500/40 bg-card px-4 py-3 data-[state=active]:border-cyan-400 data-[state=active]:bg-cyan-500/15"
          >
            <Scissors className="h-4 w-4 text-cyan-400" />
            Video-Use IA (GitHub)
          </TabsTrigger>
          <TabsTrigger
            value="remix"
            className="h-auto gap-2 rounded-xl border border-border bg-card px-4 py-3 data-[state=active]:border-primary data-[state=active]:bg-primary/10"
          >
            <Repeat2 className="h-4 w-4" />
            Remixar e republicar
          </TabsTrigger>
        </TabsList>

        <TabsContent value="edit" className="mt-0 [&>div]:max-w-none [&>div]:p-0">
          <Suspense fallback={<ModeFallback />}>
            <VideoEditorPro />
          </Suspense>
        </TabsContent>
        <TabsContent value="video-use" className="mt-0 [&>div]:max-w-none [&>div]:p-0">
          <Suspense fallback={<ModeFallback />}>
            <VideoUseStudioPanel />
          </Suspense>
        </TabsContent>
        <TabsContent value="remix" className="mt-0 [&>div]:max-w-none [&>div]:p-0">
          <Suspense fallback={<ModeFallback />}>
            <RemixVideo />
          </Suspense>
        </TabsContent>
      </Tabs>
    </div>
  );
}

