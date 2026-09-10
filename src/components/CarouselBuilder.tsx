import { useState, useCallback, useEffect, useMemo } from "react";
import {
  Loader2, RefreshCw, Palette, Type, Hash, ImagePlus, Wand2,
  ChevronLeft, ChevronRight, GripVertical, Trash2, Plus, X, Images, Sparkles, ScanSearch
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Destacado } from "@/components/Destacado";
import { formatarNumero, instrucaoDeIdioma } from "@/lib/i18n";
import {
  CAROUSEL_TEMPLATES,
  getCarouselTemplate,
  type CarouselTemplate,
  type SlideRenderOptions,
} from "@/services/carouselTemplates";
import { renderAndUploadSlide } from "@/services/slideRenderer";
import { generateContent } from "@/services/aiService";
import {
  COVER_TEMPLATES,
  generateCover,
  isMarkupGoConfigured,
  renderTemplateSlide,
  type CoverTemplate,
} from "@/services/markupgoService";
import { apiFetch } from "@/lib/apiClient";
import { rememberMedia } from "@/services/mediaLibraryService";
import {
  MARKUPGO_ENGINE_ID,
  SLIDE_KINDS,
  SLIDE_KIND_LABELS,
  type SlideKind,
} from "../../cf-shared/markupgoTemplates";
import type { TemplateInspection } from "../../cf-shared/markupgoInspect";
import { DESIGN_THEMES, buildDesignSlide, getDesignTheme } from "../../cf-shared/carouselDesign";
import { temaDaMarca, type KitDeMarca } from "../../cf-shared/kitDeMarca";
import { HIGHLIGHT_THEMES, buildHighlightSlide, getHighlightTheme, splitTakeaway } from "../../cf-shared/carouselHighlight";
import { SLIDE_FORMATS, getSlideFormat, buildFormatWrapper } from "../../cf-shared/carouselFormats";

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
  /** Photos already uploaded in the Mídia section (for "minhas fotos" mode) */
  uploadedImages?: string[];
}

const SLIDE_COUNTS = [3, 4, 5, 6, 7, 8, 9, 10];
const DEFAULT_ACCENT = "#00c8ff";
/**
 * Teto de caracteres da transcrição enviada à IA.
 *
 * Uma transcrição de vídeo de 15-20 minutos já passa disso; cortar aqui evita
 * um prompt gigante (custo e latência) sem impedir o caso comum de uso —
 * vídeos mais longos que isso perdem só o final, com aviso na tela.
 */
const MAX_TRANSCRIPT_CHARS = 14000;
/** Prefixo dos ids do sistema editorial: "design:noir", "design:paper"… */
const DESIGN_PREFIX = "design:";
/** Prefixo da família didática: "highlight:amber"… */
const HIGHLIGHT_PREFIX = "highlight:";
/** O modelo didático é desenhado em 4:5, que é o que o feed do Instagram premia. */
const PORTRAIT_SIZE = { width: 1080, height: 1350 };
const SLIDE_SIZE = { width: 1080, height: 1080 };
const COVER_FEED_FORMAT = { id: "feed", label: "Feed", width: 1080, height: 1080, icon: "📸" };

export default function CarouselBuilder({
  content,
  modelId,
  onSlidesReady,
  onImageUrlsChange,
  uploadedImages = [],
}: CarouselBuilderProps) {
  const { t, idioma } = useIdioma();
  const [mode, setMode] = useState<"ai" | "photos">("ai");

  // Config
  const [templateId, setTemplateId] = useState(`${DESIGN_PREFIX}${DESIGN_THEMES[0].id}`);
  const [formatId, setFormatId] = useState(SLIDE_FORMATS[0].id);
  const [slideCount, setSlideCount] = useState(5);
  const [transcript, setTranscript] = useState("");
  const [topic, setTopic] = useState("");
  const [accentColor, setAccentColor] = useState(DEFAULT_ACCENT);
  const [logoUrl, setLogoUrl] = useState("");
  const [ctaText, setCtaText] = useState("Siga para mais dicas!");
  const [brandHandle, setBrandHandle] = useState("");

  // State
  const [slides, setSlides] = useState<CarouselSlide[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generatingProgress, setGeneratingProgress] = useState({ current: 0, total: 0, label: "" });
  const [previewIdx, setPreviewIdx] = useState(0);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [regeneratingIdx, setRegeneratingIdx] = useState<number | null>(null);

  // ─── "Minhas fotos" mode state ───
  const [coverPosition, setCoverPosition] = useState<"start" | "end">("start");
  const [coverTemplate, setCoverTemplate] = useState<CoverTemplate>(COVER_TEMPLATES[0]);
  const [generatingCover, setGeneratingCover] = useState(false);
  const [photoSlides, setPhotoSlides] = useState<CarouselSlide[]>([]);

  // Três motores convivem no mesmo seletor:
  //   design:<tema>  → sistema editorial próprio (padrão)
  //   markupgo       → templates hospedados na conta do usuário
  //   <id>           → os quatro layouts clássicos embutidos
  // Nos dois primeiros getCarouselTemplate devolve undefined, então os guards
  // precisam aceitar os três caminhos.
  // O kit de marca do perfil ativo. Vira um tema a mais na lista — e, quando
  // existe, é o PRIMEIRO: quem cadastrou a marca quer as peças com a cara dela,
  // não com a cara do aplicativo.
  const [kit, setKit] = useState<KitDeMarca | null>(null);
  useEffect(() => {
    apiFetch("/api/kit-de-marca")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setKit(d?.kit ?? null))
      .catch(() => setKit(null));
  }, []);
  const temaDoKit = useMemo(() => temaDaMarca(kit), [kit]);
  const temasVisiveis = useMemo(
    () => (temaDoKit ? [temaDoKit, ...DESIGN_THEMES] : DESIGN_THEMES),
    [temaDoKit],
  );

  const usingDesign = templateId.startsWith(DESIGN_PREFIX);
  const designThemeId = usingDesign ? templateId.slice(DESIGN_PREFIX.length) : undefined;
  const usingHighlight = templateId.startsWith(HIGHLIGHT_PREFIX);
  const highlightThemeId = usingHighlight ? templateId.slice(HIGHLIGHT_PREFIX.length) : undefined;
  const usingMarkupGo = templateId === MARKUPGO_ENGINE_ID;
  const template = getCarouselTemplate(templateId);
  const canRender = usingDesign || usingHighlight || usingMarkupGo || !!template;

  // ─── Photos mode: build carousel from uploaded photos + 1 AI cover ───
  const handleGeneratePhotoCarousel = useCallback(async () => {
    if (uploadedImages.length === 0) {
      toast.error(t("carrossel.envieFotosPrimeiro"));
      return;
    }
    const baseContent = transcript.trim() || content.trim() || topic.trim();
    if (!baseContent) {
      toast.error(t("carrossel.escrevaConteudoParaCapa"));
      return;
    }
    if (!(await isMarkupGoConfigured())) {
      toast.error(t("carrossel.configureMarkupGo"));
      return;
    }

    setGeneratingCover(true);
    try {
      const title = baseContent.split("\n")[0]?.slice(0, 80) || "Confira!";
      const subtitle = coverPosition === "start"
        ? (baseContent.split("\n").slice(1).join(" ").slice(0, 100) || "")
        : (ctaText || "Arraste para ver mais →");
      const html = coverTemplate.buildHtml(title, subtitle);
      const cover = await generateCover(html, COVER_FEED_FORMAT);

      const photoEntries: CarouselSlide[] = uploadedImages.map((url) => ({
        type: "content",
        title: "",
        imageUrl: url,
      }));
      const coverEntry: CarouselSlide = { type: coverPosition === "start" ? "cover" : "cta", title, imageUrl: cover.url };

      const finalSlides = coverPosition === "start"
        ? [coverEntry, ...photoEntries]
        : [...photoEntries, coverEntry];

      setPhotoSlides(finalSlides);
      onSlidesReady(finalSlides);
      onImageUrlsChange(finalSlides.map((s) => s.imageUrl || "").filter(Boolean));
      rememberMedia([{ url: cover.url, kind: "image", title, source: "capa" }]);
      toast.success(t("carrossel.capaPronta", { quantos: finalSlides.length }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("carrossel.erroCapa"));
    } finally {
      setGeneratingCover(false);
    }
  }, [uploadedImages, content, topic, transcript, coverPosition, coverTemplate, ctaText, onSlidesReady, onImageUrlsChange, t]);

  // ─── AI Content Splitting ───
  const splitContentWithAI = useCallback(async (totalSlides: number): Promise<{ title: string; body?: string }[]> => {
    const rawTranscript = transcript.trim();
    const baseContent = rawTranscript || content.trim() || topic.trim();
    if (!baseContent) throw new Error(t("carrossel.escrevaConteudo"));

    const isTranscript = !!rawTranscript;
    const truncated = baseContent.length > MAX_TRANSCRIPT_CHARS;
    const source = truncated ? baseContent.slice(0, MAX_TRANSCRIPT_CHARS) : baseContent;

    const middleCount = totalSlides - 2; // minus cover + CTA
    const prompt = isTranscript
      ? `Você vai transformar a transcrição de um vídeo em um carrossel profissional para Instagram, com exatamente ${totalSlides} slides.

Não copie frases soltas da transcrição: identifique as ideias e os pontos-chave que o vídeo realmente ensina, e reescreva cada um como um slide didático — do jeito que uma apresentação de slides profissional resumiria o assunto.

Retorne APENAS um JSON array com objetos {title, body}:
- Slide 1: capa com o título mais forte que resume do que o vídeo trata (title) e um subtítulo curto (body)
- Slides 2 a ${totalSlides - 1}: cada um com um ponto-chave do vídeo — título curto (title, max 8 palavras) e explicação concisa (body, max 30 palavras)
- Slide ${totalSlides}: CTA convidando a assistir o vídeo completo ou seguir a conta (title será o call-to-action)

Transcrição do vídeo:
"""
${source}
"""

Responda APENAS o JSON array, sem markdown, sem explicações.`
      : `Divida o seguinte conteúdo em exatamente ${totalSlides} slides para um carrossel de Instagram.

Retorne APENAS um JSON array com objetos {title, body}:
- Slide 1: capa com título impactante (title) e subtítulo curto (body)
- Slides 2 a ${totalSlides - 1}: cada um com título curto (title, max 8 palavras) e explicação concisa (body, max 30 palavras)
- Slide ${totalSlides}: CTA (title será o call-to-action)

Conteúdo base: "${source}"

Responda APENAS o JSON array, sem markdown, sem explicações.`;

    // O prompt continua em português — é a língua em que ele foi escrito e
    // afinado, e reescrevê-lo por idioma seria manter dois textos em vez de um.
    // O que muda é a instrução de SAÍDA: sem ela, quem usa o aplicativo em
    // inglês leria "Generate carousel" na tela e receberia cinco slides em
    // português, que é a mesma meia-tradução de sempre.
    const result = await generateContent(
      `${prompt}\n\n${instrucaoDeIdioma(idioma)}`,
      "Instagram",
      modelId,
    );
    // Parse JSON from response
    const jsonMatch = result.content.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error(t("carrossel.jsonInvalido"));
    return JSON.parse(jsonMatch[0]);
  }, [content, topic, transcript, modelId, idioma, t]);

  // ─── Diagnóstico: quais variáveis os templates hospedados realmente usam ───
  const [inspecting, setInspecting] = useState(false);
  const [inspection, setInspection] = useState<Record<SlideKind, TemplateInspection> | null>(null);

  const inspectTemplates = useCallback(async () => {
    setInspecting(true);
    try {
      const res = await apiFetch("/api/markupgo-template");
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
      setInspection(data.templates);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("carrossel.erroLerTemplates"));
    } finally {
      setInspecting(false);
    }
  }, [t]);

  /** Foto da seção Mídia que vai neste slide (1-indexado), ciclando se houver menos fotos que slides. */
  const photoForSlide = useCallback((slideNum: number): string | undefined => {
    if (uploadedImages.length === 0) return undefined;
    return uploadedImages[(slideNum - 1) % uploadedImages.length];
  }, [uploadedImages]);

  /**
   * Leva uma arte já renderizada (no tamanho nativo do tema) para o formato
   * escolhido — Feed, LinkedIn, Story ou Pinterest.
   *
   * Quando o formato escolhido já é o nativo, devolve a própria URL sem
   * gastar uma renderização extra.
   */
  const applyFormat = useCallback(async (
    nativeUrl: string,
    native: { width: number; height: number },
    bg: string,
  ): Promise<string> => {
    const format = getSlideFormat(formatId);
    if (format.width === native.width && format.height === native.height) return nativeUrl;
    const html = buildFormatWrapper(nativeUrl, native.width, native.height, bg);
    return await renderAndUploadSlide(html, 0, format.width, format.height);
  }, [formatId]);

  // ─── Render slide image in-browser (html2canvas) + upload to public bucket ───
  const generateSlideImage = useCallback(async (
    slide: CarouselSlide,
    tmpl: CarouselTemplate | undefined,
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
    if (usingHighlight) {
      // Família didática: a peça é 4:5 e o corpo aceita *asteriscos* para
      // pintar palavras de acento, como no modelo de referência.
      const split = slide.type === "content" ? splitTakeaway(slide.body) : { body: slide.body };
      const html = buildHighlightSlide({
        type: slide.type,
        title: slide.title,
        body: split.body,
        slideNumber: slideNum,
        totalSlides,
        imageUrl: photoForSlide(slideNum),
        ctaText: slide.type === "cta" ? ctaText : split.takeaway,
        brand: brandHandle || undefined,
        themeId: highlightThemeId,
      });
      const nativeUrl = await renderAndUploadSlide(html, slideNum, PORTRAIT_SIZE.width, PORTRAIT_SIZE.height);
      return await applyFormat(nativeUrl, PORTRAIT_SIZE, getHighlightTheme(highlightThemeId).deep);
    }

    if (usingDesign) {
      // Sistema editorial: o HTML é montado aqui, com layout escolhido pelo
      // papel e pela posição do slide — é o que faz cada página ter uma
      // arquitetura própria em vez de repetir o mesmo gabarito.
      const html = buildDesignSlide({
        type: slide.type,
        title: slide.title,
        body: slide.body,
        slideNumber: slideNum,
        totalSlides,
        imageUrl: photoForSlide(slideNum),
        ctaText: slide.type === "cta" ? ctaText : undefined,
        brand: brandHandle || undefined,
        themeId: designThemeId,
        temaExtra: temaDoKit,
      });
      const nativeUrl = await renderAndUploadSlide(html, slideNum, SLIDE_SIZE.width, SLIDE_SIZE.height);
      return await applyFormat(nativeUrl, SLIDE_SIZE, getDesignTheme(designThemeId, temaDoKit).bg);
    }

    if (!tmpl) {
      // Templates hospedados: o MarkupGo desenha e hospeda, não há HTML local.
      //
      // A foto precisa ir junto. Sem ela o template renderiza a imagem de
      // exemplo que veio no desenho, e o carrossel sai com uma foto que não
      // tem nada a ver com o post. Slide 1 usa a 1ª imagem da Mídia, slide 2 a
      // 2ª, e assim por diante; com menos fotos que slides, elas se repetem em
      // ciclo (uma foto só = a mesma em todos).
      return await renderTemplateSlide({ ...opts, imageUrl: photoForSlide(slideNum) });
    }
    const html = tmpl.buildSlideHtml(opts);
    return await renderAndUploadSlide(html, slideNum, SLIDE_SIZE.width, SLIDE_SIZE.height);
    // `temaDoKit` entra aqui porque o kit chega DEPOIS do primeiro render: sem
  // ele na lista, este callback ficaria preso no valor nulo e o primeiro
  // carrossel sairia com o tema do aplicativo em vez do da marca.
  }, [accentColor, logoUrl, ctaText, photoForSlide, usingDesign, designThemeId, usingHighlight, highlightThemeId, brandHandle, applyFormat, temaDoKit]);

  // ─── Generate Full Carousel ───
  const handleGenerate = useCallback(async () => {
    if (!canRender) return;
    const baseContent = transcript.trim() || content.trim() || topic.trim();
    if (!baseContent) {
      toast.error(t("carrossel.escrevaOuCole"));
      return;
    }

    setGenerating(true);
    setSlides([]);
    setPreviewIdx(0);

    try {
      // Step 1: AI splits content
      setGeneratingProgress({ current: 0, total: slideCount, label: t("carrossel.dividindo") });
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
          toast.error(t("carrossel.erroSlide", { n: i + 1, motivo: err instanceof Error ? err.message : t("carrossel.erroGenerico") }));
        }
      }

      setSlides(newSlides);
      onSlidesReady(newSlides);
      const ok = urls.filter(Boolean);
      onImageUrlsChange(ok);
      rememberMedia(
        ok.map((url, i) => ({ url, kind: "image" as const, title: `Slide ${i + 1} — ${newSlides[i]?.title || ""}`.trim(), source: "carrossel" })),
      );
      toast.success(t("carrossel.gerado", { quantos: newSlides.length }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("carrossel.erroGerar"));
    } finally {
      setGenerating(false);
      setGeneratingProgress({ current: 0, total: 0, label: "" });
    }
  }, [canRender, template, content, topic, transcript, slideCount, splitContentWithAI, generateSlideImage, onSlidesReady, onImageUrlsChange, t]);

  // ─── Regenerate single slide ───
  const handleRegenerateSlide = useCallback(async (idx: number) => {
    if (!canRender || !slides[idx]) return;
    setRegeneratingIdx(idx);
    try {
      const url = await generateSlideImage(slides[idx], template, idx + 1, slides.length);
      const updated = [...slides];
      updated[idx] = { ...updated[idx], imageUrl: url };
      setSlides(updated);
      onSlidesReady(updated);
      onImageUrlsChange(updated.map((s) => s.imageUrl || "").filter(Boolean));
      rememberMedia([{ url, kind: "image", title: `Slide ${idx + 1} — ${slides[idx].title}`, source: "carrossel" }]);
      toast.success(t("carrossel.slideRegenerado", { n: idx + 1 }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("carrossel.erroRegenerar"));
    } finally {
      setRegeneratingIdx(null);
    }
  }, [canRender, template, slides, generateSlideImage, onSlidesReady, onImageUrlsChange, t]);

  // ─── Regenerate all ───
  const handleRegenerateAll = useCallback(async () => {
    if (!canRender || slides.length === 0) return;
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
      toast.success(t("carrossel.todosRegenerados"));
    } catch (err) {
      toast.error(t("carrossel.erroRegenerarTodos"));
    } finally {
      setGenerating(false);
      setGeneratingProgress({ current: 0, total: 0, label: "" });
    }
  }, [canRender, template, slides, generateSlideImage, onSlidesReady, onImageUrlsChange, t]);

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
    if (slides.length >= 10) { toast.error(t("carrossel.maximoSlides")); return; }
    const idx = slides.length - 1; // before CTA
    const updated = [...slides];
    updated.splice(idx, 0, { type: "content", title: "Novo slide", body: "" });
    setSlides(updated);
    setPreviewIdx(idx);
  };

  const removeSlide = (idx: number) => {
    if (slides.length <= 3) { toast.error(t("carrossel.minimoSlides")); return; }
    const updated = slides.filter((_, i) => i !== idx);
    setSlides(updated);
    if (previewIdx >= updated.length) setPreviewIdx(updated.length - 1);
    onSlidesReady(updated);
    onImageUrlsChange(updated.map((s) => s.imageUrl || "").filter(Boolean));
  };

  return (
    <div className="space-y-5">
      {/* ─── Mode toggle ─── */}
      <div className="flex gap-1 bg-accent/30 rounded-lg p-1">
        <button
          onClick={() => setMode("ai")}
          className={cn(
            "flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-all",
            mode === "ai" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Sparkles className="w-3.5 h-3.5" /> Gerar com IA (texto)
        </button>
        <button
          onClick={() => setMode("photos")}
          className={cn(
            "flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-all",
            mode === "photos" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Images className="w-3.5 h-3.5" /> Minhas Fotos + Capa
        </button>
      </div>

      {mode === "photos" ? (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            {t("carrossel.usarMinhasFotos")}
          </p>

          {uploadedImages.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
              <Destacado texto={t("carrossel.semFotos")} />
            </div>
          ) : (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {uploadedImages.map((url, i) => (
                <div key={i} className="w-16 h-16 rounded-lg overflow-hidden border border-border shrink-0">
                  <img src={url} alt={`Foto ${i + 1}`} className="w-full h-full object-cover" />
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="text-xs text-muted-foreground mb-2 block">{t("carrossel.estiloCapa")}</label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {COVER_TEMPLATES.map((capa) => (
                <button
                  key={capa.id}
                  onClick={() => setCoverTemplate(capa)}
                  className={cn(
                    "flex flex-col items-center gap-1 p-2.5 rounded-lg border transition-all text-center",
                    coverTemplate.id === capa.id ? "bg-primary/10 border-primary/50" : "bg-accent/30 border-border hover:border-primary/20"
                  )}
                >
                  <span className="text-xl">{capa.preview}</span>
                  <span className="text-[9px] text-muted-foreground leading-tight">{capa.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">{t("carrossel.posicaoCapa")}</label>
            <Select value={coverPosition} onValueChange={(v) => setCoverPosition(v as "start" | "end")}>
              <SelectTrigger className="bg-accent/30 border-border">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="start">{t("carrossel.capaNoInicio")}</SelectItem>
                <SelectItem value="end">{t("carrossel.capaNoFinal")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {coverPosition === "end" && (
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">{t("carrossel.textoChamadaFinal")}</label>
              <Input
                value={ctaText}
                onChange={(e) => setCtaText(e.target.value)}
                placeholder={t("carrossel.exemploChamada")}
                className="bg-accent/30 border-border"
              />
            </div>
          )}

          <Button
            onClick={handleGeneratePhotoCarousel}
            disabled={generatingCover || uploadedImages.length === 0 || (!content.trim() && !topic.trim() && !transcript.trim())}
            className="w-full bg-gradient-to-r from-primary to-secondary text-primary-foreground font-semibold"
            size="lg"
          >
            {generatingCover ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Gerando capa...</>
            ) : (
              <><Wand2 className="w-4 h-4 mr-2" /> Gerar Capa e Montar Carrossel ({uploadedImages.length + 1} slides)</>
            )}
          </Button>

          {photoSlides.length > 0 && (
            <div className="space-y-3">
              <div className="relative aspect-square rounded-xl overflow-hidden border-2 border-border bg-accent/10">
                {photoSlides[previewIdx]?.imageUrl && (
                  <img src={photoSlides[previewIdx].imageUrl} alt={`Slide ${previewIdx + 1}`} className="w-full h-full object-cover" />
                )}
                {photoSlides.length > 1 && (
                  <>
                    <button
                      onClick={() => setPreviewIdx(Math.max(0, previewIdx - 1))}
                      disabled={previewIdx === 0}
                      className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-background/80 hover:bg-background disabled:opacity-30"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => setPreviewIdx(Math.min(photoSlides.length - 1, previewIdx + 1))}
                      disabled={previewIdx === photoSlides.length - 1}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-background/80 hover:bg-background disabled:opacity-30"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}
                <div className="absolute top-2 left-2">
                  <span className="px-2 py-1 rounded-md bg-background/80 text-xs font-semibold">
                    {photoSlides[previewIdx]?.type === "cover" ? "CAPA" : photoSlides[previewIdx]?.type === "cta" ? "CTA" : `Foto ${previewIdx + 1}`}
                  </span>
                </div>
                <div className="absolute bottom-2 left-1/2 -translate-x-1/2">
                  <span className="px-3 py-1 rounded-full bg-background/80 text-xs font-semibold">
                    {previewIdx + 1} / {photoSlides.length}
                  </span>
                </div>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {photoSlides.map((s, i) => (
                  <button
                    key={i}
                    onClick={() => setPreviewIdx(i)}
                    className={cn(
                      "relative w-16 h-16 rounded-lg border-2 overflow-hidden shrink-0",
                      previewIdx === i ? "border-primary" : "border-border opacity-70 hover:opacity-100"
                    )}
                  >
                    {s.imageUrl && <img src={s.imageUrl} alt={`Thumb ${i + 1}`} className="w-full h-full object-cover" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
      <>
      {/* ─── Transcrição de vídeo (opcional): transforma um roteiro/transcrição
          longa em slides, sem precisar de outro site — cole e gere aqui. ─── */}
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-1 flex items-center gap-2">
          <Wand2 className="w-4 h-4 text-primary" />
          {t("carrossel.transcricaoTitulo")}
        </h3>
        <p className="text-xs text-muted-foreground mb-2">
          {t("carrossel.transcricaoAjuda")}
        </p>
        <Textarea
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          placeholder={t("carrossel.transcricaoPlaceholder")}
          rows={6}
          className="bg-accent/30 border-border text-sm resize-y"
        />
        {transcript.trim().length > 0 && (
          <p className={cn(
            "text-[11px] mt-1",
            transcript.trim().length > MAX_TRANSCRIPT_CHARS ? "text-amber-400" : "text-muted-foreground",
          )}>
            {t("carrossel.caracteres", { quantos: formatarNumero(idioma, transcript.trim().length) })}
            {transcript.trim().length > MAX_TRANSCRIPT_CHARS &&
              t("carrossel.transcricaoCorte", { quantos: formatarNumero(idioma, MAX_TRANSCRIPT_CHARS) })}
          </p>
        )}
      </div>

      {/* ─── STEP 1: Template selector ─── */}
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-1 flex items-center gap-2">
          <Palette className="w-4 h-4 text-primary" />
          Design do Carrossel
        </h3>
        <p className="text-xs text-muted-foreground mb-3">
          {t("carrossel.designDescricao")}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {temasVisiveis.map((th) => {
            const id = `${DESIGN_PREFIX}${th.id}`;
            const active = templateId === id;
            return (
              <button
                key={th.id}
                onClick={() => setTemplateId(id)}
                className={cn(
                  "relative rounded-xl p-4 border-2 text-left transition-all",
                  active ? "border-primary bg-primary/10" : "border-border bg-accent/20 hover:border-primary/40"
                )}
              >
                <div
                  className="w-full h-16 rounded-lg mb-3 flex items-center gap-2 px-3 overflow-hidden"
                  style={{ background: th.bg, border: `1px solid ${th.rule}` }}
                >
                  <span style={{ color: th.accent, fontSize: 18 }}>{th.emoji}</span>
                  <span
                    className="text-sm font-black uppercase tracking-tight truncate"
                    style={{ color: th.ink, fontFamily: "var(--font-display)" }}
                  >
                    {t("hf.titulo")}
                  </span>
                  <span className="ml-auto w-8 h-1 rounded-full shrink-0" style={{ background: th.accent }} />
                </div>
                <p className="text-sm font-semibold text-foreground">{th.name}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{th.description}</p>
                {active && (
                  <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                    <span className="text-primary-foreground text-xs">✓</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-muted-foreground mt-5 mb-2 font-medium text-foreground">
          {t("carrossel.didatico")}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {HIGHLIGHT_THEMES.map((th) => {
            const id = `${HIGHLIGHT_PREFIX}${th.id}`;
            const active = templateId === id;
            return (
              <button
                key={th.id}
                onClick={() => setTemplateId(id)}
                className={cn(
                  "relative rounded-xl p-4 border-2 text-left transition-all",
                  active ? "border-primary bg-primary/10" : "border-border bg-accent/20 hover:border-primary/40"
                )}
              >
                <div className="w-full h-16 rounded-lg mb-3 flex overflow-hidden">
                  <div className="w-1/2 flex items-center px-2.5" style={{ background: th.deep }}>
                    <span className="text-[11px] font-black uppercase leading-tight" style={{ color: "#fff" }}>
                      Como <span style={{ color: th.accent }}>fazer</span>
                    </span>
                  </div>
                  <div className="w-1/2 flex items-center justify-center gap-1.5" style={{ background: th.light }}>
                    <span className="w-6 h-6 rounded-full" style={{ background: th.deep }} />
                    <span className="w-9 h-2 rounded" style={{ background: th.accent }} />
                  </div>
                </div>
                <p className="text-sm font-semibold text-foreground">{th.name}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{th.description}</p>
                {active && (
                  <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                    <span className="text-primary-foreground text-xs">✓</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {usingHighlight && (
          <p className="mt-2 text-xs text-muted-foreground">
            <Destacado texto={t("carrossel.didaticoDescricao")} />
          </p>
        )}

        <details className="mt-4 group">
          <summary className="text-xs text-muted-foreground cursor-pointer select-none hover:text-foreground">
            {t("carrossel.outrosModos")}
          </summary>
          <div className="grid grid-cols-2 gap-3 mt-3">
          {CAROUSEL_TEMPLATES.map((modelo) => (
            <button
              key={modelo.id}
              onClick={() => setTemplateId(modelo.id)}
              className={cn(
                "relative rounded-xl p-4 border-2 text-left transition-all",
                templateId === modelo.id
                  ? "border-primary bg-primary/10"
                  : "border-border bg-accent/20 hover:border-primary/40"
              )}
            >
              {/* Mini preview */}
              <div
                className="w-full h-16 rounded-lg mb-3 flex items-center justify-center overflow-hidden"
                style={{ background: modelo.previewColors.bg }}
              >
                <span className="text-2xl">{modelo.emoji}</span>
                <span
                  className="text-xs font-bold ml-2"
                  style={{ color: modelo.previewColors.text }}
                >
                  {t("hf.titulo")}
                </span>
              </div>
              <p className="text-sm font-semibold text-foreground">{modelo.name}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{modelo.description}</p>
              {templateId === modelo.id && (
                <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                  <span className="text-primary-foreground text-xs">✓</span>
                </div>
              )}
            </button>
          ))}

          {/* Templates hospedados na conta MarkupGo do usuário. */}
          <button
            onClick={() => setTemplateId(MARKUPGO_ENGINE_ID)}
            className={cn(
              "relative rounded-xl p-4 border-2 text-left transition-all col-span-2",
              usingMarkupGo
                ? "border-primary bg-primary/10"
                : "border-border bg-accent/20 hover:border-primary/40"
            )}
          >
            <div className="w-full h-16 rounded-lg mb-3 flex items-center justify-center gap-2 overflow-hidden bg-gradient-to-r from-primary/20 via-secondary/20 to-primary/20">
              <span className="text-2xl">🎨</span>
              <span className="text-xs font-bold text-foreground">{t("carrossel.capaConteudoCta")}</span>
            </div>
            <p className="text-sm font-semibold text-foreground">{t("carrossel.meusTemplates")}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t("carrossel.meusTemplatesDescricao")}
            </p>
            {usingMarkupGo && (
              <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                <span className="text-primary-foreground text-xs">✓</span>
              </div>
            )}
          </button>
          </div>
        </details>

        {usingMarkupGo && (
          <div className="mt-2 space-y-2">
            <p className="text-xs text-muted-foreground">
              <Destacado texto={t("carrossel.papelDosTemplates")} />
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="text-xs" onClick={inspectTemplates} disabled={inspecting}>
                {inspecting ? (
                  <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> {t("carrossel.lendoTemplates")}</>
                ) : (
                  <><ScanSearch className="w-3 h-3 mr-1" /> {t("carrossel.verVariaveis")}</>
                )}
              </Button>
            </div>

            {inspection && (
              <div className="rounded-lg border border-border bg-accent/20 p-3 space-y-2 text-xs">
                {SLIDE_KINDS.map((kind) => {
                  const modelo = inspection[kind];
                  if (!modelo) return null;
                  return (
                    <div key={kind}>
                      <p className="font-semibold text-foreground">{SLIDE_KIND_LABELS[kind]}</p>
                      {!modelo.found ? (
                        <p className="text-muted-foreground">
                          {t("carrossel.templateIlegivel", { motivos: modelo.attempts.map((a) => a.status).join(", ") })}
                        </p>
                      ) : (
                        <>
                          <p className="text-muted-foreground break-words">
                            {t("carrossel.variaveis", {
                              lista: modelo.variables.length
                                ? modelo.variables.join(", ")
                                : t("carrossel.nenhumaVariavel"),
                            })}
                          </p>
                          {modelo.imageVariables.length > 0 && (
                            <p className="text-emerald-500 break-words">
                              {t("hf.imagem")}: {modelo.imageVariables.join(", ")}
                            </p>
                          )}
                          {modelo.imageVariables.length === 0 && modelo.hardcodedImages.length > 0 && (
                            <p className="text-amber-500 break-words">
                              {t("carrossel.imagemFixa", { quantas: modelo.hardcodedImages.length })}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
                <p className="text-muted-foreground">
                  {t("carrossel.avisoNomeDeImagem")}
                </p>
              </div>
            )}

            {uploadedImages.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                <Destacado texto={t(uploadedImages.length === 1 ? "carrossel.imagensEntramUma" : "carrossel.imagensEntram", { quantas: uploadedImages.length })} />
              </p>
            ) : (
              <p className="text-xs text-amber-500">
                <Destacado texto={t("carrossel.semImagens")} />
              </p>
            )}
          </div>
        )}
      </div>

      {/* ─── STEP 2: Configuration ─── */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Hash className="w-4 h-4 text-primary" />
          {t("carrossel.configuracao")}
        </h3>

        {(usingDesign || usingHighlight) && (
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">{t("carrossel.formatoExportacao")}</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SLIDE_FORMATS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFormatId(f.id)}
                  className={cn(
                    "rounded-lg border px-2.5 py-2 text-left transition-all",
                    formatId === f.id
                      ? "border-primary bg-primary/10"
                      : "border-border bg-accent/20 hover:border-primary/40"
                  )}
                >
                  <p className="text-xs font-semibold text-foreground">{f.label}</p>
                  <p className="text-[10px] text-muted-foreground">{f.hint}</p>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              Story e Pinterest centralizam a mesma arte sobre um fundo da paleta do tema, sem esticar o
              texto — como levar um post quadrado para o Story.
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">{t("carrossel.slides")}</label>
            <Select value={String(slideCount)} onValueChange={(v) => setSlideCount(Number(v))}>
              <SelectTrigger className="bg-accent/30 border-border">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SLIDE_COUNTS.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {t("carrossel.contagemSlides", { n, meio: n - 2 })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className="text-xs text-muted-foreground mb-1 block">{t("carrossel.corDestaque")}</label>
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
          <label className="text-xs text-muted-foreground mb-1 block">{t("carrossel.tema")}</label>
          <Input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder={t("carrossel.exemploTema")}
            className="bg-accent/30 border-border"
          />
        </div>

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">{t("carrossel.textoCta")}</label>
          <Input
            value={ctaText}
            onChange={(e) => setCtaText(e.target.value)}
            placeholder={t("carrossel.exemploCta")}
            className="bg-accent/30 border-border"
          />
        </div>

        {usingDesign && (
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">
              {t("carrossel.assinatura")}
            </label>
            <Input
              value={brandHandle}
              onChange={(e) => setBrandHandle(e.target.value)}
              placeholder="@suamarca"
              className="bg-accent/30 border-border"
            />
          </div>
        )}

        <div>
          <label className="text-xs text-muted-foreground mb-1 block">{t("carrossel.urlLogo")}</label>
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
        disabled={generating || (!content.trim() && !topic.trim() && !transcript.trim())}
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
                title={t("carrossel.regenerarSlide")}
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
                title={t("carrossel.editarTexto")}
              >
                <Type className="w-4 h-4" />
              </button>
              {slides[previewIdx]?.type === "content" && (
                <button
                  onClick={() => removeSlide(previewIdx)}
                  className="p-1.5 rounded-lg bg-background/80 hover:bg-destructive/20 text-destructive"
                  title={t("carrossel.removerSlide")}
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
                placeholder={t("hf.titulo")}
                className="bg-accent/30 border-border"
              />
              {slides[editingIdx].type !== "cta" && (
                <Textarea
                  value={slides[editingIdx].body || ""}
                  onChange={(e) => updateSlideText(editingIdx, "body", e.target.value)}
                  placeholder={t("carrossel.corpoTexto")}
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
      </>
      )}
    </div>
  );
}
