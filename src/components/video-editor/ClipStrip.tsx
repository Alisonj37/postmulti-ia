// Pool of clips to join, sitting between the preview and the Timeline in
// VideoEditorPro — the "add multiple videos/images to join, CapCut-style"
// feature the timeline/chip UI never had. clips[0] stays pinned as the
// source video driving trim/scrubber/thumbnails exactly as before this
// component existed; clips[1..] are purely additive and get chained onto
// it as concat_transition operations by buildClipJoinOperations.
//
// Reuses proven patterns rather than inventing new ones: uploadMedia
// (Cloudinary auto-detect video/image) and the multi-file input + link-via
// /api/fetch-video flow both mirror DirectCompose.tsx; drag-to-reorder is
// the same native HTML5 draggable idiom Timeline.tsx already uses for its
// chip row.

import { useEffect, useRef, useState } from "react";
import { Plus, X, GripVertical, Image as ImageIcon, Film, Loader2, Images } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { uploadMedia, toDirectUrl } from "@/services/cloudinaryService";
import { apiFetch } from "@/lib/apiClient";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import type { ClipItem, ClipTransition } from "./ClipItem";

const TRANSITIONS: { value: ClipTransition; label: string }[] = [
  { value: "cut", label: "Corte seco" },
  { value: "fade", label: "Fade" },
  { value: "wipeleft", label: "Wipe ←" },
  { value: "wiperight", label: "Wipe →" },
];

function readVideoDuration(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.src = url;
    v.onloadedmetadata = () => resolve(v.duration);
    v.onerror = () => reject(new Error("Não consegui ler a duração do vídeo"));
  });
}

export function ClipStrip({ clips, onChange }: { clips: ClipItem[]; onChange: (clips: ClipItem[]) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const draggedIndexRef = useRef<number | null>(null);

  // Só monta o item — quem junta à lista é quem chamou. Antes esta função
  // fazia o onChange sozinha, e selecionar 3 arquivos de uma vez guardava só o
  // último: cada volta do laço partia do mesmo `clips` da renderização atual,
  // então um item sobrescrevia o outro.
  const buildClipFromFile = async (file: File): Promise<ClipItem> => {
    const uploaded = await uploadMedia(file);
    const type: "image" | "video" = uploaded.resourceType === "video" ? "video" : "image";
    let durationSec: number | undefined;
    if (type === "video") {
      durationSec = await readVideoDuration(uploaded.originalUrl).catch(() => undefined);
    }
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      url: uploaded.originalUrl,
      type,
      name: file.name,
      durationSec,
    };
  };

  const handleFiles = async (files: FileList | File[]) => {
    setImporting(true);
    const novos: ClipItem[] = [];
    try {
      for (const file of Array.from(files)) novos.push(await buildClipFromFile(file));
      toast.success("Clipe(s) adicionado(s)!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar mídia", { duration: 9000 });
    } finally {
      // Os que subiram antes do erro entram assim mesmo — perder upload que já
      // foi feito só obrigaria o usuário a repetir tudo.
      if (novos.length > 0) onChange([...clips, ...novos]);
      setImporting(false);
    }
  };

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error("Cole o link do vídeo ou imagem");
      return;
    }
    setImporting(true);
    try {
      const res = await apiFetch(`/api/fetch-video?url=${encodeURIComponent(toDirectUrl(url))}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `Erro ${res.status}` }));
        throw new Error(err.error || `Erro ${res.status}`);
      }
      const blob = await res.blob();
      const name = url.split("/").pop()?.split("?")[0] || "media";
      const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
      onChange([...clips, await buildClipFromFile(file)]);
      setLinkUrl("");
      toast.success("Clipe adicionado!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar link", { duration: 9000 });
    } finally {
      setImporting(false);
    }
  };

  // Da biblioteca o arquivo já está hospedado; só falta a duração, que o
  // navegador lê do próprio vídeo (a imagem usa a duração editável do card).
  const addClipFromLibrary = async (url: string, kind: "image" | "video" | "audio") => {
    const type: "image" | "video" = kind === "video" ? "video" : "image";
    const durationSec = type === "video" ? await readVideoDuration(url).catch(() => undefined) : undefined;
    onChange([
      ...clips,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        url,
        type,
        name: url.split("/").pop()?.split("?")[0] || "da biblioteca",
        durationSec,
      },
    ]);
    toast.success("Clipe adicionado da biblioteca!");
  };

  const removeClip = (index: number) => {
    if (index === 0) return;
    onChange(clips.filter((_, i) => i !== index));
  };

  const updateClip = (index: number, patch: Partial<ClipItem>) => onChange(clips.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  const reorder = (from: number, to: number) => {
    if (from === 0 || to === 0) return;
    const next = [...clips];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        {clips.map((clip, index) => (
          <div key={clip.id} className="flex items-center gap-2">
            <ClipCard
              clip={clip}
              pinned={index === 0}
              isDragTarget={dragOverIndex === index}
              onRemove={() => removeClip(index)}
              onDurationChange={(v) => updateClip(index, { durationSec: v })}
              draggable={index !== 0}
              onDragStart={() => {
                draggedIndexRef.current = index;
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverIndex(index);
              }}
              onDragLeave={() => setDragOverIndex((cur) => (cur === index ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                const from = draggedIndexRef.current;
                setDragOverIndex(null);
                draggedIndexRef.current = null;
                if (from === null || from === index) return;
                reorder(from, index);
              }}
              onDragEnd={() => {
                setDragOverIndex(null);
                draggedIndexRef.current = null;
              }}
            />
            {index < clips.length - 1 && (
              <TransitionPicker
                transition={clip.transitionToNext ?? "cut"}
                durationSec={clip.transitionDurationSec}
                onChange={(patch) => updateClip(index, patch)}
              />
            )}
          </div>
        ))}

        <button
          onClick={() => fileRef.current?.click()}
          disabled={importing}
          className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition hover:brightness-125 shrink-0 disabled:opacity-60"
          style={{ background: "var(--gradient-accent)", color: "white" }}
        >
          {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          Adicionar clipe
        </button>
        <button
          onClick={() => setLibraryOpen(true)}
          disabled={importing}
          className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition hover:brightness-125 shrink-0 disabled:opacity-60"
          style={{ border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
        >
          <Images className="w-3.5 h-3.5" />
          Da biblioteca
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <div className="flex gap-2 max-w-md">
        <Input
          value={linkUrl}
          onChange={(e) => setLinkUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleImportLink()}
          placeholder="Ou cole um link (vídeo/imagem)"
          className="text-sm bg-accent/20 border-border"
        />
        <Button onClick={handleImportLink} disabled={importing} variant="outline" size="sm" className="shrink-0">
          Usar link
        </Button>
      </div>

      <MediaLibraryPicker
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        accept={["video", "image"]}
        title="Adicionar clipe da biblioteca"
        onPick={addClipFromLibrary}
      />
    </div>
  );
}

/**
 * Um quadro do vídeo como capa do card.
 *
 * Um ícone genérico igual em todos os cards não ajuda a reconhecer qual clipe
 * é qual — que é justamente o que a fileira serve para fazer na hora de
 * reordenar. O quadro é lido pelo próprio navegador; se o servidor do arquivo
 * não liberar CORS, o canvas fica "sujo" e o `toDataURL` lança — daí o ícone
 * volta, em vez de o card ficar vazio.
 */
function ClipThumbnail({ url }: { url: string }) {
  const [frame, setFrame] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.preload = "metadata";
    video.muted = true;
    video.src = url;

    const capturar = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = Math.max(1, Math.round((video.videoHeight / video.videoWidth) * 160)) || 90;
        canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.6);
        if (!cancelado) setFrame(dataUrl);
      } catch {
        // Canvas contaminado por CORS — o ícone dá conta.
      }
    };

    const aoCarregar = () => {
      // Um pouquinho para dentro: o primeiro quadro costuma ser preto.
      video.currentTime = Math.min(0.5, (video.duration || 1) / 4);
    };

    // `seeked` diz que o vídeo CHEGOU no instante pedido, não que o quadro já
    // está pintado — desenhar direto ali pega o quadro anterior, que costuma
    // ser preto. Duas leituras resolvem: a segunda é do MESMO instante, só que
    // com o quadro já decodificado, então sobrescrever é sempre seguro.
    // (requestVideoFrameCallback seria o jeito exato, mas não dispara para um
    // <video> fora da árvore da página, que é o caso aqui.)
    const relogios: number[] = [];
    const aoTerminarBusca = () => {
      relogios.push(window.setTimeout(capturar, 80), window.setTimeout(capturar, 350));
    };

    video.addEventListener("loadeddata", aoCarregar);
    video.addEventListener("seeked", aoTerminarBusca);

    return () => {
      cancelado = true;
      relogios.forEach(window.clearTimeout);
      video.removeEventListener("loadeddata", aoCarregar);
      video.removeEventListener("seeked", aoTerminarBusca);
      video.src = "";
    };
  }, [url]);

  if (!frame) return <Film className="w-5 h-5 opacity-60" style={{ color: "var(--accent-primary)" }} />;
  return <img src={frame} alt="" className="w-full h-full object-cover" />;
}

function ClipCard({
  clip,
  pinned,
  isDragTarget,
  onRemove,
  onDurationChange,
  draggable,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: {
  clip: ClipItem;
  pinned: boolean;
  isDragTarget: boolean;
  onRemove: () => void;
  onDurationChange: (v: number) => void;
  draggable: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}) {
  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`relative flex items-center gap-2 rounded-lg pl-2 pr-2 py-2 transition-all ${isDragTarget ? "translate-x-1" : ""}`}
      style={{ background: "var(--bg-elevated)", border: `1px solid ${pinned ? "var(--border-accent)" : "var(--border-subtle)"}`, width: 116 }}
    >
      {draggable && <GripVertical className="w-3 h-3 opacity-40 absolute top-1 left-1" />}
      <div className="w-full space-y-1">
        <div className="w-full h-14 rounded overflow-hidden flex items-center justify-center" style={{ background: "var(--bg-surface, rgba(0,0,0,0.3))" }}>
          {clip.type === "image" ? (
            <img src={clip.url} alt={clip.name} className="w-full h-full object-cover" />
          ) : (
            <ClipThumbnail url={clip.url} />
          )}
        </div>
        <p className="text-[10px] text-muted-foreground truncate" title={clip.name}>
          {pinned ? "Clipe principal" : clip.name}
        </p>
        {clip.type === "image" ? (
          <div className="flex items-center gap-1">
            <ImageIcon className="w-3 h-3 opacity-60 shrink-0" />
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={clip.durationSec ?? 3}
              onChange={(e) => onDurationChange(Number(e.target.value) || 3)}
              className="w-full text-[10px] bg-transparent border-0 p-0 focus:outline-none"
              style={{ color: "var(--text-secondary)" }}
            />
            <span className="text-[10px] text-muted-foreground shrink-0">s</span>
          </div>
        ) : (
          <p className="text-[10px] text-muted-foreground">{clip.durationSec ? `${clip.durationSec.toFixed(1)}s` : "—"}</p>
        )}
      </div>
      {!pinned && (
        <button onClick={onRemove} className="absolute -top-1.5 -right-1.5 rounded-full p-0.5 hover:bg-white/10 transition" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)" }}>
          <X className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}

function TransitionPicker({
  transition,
  durationSec,
  onChange,
}: {
  transition: ClipTransition;
  durationSec?: number;
  onChange: (patch: { transitionToNext: ClipTransition; transitionDurationSec?: number }) => void;
}) {
  return (
    <div className="flex flex-col items-center gap-1 shrink-0">
      <select
        value={transition}
        onChange={(e) => onChange({ transitionToNext: e.target.value as ClipTransition, transitionDurationSec: durationSec })}
        className="text-[10px] rounded px-1 py-0.5 bg-transparent"
        style={{ border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
      >
        {TRANSITIONS.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
      {transition !== "cut" && (
        <input
          type="number"
          min={0.2}
          step={0.1}
          value={durationSec ?? 1}
          onChange={(e) => onChange({ transitionToNext: transition, transitionDurationSec: Number(e.target.value) || 1 })}
          className="w-10 text-[10px] text-center rounded bg-transparent"
          style={{ border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
          title="Duração da transição (s)"
        />
      )}
    </div>
  );
}
