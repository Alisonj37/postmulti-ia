import { lazy, Suspense } from "react";
import { Film, Loader2, MessageSquareText, Sparkles } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIdioma } from "@/contexts/IdiomaContext";

const HyperframesStudio = lazy(() => import("@/pages/HyperframesStudio"));
const KieAiVideoSection = lazy(() => import("@/components/KieAiVideoSection"));
const KieAiTalkingSection = lazy(() => import("@/components/KieAiTalkingSection"));
const SeriesStudio = lazy(() => import("@/pages/SeriesStudio"));

type StudioMode = "automatic" | "ai" | "talking" | "series";

function normalizeMode(value: string | null): StudioMode {
  if (value === "ai" || value === "talking" || value === "series") return value;
  return "automatic";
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
      id: "series" as const,
      titulo: "Séries e personagens",
      resumo: "Referências, episódios e cenas",
      descricao: "Cadastre as referências, planeje cada episódio, revise as imagens e anime as cenas. Cada episódio guarda o próprio elenco.",
      Icone: Film,
      largura: "max-w-5xl",
      cabecalhoProprio: false,
    },
    {
      id: "automatic" as const,
      titulo: t("videoStudio.automatico"),
      resumo: "Roteiro, cenas, voz e legendas",
      descricao: "",
      Icone: Sparkles,
      largura: "max-w-none",
      cabecalhoProprio: true,
    },
    {
      id: "ai" as const,
      titulo: "Cena realista com IA",
      resumo: t("videoStudio.veo"),
      descricao: "Gere um clipe curto por prompt e use fotos de referência quando precisar preservar rosto, roupa e personagem.",
      Icone: Film,
      largura: "max-w-4xl",
      cabecalhoProprio: false,
    },
    {
      id: "talking" as const,
      titulo: "Foto ou objeto falando",
      resumo: t("videoStudio.lipsync"),
      descricao: "Dê voz a uma imagem parada, com narração e lip-sync sincronizados.",
      Icone: MessageSquareText,
      largura: "max-w-4xl",
      cabecalhoProprio: false,
    },
  ];

  const conteudo: Record<StudioMode, JSX.Element> = {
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
          Estúdio de Vídeo
        </h1>
        <p className="text-muted-foreground text-sm">
          Escolha o tipo de produção. Roteiro, cenas, narração e arquivos finais permanecem organizados no mesmo lugar.
        </p>
      </div>

      <Tabs value={mode} onValueChange={changeMode} className="space-y-5">
        <TabsList className="grid h-auto w-full grid-cols-1 gap-2 bg-transparent p-0 sm:grid-cols-2 xl:grid-cols-4">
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
