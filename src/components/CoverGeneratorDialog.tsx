import { useState } from "react";
import { Download, Image, Loader2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  COVER_TEMPLATES,
  COVER_FORMATS,
  generateCover,
  generateAllFormats,
  isMarkupGoConfigured,
  type CoverFormat,
  type CoverTemplate,
  type GeneratedCover,
} from "@/services/markupgoService";
import { rememberMedia } from "@/services/mediaLibraryService";

interface Props {
  postTitle: string;
  onCoverGenerated?: (url: string) => void;
}

export default function CoverGeneratorDialog({ postTitle, onCoverGenerated }: Props) {
  const [open, setOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<CoverTemplate>(COVER_TEMPLATES[0]);
  const [selectedFormat, setSelectedFormat] = useState<CoverFormat>(COVER_FORMATS[0]);
  const [title, setTitle] = useState(postTitle || "");
  const [subtitle, setSubtitle] = useState("@postmulti");
  const [generating, setGenerating] = useState(false);
  const [generatingAll, setGeneratingAll] = useState(false);
  const [results, setResults] = useState<GeneratedCover[]>([]);

  const handleOpen = (isOpen: boolean) => {
    setOpen(isOpen);
    if (isOpen) {
      setTitle(postTitle.slice(0, 80) || "Meu Post Incrível");
      setResults([]);
    }
  };

  const handleGenerate = async () => {
    if (!(await isMarkupGoConfigured())) {
      toast.error("Configure sua MarkupGo API key em Configurações");
      return;
    }
    setGenerating(true);
    try {
      const html = selectedTemplate.buildHtml(title, subtitle);
      const result = await generateCover(html, selectedFormat);
      setResults([result]);
      rememberMedia([{ url: result.url, kind: "image", title: title || "Capa", source: "capa" }]);
      onCoverGenerated?.(result.url);
      toast.success(`Capa ${selectedFormat.label} gerada!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar capa");
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateAll = async () => {
    if (!(await isMarkupGoConfigured())) {
      toast.error("Configure sua MarkupGo API key em Configurações");
      return;
    }
    setGeneratingAll(true);
    try {
      const html = selectedTemplate.buildHtml(title, subtitle);
      const allResults = await generateAllFormats(html);
      setResults(allResults);
      rememberMedia(allResults.map((r) => ({ url: r.url, kind: "image" as const, title: title || "Capa", source: "capa" })));
      if (allResults.length > 0) onCoverGenerated?.(allResults[0].url);
      toast.success(`${allResults.length} capas geradas!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar capas");
    } finally {
      setGeneratingAll(false);
    }
  };

  const previewHtml = selectedTemplate.buildHtml(title || "Título do Post", subtitle || "@postmulti");
  const isLoading = generating || generatingAll;

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2 border-primary/30 hover:border-primary/60">
          <Image className="w-4 h-4" />
          Gerar Capa IA
        </Button>
      </DialogTrigger>

      <DialogContent className="max-w-2xl max-h-[90vh] overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-primary" />
            Gerador de Capas IA
          </DialogTitle>
        </DialogHeader>

        <ScrollArea className="max-h-[70vh] pr-2">
          <div className="space-y-5">
            {/* Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Título</label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Título da capa"
                  className="bg-accent/30 border-border"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Subtítulo</label>
                <Input
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="@username"
                  className="bg-accent/30 border-border"
                />
              </div>
            </div>

            {/* Templates */}
            <div>
              <label className="text-xs text-muted-foreground mb-2 block">Template</label>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {COVER_TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTemplate(t)}
                    className={cn(
                      "flex flex-col items-center gap-1 p-3 rounded-lg border transition-all text-center",
                      selectedTemplate.id === t.id
                        ? "bg-primary/10 border-primary/50"
                        : "bg-accent/30 border-border hover:border-primary/20"
                    )}
                  >
                    <span className="text-2xl">{t.preview}</span>
                    <span className="text-[10px] text-muted-foreground leading-tight">{t.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Format selector */}
            <div>
              <label className="text-xs text-muted-foreground mb-2 block">Formato</label>
              <div className="grid grid-cols-3 gap-2">
                {COVER_FORMATS.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setSelectedFormat(f)}
                    className={cn(
                      "flex items-center gap-2 p-3 rounded-lg border transition-all text-sm",
                      selectedFormat.id === f.id
                        ? "bg-primary/10 border-primary/50 text-foreground"
                        : "bg-accent/30 border-border text-muted-foreground hover:border-primary/20"
                    )}
                  >
                    <span>{f.icon}</span>
                    <span className="text-xs">{f.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Preview */}
            <div>
              <label className="text-xs text-muted-foreground mb-2 block">Prévia</label>
              <div
                className="rounded-lg border border-border overflow-hidden"
                style={{ aspectRatio: `${selectedFormat.width}/${selectedFormat.height}`, maxHeight: 300 }}
              >
                <iframe
                  srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"><style>*{margin:0;padding:0;}</style></head><body>${previewHtml}</body></html>`}
                  className="w-full h-full border-0 pointer-events-none"
                  title="Preview"
                />
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-2">
              <Button
                onClick={handleGenerate}
                disabled={isLoading || !title}
                className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {generating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Image className="w-4 h-4 mr-2" />}
                Gerar {selectedFormat.label.split(" ")[0]}
              </Button>
              <Button
                onClick={handleGenerateAll}
                disabled={isLoading || !title}
                variant="outline"
                className="border-primary/30"
              >
                {generatingAll ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Sparkles className="w-4 h-4 mr-2" />}
                Gerar Todos
              </Button>
            </div>

            {/* Results */}
            {results.length > 0 && (
              <div>
                <label className="text-xs text-muted-foreground mb-2 block">Capas Geradas</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {results.map((r, i) => (
                    <div key={i} className="rounded-lg border border-border overflow-hidden bg-accent/20">
                      <img src={r.url} alt={`Cover ${r.width}x${r.height}`} className="w-full object-cover" />
                      <div className="p-2 flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">{r.width}×{r.height}</span>
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary hover:text-primary/80 transition-colors"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
