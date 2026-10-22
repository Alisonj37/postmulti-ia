import { lazy, Suspense } from "react";
import { Clapperboard, Film, Loader2, MessageSquareText, Sparkles } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIdioma } from "@/contexts/IdiomaContext";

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
    <div className="flex min-h-64 items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

export default function VideoStudio() {
  const { t } = useIdioma();
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = normalizeMode(searchParams.get("mode"));

  const changeMode = (next: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("mode", normalizeMode(next));
    setSearchParams(params, { replace: true });
  };

  /**
   * Os quatro modos, descritos UMA vez.
   *
   * Antes o título de cada modo aparecia duas vezes no arquivo — na aba e no
   * cabeçalho do conteúdo — e as duas cópias já tinham divergido.
   *
   * `largura` existe porque os modos não têm a mesma forma: o HyperFrames é um
   * estúdio de duas colunas e usa a tela toda, enquanto os outros são
   * formulários, que ficam ilegíveis esticados.
   *
   * `cabecalhoProprio` marca o HyperFrames, que traz o próprio cabeçalho dentro
   * da coluna de edição; repetir um aqui daria dois títulos na mesma tela.
   *
   * `resumo` e `descricao` são textos diferentes porque têm espaço diferente: o
   * resumo divide uma linha com o ícone dentro da aba e trunca se crescer, e a
   * descrição ocupa a largura toda embaixo do título da seção.
   */
  const MODOS = [
    {
      id: "editor" as const,
      titulo: "Editor CapCut Pro",
      resumo: "Timeline, cortes e legendas",
      descricao: "",
      Icone: Clapperboard,
      largura: "max-w-none",
      cabecalhoProprio: true,
    },
    {
      id: "automatic" as const,
      titulo: t("videoStudio.automatico"),
      resumo: t("videoStudio.automaticoResumo"),
      descricao: "",
      Icone: Sparkles,
      largura: "max-w-none",
      cabecalhoProprio: true,
    },
    {
      id: "series" as const,
      titulo: t("videoStudio.series"),
      resumo: t("videoStudio.seriesResumo"),
      descricao: t("videoStudio.seriesDescricao"),
      Icone: Film,
      largura: "max-w-5xl",
      cabecalhoProprio: false,
    },
    {
      id: "ai" as const,
      titulo: t("videoStudio.cena"),
      resumo: t("videoStudio.veo"),
      descricao: t("videoStudio.cenaDescricao"),
      Icone: Film,
      largura: "max-w-4xl",
      cabecalhoProprio: false,
    },
    {
      id: "talking" as const,
      titulo: t("videoStudio.falando"),
      resumo: t("videoStudio.lipsync"),
      descricao: t("videoStudio.falandoDescricao"),
      Icone: MessageSquareText,
      largura: "max-w-4xl",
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

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Film className="w-6 h-6 text-primary" />
          {t("videoStudio.titulo")}
        </h1>
        <p className="text-muted-foreground text-sm">
          {t("videoStudio.subtitulo")}
        </p>
      </div>

      <Tabs value={mode} onValueChange={changeMode} className="space-y-5">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-2 bg-transparent p-0 sm:grid-cols-3 xl:grid-cols-5">
          {MODOS.map(({ id, titulo, resumo, Icone }) => (
            <TabsTrigger
              key={id}
              value={id}
              className="h-auto justify-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left data-[state=active]:border-primary data-[state=active]:bg-primary/10"
            >
              <Icone className="h-5 w-5 shrink-0" />
              <span className="min-w-0">
                <span className="block font-semibold leading-tight">{titulo}</span>
                <span className="block truncate text-xs font-normal text-muted-foreground">{resumo}</span>
              </span>
            </TabsTrigger>
          ))}
        </TabsList>

        {MODOS.map(({ id, titulo, descricao, largura, cabecalhoProprio }) => (
          <TabsContent
            key={id}
            value={id}
            // O HyperFrames é uma página inteira; sem zerar a margem dele o
            // estúdio ganharia um segundo recuo dentro desta aba.
            className={`mt-0 ${id === "automatic" ? "[&>div>div]:max-w-none [&>div>div]:p-0" : ""}`}
          >
            <div className={`mx-auto w-full space-y-5 ${largura}`}>
              {!cabecalhoProprio && (
                <div>
                  <h2 className="text-xl font-semibold text-foreground">{titulo}</h2>
                  <p className="text-sm text-muted-foreground">{descricao}</p>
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
