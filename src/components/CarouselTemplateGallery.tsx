import { useMemo, useState } from "react";
import { Check, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useIdioma } from "@/contexts/IdiomaContext";
import { cn } from "@/lib/utils";
import { buildDesignSlide, type DesignTheme } from "../../cf-shared/carouselDesign";
import { buildHighlightSlide, HIGHLIGHT_THEMES } from "../../cf-shared/carouselHighlight";
import { CAROUSEL_TEMPLATES } from "../../cf-shared/carouselTemplates";
import { MARKUPGO_ENGINE_ID } from "../../cf-shared/markupgoTemplates";

const categories = ["all", "editorial", "educational", "classic", "custom"] as const;
const categoryKeys = { all: "carouselGallery.category.all", editorial: "carouselGallery.category.editorial", educational: "carouselGallery.category.educational", classic: "carouselGallery.category.classic", custom: "carouselGallery.category.custom" } as const;
const slideKeys = { cover: "carouselGallery.slide.cover", content: "carouselGallery.slide.content", cta: "carouselGallery.slide.cta" } as const;
const sampleKeys = { cover: "carouselGallery.sample.cover", content: "carouselGallery.sample.content", cta: "carouselGallery.sample.cta" } as const;
type Category = typeof categories[number];

interface Props {
  value: string;
  onChange: (id: string) => void;
  themes: DesignTheme[];
  accentColor: string;
  disabled?: boolean;
}

/** Browsing uses the same local renderers as generation, without AI or uploads. */
export default function CarouselTemplateGallery({ value, onChange, themes, accentColor, disabled }: Props) {
  const { t } = useIdioma();
  const [category, setCategory] = useState<Category>("all");
  const [query, setQuery] = useState("");
  const templates = useMemo(() => [
    ...themes.map((theme) => ({
      id: `design:${theme.id}`, name: theme.name, description: theme.description,
      category: "editorial", bg: theme.bg, ink: theme.ink, accent: theme.accent,
    })),
    ...HIGHLIGHT_THEMES.map((theme) => ({
      id: `highlight:${theme.id}`, name: theme.name, description: theme.description,
      category: "educational", bg: theme.deep, ink: "#ffffff", accent: theme.accent,
    })),
    ...CAROUSEL_TEMPLATES.map((template) => ({
      id: template.id, name: template.name, description: template.description,
      category: "classic", bg: template.previewColors.bg,
      ink: template.previewColors.text, accent: template.previewColors.accent,
    })),
    { id: MARKUPGO_ENGINE_ID, name: t("carrossel.meusTemplates"), description: t("carouselGallery.customHelp"),
      category: "custom", bg: "#172033", ink: "#ffffff", accent: "#a78bfa" },
  ], [themes, t]);
  const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const filtered = templates.filter((item) =>
    (category === "all" || item.category === category) &&
    normalize(`${item.name} ${item.description}`).includes(normalize(query.trim())),
  );
  const selected = templates.find((item) => item.id === value);
  const preview = useMemo(() => {
    if (value === MARKUPGO_ENGINE_ID) return [];
    return (["cover", "content", "cta"] as const).map((type, index) => {
      const opts = {
        type, title: t(sampleKeys[type]), body: t("carouselGallery.sample.body"),
        slideNumber: index + 1, totalSlides: 3, ctaText: t("carouselGallery.sample.cta"), accentColor,
      };
      const theme = themes.find((item) => `design:${item.id}` === value);
      const html = theme ? buildDesignSlide({ ...opts, themeId: theme.id, temaExtra: theme })
        : value.startsWith("highlight:") ? buildHighlightSlide({ ...opts, themeId: value.slice(10) })
        : CAROUSEL_TEMPLATES.find((item) => item.id === value)?.buildSlideHtml(opts) || "";
      const height = value.startsWith("highlight:") ? 1350 : 1080;
      // A sandboxed, fixed-size canvas keeps previews isolated from the app.
      return { type, height: height / 5, document: `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>*{box-sizing:border-box}body{margin:0;overflow:hidden}#slide{width:1080px;height:${height}px;transform:scale(.2);transform-origin:top left}</style></head><body><div id="slide">${html}</div></body></html>` };
    });
  }, [value, themes, accentColor, t]);

  return (
    <div className="min-w-0 space-y-4">
      <div>
        <h3 className="font-semibold">{t("carouselGallery.title")}</h3>
        <p className="text-sm text-muted-foreground">{t("carouselGallery.description", { count: templates.length })}</p>
      </div>
      <div className="relative">
        <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <Input className="pl-9" aria-label={t("carouselGallery.search")} placeholder={t("carouselGallery.search")} value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2" aria-label={t("carouselGallery.categories")}>
        {categories.map((item) => <Button key={item} type="button" size="sm" variant={category === item ? "default" : "outline"} aria-pressed={category === item} onClick={() => setCategory(item)}>{t(categoryKeys[item])}</Button>)}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3" aria-label={t("carouselGallery.title")}>
        {filtered.map((item) => <button key={item.id} type="button" disabled={disabled} aria-pressed={value === item.id} onClick={() => onChange(item.id)} className={cn("relative rounded-xl border-2 p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50", value === item.id ? "border-primary bg-primary/5" : "border-border hover:border-primary/50")}>
          <div className="h-24 rounded-lg p-3 flex flex-col justify-between mb-3" style={{ background: item.bg, color: item.ink }}>
            <span className="text-[10px] uppercase tracking-widest" style={{ color: item.accent }}>01 / 05</span>
            <span className="font-bold text-lg leading-tight">{item.name}</span>
            <span className="h-1 w-10 rounded" style={{ background: item.accent }} />
          </div>
          <span className="block font-medium text-sm pr-5">{item.name}</span>
          <span className="block text-xs text-muted-foreground mt-1">{item.description}</span>
          {value === item.id && <Check className="absolute right-3 bottom-3 w-4 h-4 text-primary" aria-hidden="true" />}
        </button>)}
      </div>
      {filtered.length === 0 && <div className="text-sm text-muted-foreground"><p>{t("carouselGallery.empty")}</p><Button type="button" variant="link" onClick={() => { setQuery(""); setCategory("all"); }}>{t("carouselGallery.reset")}</Button></div>}
      {selected && <div className="rounded-xl border border-border bg-accent/10 p-3 space-y-3">
        <p className="text-sm font-medium" role="status">{t("carouselGallery.selected", { name: selected.name })}</p>
        {preview.length ? <>
          <p className="text-xs text-muted-foreground">{t("carouselGallery.previewHelp")}</p>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {preview.map((slide) => <figure key={slide.type} className="shrink-0">
              <iframe title={t(slideKeys[slide.type])} sandbox="" tabIndex={-1} srcDoc={slide.document} width={216} height={slide.height} className="border-0 rounded-lg pointer-events-none" />
              <figcaption className="text-xs text-muted-foreground mt-2">{t(slideKeys[slide.type])}</figcaption>
            </figure>)}
          </div>
        </> : <p className="text-xs text-muted-foreground">{t("carouselGallery.customPreview")}</p>}
      </div>}
    </div>
  );
}
