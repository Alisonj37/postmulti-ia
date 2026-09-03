import { Clapperboard, Repeat2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import VideoEditorPro from "@/pages/VideoEditorPro";
import RemixVideo from "@/pages/RemixVideo";

type EditorMode = "edit" | "remix";

function normalizeMode(value: string | null): EditorMode {
  return value === "remix" ? "remix" : "edit";
}

export default function VideoEditorHub() {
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
          <Clapperboard className="w-6 h-6 text-primary" />
          Editor de Vídeo
        </h1>
        <p className="text-muted-foreground text-sm">
          Monte, ajuste ou prepare um vídeo existente para uma nova publicação.
        </p>
      </div>

      <Tabs value={mode} onValueChange={changeMode} className="space-y-5">
        <TabsList className="grid h-auto w-full max-w-2xl grid-cols-2 gap-2 bg-transparent p-0">
          <TabsTrigger
            value="edit"
            className="h-auto gap-2 rounded-xl border border-border bg-card px-4 py-3 data-[state=active]:border-primary data-[state=active]:bg-primary/10"
          >
            <Clapperboard className="h-4 w-4" />
            Montar e editar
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
          <VideoEditorPro />
        </TabsContent>
        <TabsContent value="remix" className="mt-0 [&>div]:max-w-none [&>div]:p-0">
          <RemixVideo />
        </TabsContent>
      </Tabs>
    </div>
  );
}
