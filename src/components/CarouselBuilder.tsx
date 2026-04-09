import { useState, useCallback } from "react";
import {
  Loader2, RefreshCw, Palette, Type, Hash, ImagePlus, Wand2,
  ChevronLeft, ChevronRight, GripVertical, Trash2, Plus, X
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  CAROUSEL_TEMPLATES,
  getCarouselTemplate,
  type CarouselTemplate,
  type SlideRenderOptions,
} from "@/services/carouselTemplates";
import { generateCover, COVER_FORMATS, type CoverFormat } from "@/services/markupgoService";
import { generateContent } from "@/services/aiService";

export interface CarouselSlide {
  type: "cover" | "content" | "cta";
  title: string;
  body?: string;
  imageUrl?: string;
  html?: string;
}

interface CarouselBuilderProps {
  content: string;
  modelId: string;
  onSlidesReady: (slides: CarouselSlide[]) => void;
  /** Expose generated image URLs for publishing */
  onImageUrlsChange: (urls: string[]) => void;
}

const SLIDE_COUNTS = [3, 4, 5, 6, 7, 8, 9, 10];
const DEFAULT_ACCENT = "#00c8ff";
const FEED_FORMAT: CoverFormat = COVER_FORMATS[0]; // 1080x1080

export default function CarouselBuilder({
  content,
  modelId,
  onSlidesReady,
  onImageUrlsChange,
}: CarouselBuilderProps) {
  // Config
  const [templateId, setTemplateId] = useState("modern");
  const [slideCount, setSlideCount] = useState(5);
  const [topic, setTopic] = useState("");
  const [accentColor, setAccentColor] = useState(DEFAULT_ACCENT);
  const [logoUrl, setLogoUrl] = useState("");
  const [ctaText, setCtaText] = useState("Siga para mais dicas!");

  // State
  const [slides, setSlides] = useState<CarouselSlide[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generatingProgress, setGeneratingProgress] = useState({ current: 0, total: 0, label: "" });
  const [previewIdx, setPreviewIdx] = useState(0);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [regeneratingIdx, setRegeneratingIdx] = useState<number | null>(null);

  const template = getCarouselTemplate(templateId);

  // ─── AI Content Splitting ───
  const splitContentWithAI = useCallback(async (totalSlides: number): Promise<{ title: string; body?: string }[]> => {
    const baseContent = content.trim() || topic.trim();
    if (!baseContent) throw new Error("Escreva o conteúdo ou tema primeiro");

    const middleCount = totalSlides - 2; // minus cover + CTA
    const prompt = `Divida o seguinte conteúdo em exatamente ${totalSlides} slides para um carrossel de Instagram.

Retorne APENAS um JSON array com objetos {title, body}:
- Slide 1: capa com título impactante (title) e subtítulo curto (body)
- Slides 2 a ${totalSlides - 1}: cada um com título curto (title, max 8 palavras) e explicação concisa (body, max 30 palavras)
- Slide ${totalSlides}: CTA (title será o call-to-action)

Conteúdo base: "${baseContent}"

Responda APENAS o JSON array, sem markdown, sem explicações.`;

    const result = await generateContent(prompt, "Instagram", modelId);
    // Parse JSON from response
    const jsonMatch = result.content.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error("IA não retornou JSON válido");
    return JSON.parse(jsonMatch[0]);
  }, [content, topic, modelId]);

  // ─── Generate single slide image via MarkupGo ───
  const generateSlideImage = useCallback(async (
    slide: CarouselSlide,
    tmpl: CarouselTemplate,
    slideNum: number,
    totalSlides: number,
  ): Promise<string> => {
    const opts: SlideRenderOptions = {
      type: slide.type,
      title: slide.title,
      body: slide.body,
      slideNumber: slideNum,
      totalSlides,
      accentColor,
      logoUrl: logoUrl || undefined,
      ctaText: slide.type === "cta" ? ctaText : undefined,
    };
    const html = tmpl.buildSlideHtml(opts);
    const result = await generateCover(html, FEED_FORMAT);
    return result.url;
  }, [accentColor, logoUrl, ctaText]);

  // ─── Generate Full Carousel ───
  const handleGenerate = useCallback(async () => {
    if (!template) return;
    const baseContent = content.trim() || topic.trim();
    if (!baseContent) {
      toast.error("Escreva o conteúdo do post ou o tema do carrossel");
      return;
    }

    setGenerating(true);
    setSlides([]);
    setPreviewIdx(0);

    try {
      // Step 1: AI splits content
      setGeneratingProgress({ current: 0, total: slideCount, label: "IA dividindo conteúdo..." });
      const parts = await splitContentWithAI(slideCount);

      // Build slide objects
      const newSlides: CarouselSlide[] = parts.map((p, i) => ({
        type: i === 0 ? "cover" : i === parts.length - 1 ? "cta" : "content",
        title: p.title,
        body: p.body,
      }));

      // Step 2: Generate each slide image via MarkupGo
      const urls: string[] = [];
      for (let i = 0; i < newSlides.length; i++) {
        setGeneratingProgress({
          current: i + 1,
          total: newSlides.length,
          label: `Gerando slide ${i + 1} de ${newSlides.length}...`,
        });
        try {
          const url = await generateSlideImage(newSlides[i], template, i + 1, newSlides.length);
          newSlides[i].imageUrl = url;
          urls.push(url);
        } catch (err) {
          console.error(`Erro ao gerar slide ${i + 1}:`, err);
          newSlides[i].imageUrl = undefined;
          urls.push("");
          toast.error(`Erro no slide ${i + 1}: ${err instanceof Error ? err.message : "erro"}`);
        }
      }

      setSlides(newSlides);
      onSlidesReady(newSlides);
      onImageUrlsChange(urls.filter(Boolean));
      toast.success(`Carrossel de ${newSlides.length} slides gerado! 🎠`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar carrossel");
    } finally {
      setGenerating(false);
      setGeneratingProgress({ current: 0, total: 0, label: "" });
    }
  }, [template, content, topic, slideCount, splitContentWithAI, generateSlideImage, onSlidesReady, onImageUrlsChange]);

  // ─── Regenerate single slide ───
  const handleRegenerateSlide = useCallback(async (idx: number) => {
    if (!template || !slides[idx]) return;
    setRegeneratingIdx(idx);
    try {
      const url = await generateSlideImage(slides[idx], template, idx + 1, slides.length);
      const updated = [...slides];
      updated[idx] = { ...updated[idx], imageUrl: url };
      setSlides(updated);
      onSlidesReady(updated);
      onImageUrlsChange(updated.map((s) => s.imageUrl || "").filter(Boolean));
      toast.success(`Slide ${idx + 1} regenerado! 🔄`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao regenerar");
    } finally {
      setRegeneratingIdx(null);
    }
  }, [template, slides, generateSlideImage, onSlidesReady, onImageUrlsChange]);

  // ─── Regenerate all ───
  const handleRegenerateAll = useCallback(async () => {
    if (!template || slides.length === 0) return;
    setGenerating(true);
    try {
      const urls: string[] = [];
      const updated = [...slides];
      for (let i = 0; i < updated.length; i++) {
        setGeneratingProgress({ current: i + 1, total: updated.length, label: `Regenerando slide ${i + 1}...` });
        try {
          const url = await generateSlideImage(updated[i], template, i + 1, updated.length);
          updated[i] = { ...updated[i], imageUrl: url };
          urls.push(url);
        } catch {
          urls.push(updated[i].imageUrl || "");
        }
      }
      setSlides(updated);
      onSlidesReady(updated);
      onImageUrlsChange(urls.filter(Boolean));
      toast.success("Todos os slides regenerados! 🎠");
    } catch (err) {
      toast.error("Erro ao regenerar slides");
    } finally {
      setGenerating(false);
      setGeneratingProgress({ current: 0, total: 0, label: "" });
    }
  }, [template, slides, generateSlideImage, onSlidesReady, onImageUrlsChange]);

  // ─── Edit slide text ───
  const updateSlideText = (idx: number, field: "title" | "body", value: string) => {
    const updated = [...slides];
    updated[idx] = { ...updated[idx], [field]: value };
    setSlides(updated);
  };

  // ─── Reorder ───
  const moveSlide = (from: number, to: number) => {
    if (to < 0 || to >= slides.length) return;
    const updated = [...slides];
    const [moved] = updated.splice(from, 1);
    updated.splice(to, 0, moved);
    setSlides(updated);
    setPreviewIdx(to);
    onSlidesReady(updated);
    onImageUrlsChange(updated.map((s) => s.imageUrl || "").filter(Boolean));
  };

  // ─── Add / Remove slides ───
  const addSlide = () => {
    if (slides.length >= 10) { toast.error("Máximo 10 slides"); return; }
    const idx = slides.length - 1; // before CTA
    const updated = [...slides];
    updated.splice(idx, 0, { type: "content", title: "Novo slide", body: "" });
    setSlides(updated);
    setPreviewIdx(idx);
  };

  const removeSlide = (idx: number) => {
    if (slides.length <= 3) { toast.error("Mínimo 3 slides"); return; }
    const updated = slides.filter((_, i) => i !== idx);
    setSlides(updated);
    if (previewIdx >= updated.length) setPreviewIdx(updated.length - 1);
    onSlidesReady(updated);
    onImageUrlsChange(updated.map((s) => s.imageUrl || "").filter(Boolean));
  };

  return (
    <div className="space-y-5">
      {/* ─── STEP 1: Template selector ─── */}
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
          <Palette className="w-4 h-4 text-primary" />
          Template do Carrossel
        </h3>
        <div className="grid grid-cols-2 gap-3">
          {CAROUSEL_TEMPLATES.map((t) => (
            <button
              key={t.id}
              onClick={() => setTemplateId(t.id)}
              className={cn(
                "relative rounded-xl p-4 border-2 text-left transition-all",
                templateId === t.id
                  ? "border-primary bg-primary/10"
                  : "border-border bg-accent/20 hover:border-primary/40"
              )}
            >
              {/* Mini preview */}
              <div
                className="w-full h-16 rounded-lg mb-3 flex items-center justify-center overflow-hidden"
                style={{ background: t.previewColors.bg }}
              >
                <span className="text-2xl">{t.emoji}</span>
                <span
                  className="text-xs font-bold ml-2"
                  style={{ color: t.previewColors.text }}
                >
                  Título
                </span>
              </div>
              <p className="text-sm font-semibold text-foreground">{t.name}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{t.description}</p>
              {templateId === t.id && (
                <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                  <span className="text-primary-foreground text-xs">✓</span>
                </div>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* ─── STEP 2: Configuration ─── */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Hash className="w-4 h-4 text-primary" />
          Configuração
        </h3>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Slides</label>
            <Select value={String(slideCount)} onValueChange={(v) => setSlideCount(Number(v))}>
              <SelectTrigger className="bg-accent/30 border-border">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SLIDE_COUNTS.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n} slides (1 capa + {n - 2} conteúdo + 1 CTA)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Cor de destaque</label>
            <div className="flex gap-2 items-center">
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="w-10 h-9 rounded border border-border cursor-pointer bg-transparent"
              />
              <Input
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="flex-1 bg-accent/30 border-border text-xs font-mono"
                maxLength={7}
              />
            </div>
          </div>
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Tema / Assunto (opcional se já tem conteúdo)</label>
          <Input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Ex: Dicas de marketing digital"
            className="bg-accent/30 border-border"
          />
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">Texto do CTA final</label>
          <Input
            value={ctaText}
            onChange={(e) => setCtaText(e.target.value)}
            placeholder="Ex: Siga para mais dicas! @seuuser"
            className="bg-accent/30 border-border"
          />
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">URL do Logo (opcional)</label>
          <Input
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            placeholder="https://..."
            className="bg-accent/30 border-border"
          />
        </div>
      </div>

      {/* ─── Generate button ─── */}
      <Button
        onClick={handleGenerate}
        disabled={generating || (!content.trim() && !topic.trim())}
        className="w-full bg-gradient-to-r from-primary to-secondary text-primary-foreground font-semibold"
        size="lg"
      >
        {generating ? (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            {generatingProgress.label || "Gerando..."}
          </>
        ) : (
          <>
            <Wand2 className="w-4 h-4 mr-2" />
            Gerar Carrossel com IA ({slideCount} slides)
          </>
        )}
      </Button>

      {/* Progress bar */}
      {generating && generatingProgress.total > 0 && (
        <div className="space-y-2">
          <Progress
            value={(generatingProgress.current / generatingProgress.total) * 100}
            className="h-2"
          />
          <p className="text-xs text-muted-foreground text-center">{generatingProgress.label}</p>
        </div>
      )}

      {/* ─── STEP 4: Preview & Edit ─── */}
      {slides.length > 0 && !generating && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <ImagePlus className="w-4 h-4 text-primary" />
              Preview ({slides.length} slides)
            </h3>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={addSlide}
                disabled={slides.length >= 10}
                className="text-xs"
              >
                <Plus className="w-3 h-3 mr-1" /> Slide
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRegenerateAll}
                className="text-xs"
              >
                <RefreshCw className="w-3 h-3 mr-1" /> Regenerar todos
              </Button>
            </div>
          </div>

          {/* Main preview */}
          <div className="relative aspect-square rounded-xl overflow-hidden border-2 border-border bg-accent/10">
            {slides[previewIdx]?.imageUrl ? (
              <img
                src={slides[previewIdx].imageUrl}
                alt={`Slide ${previewIdx + 1}`}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                <Loader2 className="w-6 h-6 animate-spin mr-2" />
                Sem imagem
              </div>
            )}

            {/* Nav */}
            {slides.length > 1 && (
              <>
                <button
                  onClick={() => setPreviewIdx(Math.max(0, previewIdx - 1))}
                  disabled={previewIdx === 0}
                  className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-background/80 hover:bg-background disabled:opacity-30"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  onClick={() => setPreviewIdx(Math.min(slides.length - 1, previewIdx + 1))}
                  disabled={previewIdx === slides.length - 1}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-background/80 hover:bg-background disabled:opacity-30"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            {/* Slide actions overlay */}
            <div className="absolute top-2 right-2 flex gap-1.5">
              <button
                onClick={() => handleRegenerateSlide(previewIdx)}
                disabled={regeneratingIdx !== null}
                className="p-1.5 rounded-lg bg-background/80 hover:bg-primary/20"
                title="Regenerar este slide"
              >
                {regeneratingIdx === previewIdx ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
              </button>
              <button
                onClick={() => setEditingIdx(editingIdx === previewIdx ? null : previewIdx)}
                className="p-1.5 rounded-lg bg-background/80 hover:bg-primary/20"
                title="Editar texto"
              >
                <Type className="w-4 h-4" />
              </button>
              {slides[previewIdx]?.type === "content" && (
                <button
                  onClick={() => removeSlide(previewIdx)}
                  className="p-1.5 rounded-lg bg-background/80 hover:bg-destructive/20 text-destructive"
                  title="Remover slide"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Badge */}
            <div className="absolute top-2 left-2">
              <span className="px-2 py-1 rounded-md bg-background/80 text-xs font-semibold">
                {slides[previewIdx]?.type === "cover" ? "CAPA" : slides[previewIdx]?.type === "cta" ? "CTA" : `Slide ${previewIdx}`}
              </span>
            </div>

            {/* Counter */}
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2">
              <span className="px-3 py-1 rounded-full bg-background/80 text-xs font-semibold">
                {previewIdx + 1} / {slides.length}
              </span>
            </div>
          </div>

          {/* Edit panel */}
          {editingIdx !== null && slides[editingIdx] && (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-foreground">
                  Editar Slide {editingIdx + 1}
                </span>
                <button onClick={() => setEditingIdx(null)}>
                  <X className="w-4 h-4 text-muted-foreground" />
                </button>
              </div>
              <Input
                value={slides[editingIdx].title}
                onChange={(e) => updateSlideText(editingIdx, "title", e.target.value)}
                placeholder="Título"
                className="bg-accent/30 border-border"
              />
              {slides[editingIdx].type !== "cta" && (
                <Textarea
                  value={slides[editingIdx].body || ""}
                  onChange={(e) => updateSlideText(editingIdx, "body", e.target.value)}
                  placeholder="Corpo do texto"
                  className="bg-accent/30 border-border min-h-[80px]"
                />
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleRegenerateSlide(editingIdx)}
                disabled={regeneratingIdx !== null}
              >
                <RefreshCw className="w-3 h-3 mr-1" />
                Regenerar com novo texto
              </Button>
            </div>
          )}

          {/* Thumbnail strip */}
          <div className="flex gap-2 overflow-x-auto pb-2">
            {slides.map((slide, i) => (
              <button
                key={i}
                onClick={() => setPreviewIdx(i)}
                className={cn(
                  "relative shrink-0 w-20 h-20 rounded-lg border-2 overflow-hidden transition-all group",
                  previewIdx === i ? "border-primary ring-2 ring-primary/30" : "border-border opacity-70 hover:opacity-100"
                )}
              >
                {slide.imageUrl ? (
                  <img src={slide.imageUrl} alt={`Slide ${i + 1}`} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-accent/30 flex items-center justify-center">
                    <span className="text-xs text-muted-foreground">{i + 1}</span>
                  </div>
                )}
                {regeneratingIdx === i && (
                  <div className="absolute inset-0 bg-background/60 flex items-center justify-center">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  </div>
                )}
                <span className="absolute bottom-0 left-0 right-0 text-[9px] font-bold text-center py-0.5 bg-background/70">
                  {slide.type === "cover" ? "CAPA" : slide.type === "cta" ? "CTA" : i}
                </span>
                {/* Reorder handles on hover */}
                <div className="absolute top-0 left-0 right-0 opacity-0 group-hover:opacity-100 flex justify-between px-0.5 pt-0.5">
                  {i > 0 && (
                    <button
                      onClick={(e) => { e.stopPropagation(); moveSlide(i, i - 1); }}
                      className="p-0.5 rounded bg-background/80"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                  )}
                  {i < slides.length - 1 && (
                    <button
                      onClick={(e) => { e.stopPropagation(); moveSlide(i, i + 1); }}
                      className="p-0.5 rounded bg-background/80 ml-auto"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
