import { Film, MessageSquareText, Sparkles } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import HyperframesStudio from "@/pages/HyperframesStudio";
import KieAiVideoSection from "@/components/KieAiVideoSection";
import KieAiTalkingSection from "@/components/KieAiTalkingSection";

type StudioMode = "automatic" | "ai" | "talking";

function normalizeMode(value: string | null): StudioMode {
  if (value === "ai" || value === "talking") return value;
  return "automatic";
}

export default function VideoStudio() {
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = normalizeMode(searchParams.get("mode"));

  const changeMode = (next: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("mode", normalizeMode(next));
    setSearchParams(params, { replace: true });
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
        <TabsList className="grid h-auto w-full grid-cols-1 gap-2 bg-transparent p-0 sm:grid-cols-3">
          <TabsTrigger
            value="automatic"
            className="h-auto justify-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left data-[state=active]:border-primary data-[state=active]:bg-primary/10"
          >
            <Sparkles className="h-5 w-5 shrink-0" />
            <span>
              <span className="block font-semibold">Vídeo automático</span>
              <span className="block text-xs font-normal text-muted-foreground">Roteiro, cenas, voz e legendas</span>
            </span>
          </TabsTrigger>

          <TabsTrigger
            value="ai"
            className="h-auto justify-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left data-[state=active]:border-primary data-[state=active]:bg-primary/10"
          >
            <Film className="h-5 w-5 shrink-0" />
            <span>
              <span className="block font-semibold">Cena realista com IA</span>
              <span className="block text-xs font-normal text-muted-foreground">Veo, Seedance e fotos de referência</span>
            </span>
          </TabsTrigger>

          <TabsTrigger
            value="talking"
            className="h-auto justify-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left data-[state=active]:border-primary data-[state=active]:bg-primary/10"
          >
            <MessageSquareText className="h-5 w-5 shrink-0" />
            <span>
              <span className="block font-semibold">Foto ou objeto falando</span>
              <span className="block text-xs font-normal text-muted-foreground">Narração e lip-sync com InfiniteTalk</span>
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="automatic" className="mt-0 [&>div]:max-w-none [&>div]:p-0">
          <HyperframesStudio />
        </TabsContent>

        <TabsContent value="ai" className="mt-0">
          <div className="glass mx-auto max-w-4xl rounded-xl p-5 sm:p-6">
            <div className="mb-5">
              <h2 className="text-xl font-semibold text-foreground">Criar cena realista com IA</h2>
              <p className="text-sm text-muted-foreground">
                Gere um clipe curto por prompt e use fotos de referência quando precisar preservar rosto, roupa e personagem.
              </p>
            </div>
            <KieAiVideoSection />
          </div>
        </TabsContent>

        <TabsContent value="talking" className="mt-0">
          <div className="mx-auto max-w-2xl">
            <KieAiTalkingSection />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
