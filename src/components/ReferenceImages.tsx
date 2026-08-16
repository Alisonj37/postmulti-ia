// Imagens de referência para gerar vídeo — as fotos que dizem à IA quem é a
// pessoa (rosto, roupa, corpo) e que precisam se manter iguais do início ao
// fim do vídeo.
//
// POR QUE ISTO EXISTE:
//
// A tela aceitava UMA imagem, e só colando uma URL. Quem tem as fotos no
// celular ou no computador não tinha como usá-las: teria que hospedar cada uma
// em algum lugar antes, o que ninguém faz. Aqui as fotos são enviadas direto,
// várias de uma vez, e viram URLs sozinhas.

import { useRef, useState } from "react";
import { Plus, X, Loader2, Images, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { uploadMedia } from "@/services/cloudinaryService";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";

export function ReferenceImages({
  urls,
  onChange,
  max,
  hint,
}: {
  urls: string[];
  onChange: (urls: string[]) => void;
  /** Limite do modelo escolhido. Passar do limite é erro da API, então a tela já segura. */
  max: number;
  hint?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [link, setLink] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);

  const cheio = urls.length >= max;

  const adicionar = (novas: string[]) => {
    const espaco = max - urls.length;
    if (espaco <= 0) {
      toast.error(`Limite de ${max} imagens atingido. Remova uma para trocar.`);
      return;
    }
    // Corta o que passa do limite, mas AVISA — some sem explicação seria pior.
    if (novas.length > espaco) {
      toast.warning(`Só cabiam mais ${espaco}. As outras ${novas.length - espaco} não entraram.`, { duration: 9000 });
    }
    onChange([...urls, ...novas.slice(0, espaco)]);
  };

  const enviarArquivos = async (files: FileList | File[]) => {
    setEnviando(true);
    const prontas: string[] = [];
    try {
      for (const file of Array.from(files)) {
        const up = await uploadMedia(file);
        prontas.push(up.originalUrl);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao enviar a imagem", { duration: 9000 });
    } finally {
      // As que subiram antes do erro entram assim mesmo: perder upload já feito
      // só obrigaria a repetir tudo.
      if (prontas.length > 0) adicionar(prontas);
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {urls.map((url, i) => (
          <div
            key={`${url}-${i}`}
            className="relative w-20 h-20 rounded-lg overflow-hidden shrink-0"
            style={{ border: "1px solid var(--border-subtle)" }}
          >
            <img src={url} alt={`Referência ${i + 1}`} className="w-full h-full object-cover" />
            <button
              onClick={() => onChange(urls.filter((_, j) => j !== i))}
              className="absolute top-0.5 right-0.5 rounded-full p-0.5"
              style={{ background: "rgba(8,11,18,0.75)" }}
              aria-label={`Remover imagem ${i + 1}`}
            >
              <X className="w-3 h-3 text-white" />
            </button>
          </div>
        ))}

        <button
          onClick={() => fileRef.current?.click()}
          disabled={enviando || cheio}
          className="w-20 h-20 rounded-lg flex flex-col items-center justify-center gap-1 text-[10px] shrink-0 disabled:opacity-50"
          style={{ border: "1px dashed var(--border-subtle)", color: "var(--text-secondary)" }}
        >
          {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          {enviando ? "enviando" : "enviar foto"}
        </button>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void enviarArquivos(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" className="gap-1.5 text-xs" onClick={() => setLibraryOpen(true)} disabled={cheio}>
          <Images className="w-3.5 h-3.5" /> Da biblioteca
        </Button>
        <div className="flex gap-2 flex-1 min-w-[220px]">
          <Input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && link.trim()) {
                adicionar([link.trim()]);
                setLink("");
              }
            }}
            placeholder="ou cole a URL de uma imagem"
            className="text-xs bg-accent/20 border-border h-8"
            disabled={cheio}
          />
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 text-xs"
            disabled={!link.trim() || cheio}
            onClick={() => {
              adicionar([link.trim()]);
              setLink("");
            }}
          >
            <Link2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground">
        {urls.length}/{max} imagens. {hint}
      </p>

      {libraryOpen && (
        <MediaLibraryPicker
          open={libraryOpen}
          onOpenChange={setLibraryOpen}
          accept={["image"]}
          title="Escolher foto de referência"
          onPick={(url) => adicionar([url])}
        />
      )}
    </div>
  );
}
