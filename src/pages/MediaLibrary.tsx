import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Images, Loader2, RefreshCw, Trash2, Search, Download, Copy, Send,
  Film, Music, ImageIcon, CheckSquare, Square, X, ImageOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { listMedia, deleteMedia, type MediaItem, type MediaKind } from "@/services/mediaLibraryService";

/**
 * Acervo de tudo que o aplicativo gerou ou recebeu.
 *
 * Antes disso, uma imagem existia só enquanto a tela de Criar Post estivesse
 * aberta: recarregar a página descartava o trabalho, e a cota gasta para gerá-la
 * ia junto. Aqui ela fica, dá para reaproveitar num post novo e dá para apagar
 * o que não serve mais.
 */

type Filter = "all" | MediaKind;

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Tudo" },
  { id: "image", label: "Imagens" },
  { id: "video", label: "Vídeos" },
  { id: "audio", label: "Áudios" },
];

const KIND_ICON: Record<MediaKind, typeof ImageIcon> = {
  image: ImageIcon,
  video: Film,
  audio: Music,
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}

export default function MediaLibrary() {
  const navigate = useNavigate();
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  // Apagar é irreversível: o segundo clique confirma, e o alvo fica explícito
  // no botão para ninguém apagar 40 itens achando que apagou um.
  const [confirming, setConfirming] = useState(false);
  // Itens cujo arquivo não abre mais. Acontece de verdade: a biblioteca guarda
  // o endereço, e o serviço que hospedou a mídia pode apagá-la. Sem tratar, o
  // texto alternativo vaza do card e desmonta a grade.
  const [broken, setBroken] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await listMedia());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao carregar a biblioteca");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) => {
      if (filter !== "all" && i.kind !== filter) return false;
      if (!q) return true;
      return `${i.title || ""} ${i.source || ""}`.toLowerCase().includes(q);
    });
  }, [items, filter, query]);

  const toggle = (id: string) => {
    setConfirming(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const clearSelection = () => {
    setSelected(new Set());
    setConfirming(false);
  };

  const selectAllVisible = () => {
    setConfirming(false);
    setSelected(new Set(visible.map((i) => i.id)));
  };

  const handleDelete = async () => {
    if (selected.size === 0) return;
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setDeleting(true);
    try {
      const remaining = await deleteMedia([...selected]);
      setItems(remaining);
      toast.success(`${selected.size} item(ns) apagado(s)`);
      clearSelection();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao apagar");
    } finally {
      setDeleting(false);
    }
  };

  const markBroken = (id: string) =>
    setBroken((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado");
    } catch {
      toast.error("Não consegui copiar o link");
    }
  };

  const openInCompose = (item: MediaItem) => {
    // A tela de Criar Post já sabe receber mídia pronta por este estado — é o
    // mesmo caminho usado pela Central de Scraping.
    navigate("/compose", { state: { scrapedContent: item.title || " ", scrapedImages: [item.url] } });
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Images className="w-6 h-6 text-primary" />
            Biblioteca de Mídia
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Tudo que você gerou ou enviou fica aqui para reaproveitar.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
          Atualizar
        </Button>
      </div>

      <div className="glass rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          {FILTERS.map((f) => {
            const count = f.id === "all" ? items.length : items.filter((i) => i.kind === f.id).length;
            return (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-medium transition-all",
                  filter === f.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-accent/30 text-muted-foreground hover:text-foreground"
                )}
              >
                {f.label} ({count})
              </button>
            );
          })}
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por título ou origem"
              className="pl-8 h-9 bg-accent/30 border-border text-sm"
            />
          </div>
        </div>

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border">
            <span className="text-xs text-muted-foreground mt-2">
              {selected.size} selecionado(s)
            </span>
            <div className="flex gap-2 mt-2 ml-auto">
              <Button variant="ghost" size="sm" className="text-xs" onClick={clearSelection}>
                <X className="w-3 h-3 mr-1" /> Limpar
              </Button>
              <Button variant="outline" size="sm" className="text-xs" onClick={selectAllVisible}>
                <CheckSquare className="w-3 h-3 mr-1" /> Selecionar visíveis
              </Button>
              <Button
                variant={confirming ? "destructive" : "outline"}
                size="sm"
                className="text-xs"
                onClick={handleDelete}
                disabled={deleting}
              >
                {deleting ? (
                  <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Apagando...</>
                ) : confirming ? (
                  <><Trash2 className="w-3 h-3 mr-1" /> Confirmar: apagar {selected.size}</>
                ) : (
                  <><Trash2 className="w-3 h-3 mr-1" /> Apagar</>
                )}
              </Button>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" /> Carregando...
        </div>
      ) : visible.length === 0 ? (
        <div className="glass rounded-xl p-10 text-center">
          <Images className="w-10 h-10 text-muted-foreground mx-auto mb-3 opacity-50" />
          <p className="text-sm text-muted-foreground">
            {items.length === 0
              ? "A biblioteca está vazia. Gere uma imagem, um vídeo ou um carrossel — a partir de agora tudo é guardado aqui automaticamente."
              : "Nenhum item bate com esse filtro."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {visible.map((item) => {
            const Icon = KIND_ICON[item.kind];
            const isSelected = selected.has(item.id);
            return (
              <div
                key={item.id}
                className={cn(
                  "group relative rounded-xl overflow-hidden border-2 bg-accent/10 transition-all",
                  isSelected ? "border-primary ring-2 ring-primary/30" : "border-border"
                )}
              >
                <button
                  onClick={() => toggle(item.id)}
                  className="absolute top-2 left-2 z-10 p-1 rounded bg-background/80 backdrop-blur"
                  aria-label={isSelected ? "Desmarcar" : "Selecionar"}
                >
                  {isSelected ? (
                    <CheckSquare className="w-4 h-4 text-primary" />
                  ) : (
                    <Square className="w-4 h-4 text-muted-foreground" />
                  )}
                </button>

                <div className="aspect-square bg-black/30 flex items-center justify-center overflow-hidden">
                  {broken.has(item.id) ? (
                    <div className="flex flex-col items-center gap-1.5 px-2 text-center">
                      <ImageOff className="w-7 h-7 text-muted-foreground" />
                      <span className="text-[10px] text-muted-foreground leading-tight">
                        Arquivo indisponível na origem
                      </span>
                    </div>
                  ) : item.kind === "image" ? (
                    <img
                      src={item.url}
                      alt=""
                      loading="lazy"
                      onError={() => markBroken(item.id)}
                      className="w-full h-full object-cover"
                    />
                  ) : item.kind === "video" ? (
                    <video
                      src={item.url}
                      className="w-full h-full object-cover"
                      muted
                      playsInline
                      preload="metadata"
                      onError={() => markBroken(item.id)}
                    />
                  ) : (
                    <Music className="w-10 h-10 text-muted-foreground" />
                  )}
                </div>

                <div className="p-2.5 space-y-1.5">
                  <p className="text-xs font-medium text-foreground line-clamp-2 min-h-[2rem]">
                    {item.title || "Sem título"}
                  </p>
                  <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                    <Icon className="w-3 h-3 shrink-0" />
                    <span className="truncate">{item.source || item.kind}</span>
                    <span className="ml-auto shrink-0">{formatDate(item.createdAt)}</span>
                  </div>
                  <div className="flex gap-1 pt-1">
                    <button
                      onClick={() => openInCompose(item)}
                      className="flex-1 text-[10px] py-1.5 rounded bg-primary/15 text-primary hover:bg-primary/25 transition flex items-center justify-center gap-1"
                      title="Usar num post novo"
                    >
                      <Send className="w-3 h-3" /> Usar
                    </button>
                    <button
                      onClick={() => copyUrl(item.url)}
                      className="p-1.5 rounded bg-accent/40 hover:bg-accent text-muted-foreground transition"
                      title="Copiar link"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1.5 rounded bg-accent/40 hover:bg-accent text-muted-foreground transition"
                      title="Abrir / baixar"
                    >
                      <Download className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        A biblioteca guarda o <strong>endereço</strong> de cada peça, não uma cópia do arquivo. Se o
        serviço que hospedou a mídia apagá-la, o item aqui deixa de abrir — por isso cada card mostra a
        origem. Baixe o que for importante.
      </p>
    </div>
  );
}
