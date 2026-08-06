import { useState } from "react";
import { Sparkles, ImagePlus, Images, Loader2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { generateContent } from "@/services/aiService";
import {
  edgeErrorMessage,
  fetchApiKeysForEdge,
  invokeEdgeFunction,
  type GenerateImageResponse,
} from "@/services/edgeFunctionDebug";
import { listMedia, rememberMedia, bestUrl, type MediaItem } from "@/services/mediaLibraryService";
import SocialCardDialog from "@/components/SocialCardDialog";

/**
 * Barra de criação com IA para telas que só tinham upload de arquivo.
 *
 * A página Publicar Direto nasceu enxuta: escrever, anexar, publicar. Só que
 * é justamente nela que ficam as contas conectadas de verdade — e quem estava
 * ali precisava sair para outra tela só para gerar o texto ou a imagem, e
 * voltar com o link na mão. As mesmas ferramentas passam a estar onde a
 * publicação acontece.
 */

interface Props {
  /** Texto atual do post — vira base do prompt da imagem. */
  content: string;
  /** Recebe o texto gerado. */
  onText: (text: string) => void;
  /** Recebe a mídia escolhida ou gerada. */
  onMedia: (url: string, kind: "image" | "video") => void;
  /** Modelo de texto a usar. */
  modelId?: string;
  /** Plataforma de referência para o tom do texto. */
  platform?: string;
}

export default function AiMediaToolbar({
  content,
  onText,
  onMedia,
  modelId = "gpt-5.2",
  platform = "Instagram",
}: Props) {
  const [topic, setTopic] = useState("");
  const [writing, setWriting] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryItems, setLibraryItems] = useState<MediaItem[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);

  const handleWrite = async () => {
    const base = topic.trim() || content.trim();
    if (!base) {
      toast.error("Escreva o tema do post antes de gerar");
      return;
    }
    setWriting(true);
    try {
      const r = await generateContent(base, platform, modelId);
      onText(r.content);
      toast.success("Texto gerado! Revise antes de publicar.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar o texto");
    } finally {
      setWriting(false);
    }
  };

  const handleDraw = async () => {
    const base = content.trim() || topic.trim();
    if (!base) {
      toast.error("Escreva o conteúdo ou o tema — a imagem é gerada a partir dele");
      return;
    }
    setDrawing(true);
    try {
      const apiKeys = await fetchApiKeysForEdge();
      const { data, error } = await invokeEdgeFunction<GenerateImageResponse>("generate-image", {
        prompt: base.slice(0, 500),
        quantity: 1,
        aspectRatio: "1:1",
        // Motor grátis por padrão: aqui o objetivo é ilustrar rápido, e a cota
        // diária da Cloudflare não custa nada ao usuário.
        engine: "workers-ai",
        ...apiKeys,
      });
      if (error) throw new Error(edgeErrorMessage(error, "Erro ao gerar imagem"));
      if (data?.error) throw new Error(data.error);
      const url = data?.imageUrl || data?.imageUrls?.[0];
      if (!url) throw new Error("Nenhuma imagem foi gerada. Tente outro texto.");
      onMedia(url, "image");
      rememberMedia([{ url, kind: "image", title: base.split("\n")[0]?.slice(0, 80), source: "workers-ai" }]);
      toast.success("Imagem gerada! 🎨");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar a imagem");
    } finally {
      setDrawing(false);
    }
  };

  const openLibrary = async () => {
    setLibraryOpen(true);
    setLoadingLibrary(true);
    try {
      const state = await listMedia();
      setLibraryItems(state.items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao carregar a biblioteca");
    } finally {
      setLoadingLibrary(false);
    }
  };

  const pick = (item: MediaItem) => {
    if (item.kind === "audio") {
      toast.error("Áudio não pode ser publicado direto — use como narração de um vídeo.");
      return;
    }
    onMedia(bestUrl(item), item.kind);
    setLibraryOpen(false);
    toast.success("Mídia escolhida da biblioteca");
  };

  return (
    <div className="rounded-xl border border-border bg-accent/10 p-3 space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
        <Sparkles className="w-3.5 h-3.5 text-primary" />
        Criar com IA
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <Input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Tema do post (opcional se já escreveu o texto)"
          className="bg-background/40 border-border text-sm"
        />
        <Button onClick={handleWrite} disabled={writing} variant="outline" size="sm" className="shrink-0">
          {writing ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Sparkles className="w-4 h-4 mr-1.5" />}
          Gerar texto
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button onClick={handleDraw} disabled={drawing} variant="outline" size="sm">
          {drawing ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <ImagePlus className="w-4 h-4 mr-1.5" />}
          Gerar imagem (grátis)
        </Button>

        <SocialCardDialog
          postTitle={content.split("\n")[0]?.slice(0, 90) || topic}
          onCardsGenerated={(urls) => {
            // Só o primeiro formato vira a mídia do post; os outros ficam no
            // diálogo e na biblioteca para baixar.
            if (urls.length > 0) onMedia(urls[0], "image");
          }}
        />

        <Button onClick={openLibrary} variant="outline" size="sm">
          <Images className="w-4 h-4 mr-1.5" />
          Da biblioteca
        </Button>
      </div>

      <p className="text-[11px] text-muted-foreground">
        Envie ou gere várias imagens/vídeos abaixo — o Instagram publica como carrossel e o Facebook e o
        LinkedIn como post de várias fotos. Para o carrossel com design (capa, temas visuais), use{" "}
        <strong>Criar Post</strong>.
      </p>

      <Dialog open={libraryOpen} onOpenChange={setLibraryOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] p-0">
          <DialogHeader className="px-6 pt-6">
            <DialogTitle>Escolher da biblioteca</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[70vh] px-6 pb-6">
            {loadingLibrary ? (
              <div className="flex items-center justify-center py-16 text-muted-foreground">
                <Loader2 className="w-5 h-5 animate-spin mr-2" /> Carregando...
              </div>
            ) : libraryItems.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">
                A biblioteca está vazia. Gere uma imagem para começar.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {libraryItems.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => pick(item)}
                    className={cn(
                      "group relative rounded-lg overflow-hidden border-2 border-border hover:border-primary transition-all",
                      item.kind === "audio" && "opacity-50"
                    )}
                  >
                    <div className="aspect-square bg-black/30 flex items-center justify-center">
                      {item.kind === "video" ? (
                        <video src={bestUrl(item)} className="w-full h-full object-cover" muted preload="metadata" />
                      ) : item.kind === "image" ? (
                        <img src={bestUrl(item)} alt="" loading="lazy" className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-xs text-muted-foreground">áudio</span>
                      )}
                    </div>
                    <p className="p-1.5 text-[10px] text-left text-muted-foreground line-clamp-2">
                      {item.title || item.source || item.kind}
                    </p>
                    <span className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 p-1 rounded bg-primary">
                      <Check className="w-3 h-3 text-primary-foreground" />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
  );
}
