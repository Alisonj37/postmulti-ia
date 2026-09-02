import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Images, Loader2, RefreshCw, Trash2, Search, Download, Copy, Send,
  Film, Music, ImageIcon, CheckSquare, Square, X, ImageOff, HardDrive, CloudOff, ShieldCheck, Crop,
  Upload, Pencil, Check, FolderOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  listMedia,
  deleteMedia,
  copyToStorage,
  saveMedia,
  renameMedia,
  moveMedia,
  bestUrl,
  withoutCopy,
  type MediaItem,
  type MediaKind,
} from "@/services/mediaLibraryService";
import { suggestFileName, TITLE_MAX, FOLDER_MAX, listFolders } from "../../cf-shared/mediaLibrary";
import { formatBytes } from "../../cf-shared/mediaStore";
import { reformatImage, SMART_CROP_FORMATS } from "@/services/smartCropService";
import { uploadMedia } from "@/services/cloudinaryService";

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
  // "" = todas as pastas. Fica lembrado entre uploads: quem está carregando
  // vários vídeos do mesmo projeto ("Frutas em Cena") não quer redigitar o
  // nome da pasta a cada arquivo.
  const [folderFilter, setFolderFilter] = useState("");
  const [uploadFolder, setUploadFolder] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  // Apagar é irreversível: o segundo clique confirma, e o alvo fica explícito
  // no botão para ninguém apagar 40 itens achando que apagou um.
  const [confirming, setConfirming] = useState(false);
  // Itens cujo arquivo não abre mais. Acontece de verdade: a biblioteca guarda
  // o endereço, e o serviço que hospedou a mídia pode apagá-la. Sem tratar, o
  // texto alternativo vaza do card e desmonta a grade.
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [storageReady, setStorageReady] = useState(true);
  const [copying, setCopying] = useState(false);
  // O diálogo de formatos guarda o item alvo e quais formatos ficam marcados —
  // um clique só gerando os 5 de uma vez surpreendia quem só queria um ou dois.
  const [reformatTarget, setReformatTarget] = useState<MediaItem | null>(null);
  const [reformatFormats, setReformatFormats] = useState<Set<string>>(new Set(Object.keys(SMART_CROP_FORMATS)));
  const [reformatBusy, setReformatBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const uploadRef = useRef<HTMLInputElement>(null);
  const audioUploadRef = useRef<HTMLInputElement>(null);
  // Renomear é inline: o card vira um campo de texto no lugar do próprio
  // título, para ficar claro qual item está sendo editado.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [savingTitle, setSavingTitle] = useState(false);
  // Mesma lógica do título, num campo separado — mover de pasta é uma ação
  // diferente de renomear, então tem seu próprio estado de edição inline.
  const [movingId, setMovingId] = useState<string | null>(null);
  const [movingFolder, setMovingFolder] = useState("");
  const [savingFolder, setSavingFolder] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const state = await listMedia();
      setItems(state.items);
      setStorageReady(state.storageReady);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao carregar a biblioteca");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const folders = useMemo(() => listFolders(items), [items]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) => {
      if (filter !== "all" && i.kind !== filter) return false;
      if (folderFilter === "__none__" && i.folder) return false;
      if (folderFilter && folderFilter !== "__none__" && i.folder !== folderFilter) return false;
      if (!q) return true;
      return `${i.title || ""} ${i.source || ""}`.toLowerCase().includes(q);
    });
  }, [items, filter, query, folderFilter]);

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

  const handleCopy = async (ids: string[]) => {
    if (ids.length === 0) return;
    setCopying(true);
    try {
      const r = await copyToStorage(ids);
      setItems(r.items);
      // O servidor copia um número limitado por chamada; dizer quantos ficaram
      // evita a impressão de que o botão não fez nada.
      const parts = [`${r.copied} cópia(s) guardada(s)`];
      if (r.pending > 0) parts.push(`${r.pending} na fila — clique de novo`);
      if (r.errors.length > 0) parts.push(`${r.errors.length} falhou/falharam`);
      toast.success(parts.join(" · "));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar as cópias");
    } finally {
      setCopying(false);
    }
  };

  const openReformatDialog = (item: MediaItem) => {
    setReformatTarget(item);
    setReformatFormats(new Set(Object.keys(SMART_CROP_FORMATS)));
  };

  const toggleReformatFormat = (id: string) =>
    setReformatFormats((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleReformat = async () => {
    if (!reformatTarget) return;
    if (reformatFormats.size === 0) {
      toast.error("Escolha ao menos um formato");
      return;
    }
    setReformatBusy(true);
    try {
      const images = await reformatImage(bestUrl(reformatTarget), [...reformatFormats]);
      const saved = await saveMedia(
        images.map((img) => ({
          url: img.url,
          kind: "image",
          title: `${reformatTarget.title || "Imagem"} — ${img.label}`,
          source: "reformat_image",
          folder: reformatTarget.folder,
          width: img.width,
          height: img.height,
        }))
      );
      setItems(saved);
      toast.success(`${images.length} formato(s) adicionado(s) à biblioteca — recorte com IA (g_auto).`);
      setReformatTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao reformatar a imagem", { duration: 9000 });
    } finally {
      setReformatBusy(false);
    }
  };

  /** Tipo pelo MIME do próprio arquivo — mais confiável que adivinhar pela URL do CDN. */
  const kindOfFile = (file: File): MediaKind => {
    if (file.type.startsWith("video/")) return "video";
    if (file.type.startsWith("audio/")) return "audio";
    return "image";
  };

  const handleUploadFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setUploading(list.length);
    let ok = 0;
    const failures: string[] = [];
    try {
      for (const file of list) {
        try {
          const uploaded = await uploadMedia(file);
          // O nome do arquivo já é o rótulo que a pessoa reconhece — nasce como
          // título em vez de mais um "Sem título" na grade.
          const saved = await saveMedia([
            {
              url: uploaded.originalUrl,
              kind: kindOfFile(file),
              title: file.name.replace(/\.[^.]+$/, "").slice(0, TITLE_MAX),
              source: "upload",
              folder: uploadFolder.trim() || undefined,
            },
          ]);
          setItems(saved);
          ok++;
        } catch (err) {
          failures.push(`${file.name}: ${err instanceof Error ? err.message : "falhou"}`);
        }
        setUploading((n) => n - 1);
      }
      if (ok > 0) toast.success(`${ok} arquivo(s) enviado(s) para a biblioteca`);
      // Um arquivo que falhou não pode sumir em silêncio no meio de um lote.
      if (failures.length > 0) toast.error(failures.join(" · "), { duration: 12000 });
    } finally {
      setUploading(0);
    }
  };

  /**
   * Salva de verdade no aparelho.
   *
   * O link direto abria a mídia numa aba — no celular isso mostra o vídeo em
   * tela cheia em vez de guardá-lo. Buscar os bytes e entregá-los por um
   * blob: local é o que faz o navegador tratar como download, com o nome certo.
   * Quando o CORS da origem barra a leitura (acontece com alguns geradores),
   * volta a abrir a aba, que é o comportamento antigo — pior, mas nunca nada.
   */
  const handleDownload = async (item: MediaItem) => {
    const url = bestUrl(item);
    const name = suggestFileName(item);
    setDownloadingId(item.id);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
      toast.success(`Baixado como ${name}`);
    } catch {
      window.open(url, "_blank", "noopener");
      toast.info("A origem não deixou baixar direto — abri numa aba nova para você salvar por lá.", {
        duration: 9000,
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const startRename = (item: MediaItem) => {
    setEditingId(item.id);
    setEditingTitle(item.title || "");
  };

  const commitRename = async () => {
    if (!editingId) return;
    const target = items.find((i) => i.id === editingId);
    // Sem mudança não há por que gravar no KV.
    if (!target || (target.title || "") === editingTitle.trim()) {
      setEditingId(null);
      return;
    }
    setSavingTitle(true);
    try {
      setItems(await renameMedia(editingId, editingTitle));
      toast.success("Título salvo");
      setEditingId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao renomear");
    } finally {
      setSavingTitle(false);
    }
  };

  const startMove = (item: MediaItem) => {
    setMovingId(item.id);
    setMovingFolder(item.folder || "");
  };

  const commitMove = async () => {
    if (!movingId) return;
    const target = items.find((i) => i.id === movingId);
    if (!target || (target.folder || "") === movingFolder.trim()) {
      setMovingId(null);
      return;
    }
    setSavingFolder(true);
    try {
      setItems(await moveMedia(movingId, movingFolder));
      toast.success("Pasta atualizada");
      setMovingId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao mover");
    } finally {
      setSavingFolder(false);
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
    // Vai a cópia permanente quando existe: é ela que continua no ar depois que
    // o link temporário do gerador expirar.
    navigate("/compose", { state: { scrapedContent: item.title || " ", scrapedImages: [bestUrl(item)] } });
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
        <div className="flex flex-wrap gap-2 items-center">
        <div className="relative">
          <FolderOpen className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={uploadFolder}
            onChange={(e) => setUploadFolder(e.target.value.slice(0, FOLDER_MAX))}
            placeholder="Pasta (opcional)"
            title="Nome do projeto/pasta para os próximos arquivos enviados — ex.: Frutas em Cena"
            className="pl-7 h-9 w-40 bg-accent/30 border-border text-xs"
          />
        </div>
        <Button size="sm" onClick={() => uploadRef.current?.click()} disabled={uploading > 0} className="gap-2">
          {uploading > 0 ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          {uploading > 0 ? `Enviando (${uploading})...` : "Enviar do dispositivo"}
        </Button>
        {/* POR QUE SÃO DOIS INPUTS, E NÃO UM COM OS TRÊS TIPOS:
            no celular, o `accept` é o que decide qual app o sistema abre.
            Com "image/*,video/*" o Android e o iOS entregam a GALERIA, que é
            onde estão as fotos e os vídeos da pessoa. Basta acrescentar
            "audio/*" à mesma lista para nenhum app conseguir atender ao
            pedido inteiro, e aí os dois caem no navegador de arquivos — que
            era exatamente o incômodo. Áudio é o caso raro aqui (narração
            pronta), então ele ganha o próprio botão em vez de estragar o
            caminho comum. */}
        <input
          ref={uploadRef}
          type="file"
          accept="image/*,video/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) handleUploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => audioUploadRef.current?.click()}
          disabled={uploading > 0}
          className="gap-2"
          title="Enviar um áudio (abre os arquivos do aparelho, não a galeria)"
        >
          <Music className="w-4 h-4" />
          Áudio
        </Button>
        <input
          ref={audioUploadRef}
          type="file"
          accept="audio/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) handleUploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
        {storageReady && withoutCopy(items).length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleCopy(withoutCopy(items).map((i) => i.id))}
            disabled={copying}
          >
            {copying ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <HardDrive className="w-4 h-4 mr-2" />}
            Guardar cópias ({withoutCopy(items).length})
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
          Atualizar
        </Button>
        </div>
      </div>

      {!storageReady && (
        <div className="glass rounded-xl p-4 flex items-start gap-3">
          <CloudOff className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-xs text-muted-foreground leading-relaxed">
            <strong className="text-foreground">Guardando só os links.</strong> Para o aplicativo manter
            uma cópia própria de cada arquivo, crie um bucket R2 na Cloudflare e ligue-o a este projeto
            com o nome <code>PMIA_MEDIA</code> (Settings → Functions → R2 bucket bindings). Enquanto isso,
            um item deixa de abrir se o serviço de origem apagar o arquivo.
          </p>
        </div>
      )}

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
          {folders.length > 0 && (
            <select
              value={folderFilter}
              onChange={(e) => setFolderFilter(e.target.value)}
              className="h-8 px-2.5 rounded-lg text-xs font-medium bg-accent/30 text-muted-foreground border-0 focus:outline-none focus:ring-1 focus:ring-primary"
              title="Filtrar por pasta/projeto"
            >
              <option value="">Todas as pastas</option>
              <option value="__none__">Sem pasta</option>
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          )}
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
                      src={bestUrl(item)}
                      alt=""
                      loading="lazy"
                      onError={() => markBroken(item.id)}
                      className="w-full h-full object-cover"
                    />
                  ) : item.kind === "video" ? (
                    <video
                      src={bestUrl(item)}
                      poster={item.thumbnailUrl}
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
                  {editingId === item.id ? (
                    <div className="flex items-center gap-1 min-h-[2rem]">
                      <Input
                        autoFocus
                        value={editingTitle}
                        maxLength={TITLE_MAX}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename();
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        placeholder="Nome do arquivo"
                        className="h-7 text-xs bg-background/60 border-border px-1.5"
                      />
                      <button
                        onClick={commitRename}
                        disabled={savingTitle}
                        className="p-1 rounded bg-primary/20 text-primary hover:bg-primary/30 transition shrink-0"
                        title="Salvar título"
                      >
                        {savingTitle ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => startRename(item)}
                      className="group/title w-full text-left flex items-start gap-1 min-h-[2rem]"
                      title="Clique para dar um nome a este arquivo"
                    >
                      <span
                        className={cn(
                          "text-xs font-medium line-clamp-2 flex-1",
                          item.title ? "text-foreground" : "text-muted-foreground italic"
                        )}
                      >
                        {item.title || "Sem título"}
                      </span>
                      <Pencil className="w-3 h-3 mt-0.5 shrink-0 text-muted-foreground opacity-0 group-hover/title:opacity-100 group-hover:opacity-60 transition" />
                    </button>
                  )}
                  <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                    <Icon className="w-3 h-3 shrink-0" />
                    <span className="truncate">{item.source || item.kind}</span>
                    <span className="ml-auto shrink-0">{formatDate(item.createdAt)}</span>
                  </div>
                  {movingId === item.id ? (
                    <div className="flex items-center gap-1">
                      <Input
                        autoFocus
                        value={movingFolder}
                        maxLength={FOLDER_MAX}
                        onChange={(e) => setMovingFolder(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitMove();
                          if (e.key === "Escape") setMovingId(null);
                        }}
                        placeholder="Nome da pasta"
                        className="h-6 text-[10px] bg-background/60 border-border px-1.5"
                      />
                      <button
                        onClick={commitMove}
                        disabled={savingFolder}
                        className="p-1 rounded bg-primary/20 text-primary hover:bg-primary/30 transition shrink-0"
                        title="Salvar pasta"
                      >
                        {savingFolder ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => startMove(item)}
                      className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition"
                      title="Clique para mudar a pasta/projeto"
                    >
                      <FolderOpen className="w-3 h-3 shrink-0" />
                      <span className={cn("truncate", !item.folder && "italic")}>{item.folder || "Sem pasta"}</span>
                    </button>
                  )}
                  <div className="flex items-center gap-1.5 text-[10px]">
                    {item.storedUrl ? (
                      <span className="flex items-center gap-1 text-emerald-500" title="Cópia guardada no seu armazenamento">
                        <ShieldCheck className="w-3 h-3" /> Cópia guardada
                        {item.bytes ? <span className="text-muted-foreground">· {formatBytes(item.bytes)}</span> : null}
                      </span>
                    ) : storageReady ? (
                      <button
                        onClick={() => handleCopy([item.id])}
                        disabled={copying}
                        className="flex items-center gap-1 text-amber-500 hover:underline"
                        title="Baixar e guardar uma cópia própria deste arquivo"
                      >
                        <HardDrive className="w-3 h-3" /> Guardar cópia
                      </button>
                    ) : (
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <CloudOff className="w-3 h-3" /> Só o link
                      </span>
                    )}
                  </div>
                  <div className="flex gap-1 pt-1">
                    <button
                      onClick={() => openInCompose(item)}
                      className="flex-1 text-[10px] py-1.5 rounded bg-primary/15 text-primary hover:bg-primary/25 transition flex items-center justify-center gap-1"
                      title="Usar num post novo"
                    >
                      <Send className="w-3 h-3" /> Usar
                    </button>
                    {item.kind === "image" && (
                      <button
                        onClick={() => openReformatDialog(item)}
                        className="p-1.5 rounded bg-accent/40 hover:bg-accent text-muted-foreground transition"
                        title="Adaptar pra cada formato de rede (recorte com IA)"
                      >
                        <Crop className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      onClick={() => copyUrl(bestUrl(item))}
                      className="p-1.5 rounded bg-accent/40 hover:bg-accent text-muted-foreground transition"
                      title="Copiar link"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => handleDownload(item)}
                      disabled={downloadingId === item.id}
                      className="p-1.5 rounded bg-accent/40 hover:bg-accent text-muted-foreground transition"
                      title="Baixar para o dispositivo"
                    >
                      {downloadingId === item.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Com o armazenamento ligado, cada peça ganha uma <strong>cópia própria</strong> que continua no ar
        mesmo depois de o link do gerador expirar — é essa cópia que o botão "Usar" leva para o post.
        Itens marcados como "Só o link" dependem do serviço de origem.
      </p>

      <Dialog open={!!reformatTarget} onOpenChange={(open) => !open && !reformatBusy && setReformatTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adaptar pra cada formato</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground -mt-2">
            Recorte com IA (g_auto) — a Cloudinary escolhe o que fica no quadro em vez de cortar sempre do centro. Escolha os formatos que quer gerar.
          </p>
          <div className="space-y-2 py-2">
            {Object.entries(SMART_CROP_FORMATS).map(([id, format]) => (
              <label key={id} className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
                <Checkbox checked={reformatFormats.has(id)} onCheckedChange={() => toggleReformatFormat(id)} />
                {format.label}
                <span className="text-xs text-muted-foreground ml-auto">{format.width}×{format.height}</span>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReformatTarget(null)} disabled={reformatBusy}>
              Cancelar
            </Button>
            <Button onClick={handleReformat} disabled={reformatBusy || reformatFormats.size === 0} className="gap-2">
              {reformatBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crop className="w-4 h-4" />}
              Gerar {reformatFormats.size > 0 ? `(${reformatFormats.size})` : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
