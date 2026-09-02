// Diálogo "escolher da biblioteca", compartilhado por todas as telas que
// precisam de uma mídia já existente.
//
// Nasceu dentro do AiMediaToolbar, servindo só a Publicar Direto. Mas a
// biblioteca é o acervo de tudo que o app já gerou, e sair da tela para
// buscar um arquivo lá é exatamente o atrito que ela deveria eliminar — o
// YouTube Direto e o editor de vídeo precisavam do mesmo diálogo. Em vez de
// copiá-lo três vezes, ele virou este componente.
//
// O filtro por tipo é a parte que não existia: o campo de vídeo do YouTube
// não pode aceitar uma imagem, e mostrar itens que só vão dar erro ao serem
// clicados é pior do que escondê-los. Quando algo é escondido, o rodapé diz
// quantos e por quê — some da lista, não do conhecimento de quem procura.

import { useEffect, useState } from "react";
import { Loader2, Check } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { listMedia, bestUrl, type MediaItem, type MediaKind } from "@/services/mediaLibraryService";

const KIND_LABEL: Record<MediaKind, string> = { image: "imagem", video: "vídeo", audio: "áudio" };

/** Texto do tipo de mídia aceito, para as mensagens da tela ("vídeo", "imagem ou vídeo"). */
function acceptLabel(accept: MediaKind[]): string {
  const names = accept.map((k) => KIND_LABEL[k]);
  if (names.length <= 1) return names[0] || "mídia";
  return `${names.slice(0, -1).join(", ")} ou ${names[names.length - 1]}`;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Chamado com a mídia escolhida — o diálogo se fecha sozinho depois. */
  onPick: (url: string, kind: MediaKind) => void;
  /** Tipos que esta tela sabe usar. O resto do acervo fica de fora. */
  accept?: MediaKind[];
  title?: string;
}

export default function MediaLibraryPicker({
  open,
  onOpenChange,
  onPick,
  accept = ["image", "video"],
  title = "Escolher da biblioteca",
}: Props) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    listMedia()
      .then((state) => {
        if (cancelled) return;
        setItems(state.items);
        setLoaded(true);
      })
      .catch((err) => {
        if (cancelled) return;
        toast.error(err instanceof Error ? err.message : "Erro ao carregar a biblioteca");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const usable = items.filter((i) => accept.includes(i.kind));
  const hidden = items.length - usable.length;

  const pick = (item: MediaItem) => {
    onPick(bestUrl(item), item.kind);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] p-0">
        <DialogHeader className="px-6 pt-6">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <ScrollArea className="max-h-[70vh] px-6 pb-6">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="w-5 h-5 animate-spin mr-2" /> Carregando...
            </div>
          ) : usable.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted-foreground">
              {!loaded
                ? "Não consegui carregar a biblioteca."
                : items.length === 0
                  ? "A biblioteca está vazia. Gere uma imagem ou um vídeo para começar."
                  : `A biblioteca tem ${items.length} item(ns), mas nenhum é ${acceptLabel(accept)}.`}
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {usable.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => pick(item)}
                    className={cn(
                      "group relative rounded-lg overflow-hidden border-2 border-border hover:border-primary transition-all",
                    )}
                  >
                    <div className="aspect-square bg-black/30 flex items-center justify-center">
                      {item.kind === "video" ? (
                        <video src={bestUrl(item)} poster={item.thumbnailUrl} className="w-full h-full object-cover" muted preload="metadata" />
                      ) : (
                        <img src={bestUrl(item)} alt="" loading="lazy" className="w-full h-full object-cover" />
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
              {hidden > 0 && (
                <p className="pt-3 text-[11px] text-muted-foreground">
                  {hidden} item(ns) fora da lista — esta tela só aceita {acceptLabel(accept)}.
                </p>
              )}
            </>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
