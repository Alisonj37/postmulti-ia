import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ScanSearch,
  Loader2,
  Search,
  Link2,
  Copy,
  FileText,
  Check,
  Send,
  Sparkles,
  Pencil,
  Images,
  Globe,
  Newspaper,
  TrendingUp,
  Store,
  AlertTriangle,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import ModelSelector, { getStoredModel } from "@/components/ModelSelector";
import { generatePostFromSource } from "@/services/aiService";
import ImageGeneratorPanel from "@/components/ImageGeneratorPanel";
import CarouselBuilder, { type CarouselSlide } from "@/components/CarouselBuilder";
import {
  extractFromUrl,
  searchWeb,
  configuredProviders,
  type ScrapeProvider,
  type ScrapeResult,
  type SearchResultItem,
  type SearchTopic,
} from "@/services/scrapingService";
import { CabecalhoDaPagina } from "@/components/CascaDaPagina";
import { useIdioma } from "@/contexts/IdiomaContext";

const PROVIDER_LABELS: Record<ScrapeProvider, string> = {
  auto: "Automático",
  jina: "Jina AI",
  firecrawl: "Firecrawl",
  tavily: "Tavily",
  exa: "Exa",
};

/** The three search modes: Tavily and Exa filter natively, the others get a query hint. */
const TOPIC_OPTIONS: { value: SearchTopic; label: string; hint: string; Icon: typeof Globe }[] = [
  { value: "web", label: "Web", hint: "Busca geral na web, sem filtro de categoria.", Icon: Globe },
  { value: "news", label: "Notícias", hint: "Prioriza notícias e informações recentes.", Icon: Newspaper },
  { value: "finance", label: "Finanças", hint: "Prioriza dados de mercado, cotações e relatórios financeiros.", Icon: TrendingUp },
];

const PLATFORM_OPTIONS = [
  { value: "Instagram", label: "Instagram" },
  { value: "Facebook", label: "Facebook" },
  { value: "TikTok", label: "TikTok" },
  { value: "LinkedIn", label: "LinkedIn" },
  { value: "YouTube", label: "YouTube" },
  { value: "X", label: "X (Twitter)" },
  { value: "Pinterest", label: "Pinterest" },
];

export default function ScrapingHub() {
  const navigate = useNavigate();
  const { idioma } = useIdioma();
  const [mode, setMode] = useState<"extract" | "search">("extract");
  const [topic, setTopic] = useState<SearchTopic>("web");
  const [provider, setProvider] = useState<ScrapeProvider>("auto");
  const [configured, setConfigured] = useState<Record<string, boolean>>({});
  const [providersLoaded, setProvidersLoaded] = useState(false);
  const [target, setTarget] = useState("");
  const [loading, setLoading] = useState(false);
  const [extractResult, setExtractResult] = useState<ScrapeResult | null>(null);
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [selectedResults, setSelectedResults] = useState<Set<number>>(new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [platforms, setPlatforms] = useState<Set<string>>(new Set(["Instagram"]));
  const [modelId, setModelId] = useState(getStoredModel);
  const [generating, setGenerating] = useState(false);
  const [generatedPost, setGeneratedPost] = useState<{ content: string; model_used: string } | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [wantCarousel, setWantCarousel] = useState(false);
  const [carouselSlides, setCarouselSlides] = useState<CarouselSlide[]>([]);
  const [carouselImageUrls, setCarouselImageUrls] = useState<string[]>([]);

  useEffect(() => {
    configuredProviders()
      .then(setConfigured)
      .catch(() => {})
      .finally(() => setProvidersLoaded(true));
  }, []);

  const resetResultsAndMedia = () => {
    setExtractResult(null);
    setSearchResults([]);
    setSelectedResults(new Set());
    setGeneratedPost(null);
    setImages([]);
    setImageFile(null);
    setWantCarousel(false);
    setCarouselSlides([]);
    setCarouselImageUrls([]);
  };

  const handleModeChange = (next: string) => {
    const nextMode = next === "search" ? "search" : "extract";
    if (nextMode === mode) return;
    setMode(nextMode);
    setTarget("");
    resetResultsAndMedia();
  };

  // Jina AI's extract (Reader) works without a key, but its search endpoint
  // always requires one — unlike the other three providers, which need a key
  // for both modes.
  const isProviderDisabled = (p: ScrapeProvider) => {
    if (p === "auto") return false;
    if (p === "jina" && mode === "extract") return false;
    if (!providersLoaded) return false;
    return configured[p] === false;
  };

  const hasAnySearchKey = providersLoaded && (configured.jina || configured.firecrawl || configured.tavily || configured.exa);

  // If the mode switch makes the currently selected provider invalid
  // (e.g. Jina AI selected, then switching to "Pesquisar" without a key),
  // fall back to Automático instead of leaving a dead selection.
  useEffect(() => {
    if (providersLoaded && isProviderDisabled(provider)) setProvider("auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, configured, providersLoaded]);

  const handleRun = async () => {
    const value = target.trim();
    if (!value) {
      toast.error(mode === "extract" ? "Cole o link da página" : "Digite uma palavra-chave ou pergunta");
      return;
    }
    if (mode === "search" && providersLoaded && !hasAnySearchKey) {
      toast.error("Configure ao menos uma chave de busca (Jina, Firecrawl, Tavily ou Exa) em Configurações.");
      return;
    }
    setLoading(true);
    resetResultsAndMedia();
    try {
      if (mode === "extract") {
        const result = await extractFromUrl(value, provider);
        if (!result.content) {
          toast.error("Nenhum conteúdo extraído dessa URL");
        } else {
          setExtractResult(result);
        }
      } else {
        const results = await searchWeb(value, provider, topic);
        if (results.length === 0) {
          toast.error("Nenhum resultado encontrado");
        } else {
          setSearchResults(results);
          setSelectedResults(new Set(results.map((_, i) => i)));
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao processar", { duration: 9000 });
    } finally {
      setLoading(false);
    }
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success("Copiado!");
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
    } catch {
      toast.error("Não foi possível copiar automaticamente — selecione o texto manualmente.");
    }
  };

  const sendToCompose = (content: string, withMedia = false) => {
    // When carousel mode was turned off or has no generated slides, fall back
    // to regular uploaded/generated images cleanly.
    const combinedImages = wantCarousel && carouselImageUrls.length > 0 ? carouselImageUrls : images;
    navigate("/compose", {
      state: {
        scrapedContent: content,
        ...(withMedia && combinedImages.length > 0 ? { scrapedImages: combinedImages } : {}),
      },
    });
  };

  const sendToStudio = (content: string, title?: string, url?: string) => {
    navigate("/estudio", { state: { scrapedContent: content, scrapedTitle: title, scrapedUrl: url } });
  };

  const toggleResult = (i: number) =>
    setSelectedResults((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const allSelected = searchResults.length > 0 && selectedResults.size === searchResults.length;
  const toggleAllResults = () => {
    if (allSelected) setSelectedResults(new Set());
    else setSelectedResults(new Set(searchResults.map((_, i) => i)));
  };

  const togglePlatform = (p: string) =>
    setPlatforms((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });

  const buildCombinedSource = (): string => {
    if (mode === "extract" && extractResult) return extractResult.content;
    const chosen = searchResults.filter((_, i) => selectedResults.has(i));
    return chosen
      .map((r) => `Fonte: ${r.title || r.url} (${r.url})\n${r.content}`)
      .join("\n\n---\n\n");
  };

  const handleGeneratePost = async () => {
    const source = buildCombinedSource();
    if (!source.trim()) {
      toast.error("Selecione ao menos um resultado para gerar o post");
      return;
    }
    if (platforms.size === 0) {
      toast.error("Selecione ao menos uma plataforma");
      return;
    }
    setGenerating(true);
    setGeneratedPost(null);
    try {
      const result = await generatePostFromSource(source, [...platforms], modelId, idioma);
      setGeneratedPost(result);
      toast.success("Post gerado! Revise antes de usar.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar post", { duration: 9000 });
    } finally {
      setGenerating(false);
    }
  };

  const providerOptions: ScrapeProvider[] = ["auto", "jina", "firecrawl", "tavily", "exa"];
  const hasResults = mode === "extract" ? Boolean(extractResult) : searchResults.length > 0;
  const canGenerate = mode === "extract" ? Boolean(extractResult?.content) : selectedResults.size > 0;

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-4xl">
      <CabecalhoDaPagina
        titulo="Central de Scraping"
        subtitulo="Extraia conteúdo de qualquer página, ou pesquise na web, usando Jina AI, Firecrawl, Tavily ou Exa — depois gere um post original com IA a partir do resultado."
        Icone={ScanSearch}
      />

      <div className="glass rounded-xl p-5 space-y-4">
        <Tabs value={mode} onValueChange={handleModeChange}>
          <TabsList className="w-full sm:w-auto grid grid-cols-2 sm:inline-grid">
            <TabsTrigger value="extract" className="gap-2"><Link2 className="w-4 h-4 shrink-0" /> Extrair de uma URL</TabsTrigger>
            <TabsTrigger value="search" className="gap-2"><Search className="w-4 h-4 shrink-0" /> Pesquisar na web</TabsTrigger>
          </TabsList>
        </Tabs>

        <div>
          <p className="text-xs text-muted-foreground mb-1.5">Provedor</p>
          <div className="flex flex-wrap gap-2">
            {providerOptions.map((p) => {
              const disabled = isProviderDisabled(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => !disabled && setProvider(p)}
                  disabled={disabled}
                  title={disabled ? "Configure a chave em Configurações" : undefined}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs transition whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                    provider === p ? "border-primary bg-primary/10 text-foreground font-medium" : "border-border text-muted-foreground hover:border-border/80"
                  }`}
                >
                  {PROVIDER_LABELS[p]}
                </button>
              );
            })}
          </div>
          {mode === "search" && (
            <div className="mt-3 space-y-1.5">
              <p className="text-xs text-muted-foreground">Foco da busca</p>
              <div className="flex flex-wrap gap-2">
                {TOPIC_OPTIONS.map((topicOpt) => (
                  <button
                    key={topicOpt.value}
                    type="button"
                    onClick={() => setTopic(topicOpt.value)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                      topic === topicOpt.value
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                    }`}
                  >
                    <topicOpt.Icon className="w-3.5 h-3.5" />
                    {topicOpt.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {TOPIC_OPTIONS.find((topicOpt) => topicOpt.value === topic)?.hint}
              </p>
            </div>
          )}
          {mode === "search" && providersLoaded && !hasAnySearchKey && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <span className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>A pesquisa na web exige ao menos uma chave configurada (Jina, Firecrawl, Tavily ou Exa).</span>
              </span>
              <Link
                to="/settings"
                className="font-medium text-amber-300 underline underline-offset-4 hover:text-amber-100 whitespace-nowrap shrink-0"
              >
                Configurar chave
              </Link>
            </div>
          )}
          {mode === "search" && providersLoaded && hasAnySearchKey && !configured.jina && (
            <p className="text-[11px] text-muted-foreground mt-1.5">
              Jina AI: a extração de URL funciona sem chave, mas a pesquisa na web exige uma chave (mesmo grátis) — por isso está desabilitado aqui.
            </p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <Input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !loading && handleRun()}
            placeholder={mode === "extract" ? "https://exemplo.com/artigo" : "Ex: tendências de marketing digital 2026"}
            className="text-sm bg-accent/20 border-border min-w-0"
          />
          <div className="flex gap-2 shrink-0">
            <Button onClick={handleRun} disabled={loading} className="gap-2 flex-1 sm:flex-initial">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === "extract" ? <Link2 className="w-4 h-4" /> : <Search className="w-4 h-4" />}
              {mode === "extract" ? "Extrair" : "Pesquisar"}
            </Button>
            {hasResults && (
              <Button
                type="button"
                variant="outline"
                onClick={resetResultsAndMedia}
                title="Limpar resultados atuais"
                className="gap-1.5 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
                <span className="sr-only sm:not-sr-only">Limpar</span>
              </Button>
            )}
          </div>
        </div>
      </div>

      {extractResult && (
        <div className="glass rounded-xl p-5 space-y-3 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground break-words">{extractResult.title || extractResult.url}</p>
              <p className="text-[11px] text-muted-foreground break-all">
                via {PROVIDER_LABELS[extractResult.provider as ScrapeProvider] || extractResult.provider} · {extractResult.url}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => copy("extract", extractResult.content)}>
                {copiedKey === "extract" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copiar
              </Button>
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => sendToCompose(extractResult.content)}>
                <Send className="w-3.5 h-3.5" /> Usar texto bruto
              </Button>
              <Button size="sm" className="gap-1.5" onClick={() => sendToStudio(extractResult.content, extractResult.title, extractResult.url)}>
                <Store className="w-3.5 h-3.5" /> Virar artigo
              </Button>
            </div>
          </div>
          <pre className="text-xs text-foreground/90 whitespace-pre-wrap break-words max-h-96 overflow-y-auto rounded-lg bg-accent/20 border border-border p-3">
            {extractResult.content}
          </pre>
        </div>
      )}

      {searchResults.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {selectedResults.size} de {searchResults.length} resultado(s) selecionado(s) como base do post.
            </p>
            <Button type="button" size="sm" variant="ghost" onClick={toggleAllResults} className="h-7 text-xs">
              {allSelected ? "Desmarcar todos" : "Selecionar todos"}
            </Button>
          </div>
          {searchResults.map((r, i) => (
            <div key={i} className="glass rounded-xl p-4 space-y-2 overflow-hidden">
              <div className="flex items-start gap-3">
                <Checkbox checked={selectedResults.has(i)} onCheckedChange={() => toggleResult(i)} className="mt-1 shrink-0" />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground break-words">{r.title || r.url}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{r.url}</p>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label="Copiar conteúdo do resultado"
                        className="gap-1.5"
                        onClick={() => copy(`s${i}`, r.content)}
                      >
                        {copiedKey === `s${i}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </Button>
                      <Button size="sm" variant="outline" className="gap-1.5" onClick={() => sendToCompose(r.content)}>
                        <FileText className="w-3.5 h-3.5" /> Texto bruto
                      </Button>
                      <Button size="sm" className="gap-1.5" onClick={() => sendToStudio(r.content, r.title, r.url)}>
                        <Store className="w-3.5 h-3.5" /> Virar artigo
                      </Button>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-4">{r.content}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {(extractResult || searchResults.length > 0) && (
        <div className="glass rounded-xl p-5 space-y-4">
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" /> Gerar post com IA
          </h3>
          <p className="text-xs text-muted-foreground -mt-2">
            A IA reescreve o material pesquisado com suas próprias palavras (não copia trechos literais), já otimizado para a plataforma escolhida.
          </p>
          <div>
            <p className="text-xs text-muted-foreground mb-1.5">Plataformas (selecione uma ou várias)</p>
            <div className="flex flex-wrap gap-2">
              {PLATFORM_OPTIONS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => togglePlatform(p.value)}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs transition whitespace-nowrap shrink-0 ${
                    platforms.has(p.value) ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-1">Modelo de IA</p>
            <ModelSelector value={modelId} onChange={setModelId} />
          </div>
          <Button onClick={handleGeneratePost} disabled={generating || !canGenerate} className="w-full gap-2">
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {generating ? "Gerando post..." : "Gerar post com IA"}
          </Button>

          {generatedPost && (
            <div className="space-y-4 border-t pt-4" style={{ borderColor: "var(--border-subtle)" }}>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Pencil className="w-3.5 h-3.5" /> Gerado por {generatedPost.model_used} — pode editar antes de usar</p>
                </div>
                <Textarea
                  value={generatedPost.content}
                  onChange={(e) => setGeneratedPost({ ...generatedPost, content: e.target.value })}
                  className="min-h-[180px] text-sm bg-accent/20 border-border"
                />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => copy("generated", generatedPost.content)}>
                    {copiedKey === "generated" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copiar
                  </Button>
                  <Button size="sm" className="gap-1.5 flex-1 min-w-[180px]" onClick={() => sendToCompose(generatedPost.content, true)}>
                    <Send className="w-3.5 h-3.5" /> Usar no Criar Post
                  </Button>
                </div>
              </div>

              <ImageGeneratorPanel
                content={generatedPost.content}
                modelId={modelId}
                postTypes={{}}
                activePlatformKeys={[]}
                images={images}
                onImagesChange={setImages}
                imageFile={imageFile}
                onImageFileChange={setImageFile}
              />

              <div
                className="flex items-center gap-2 cursor-pointer select-none"
                onClick={() => setWantCarousel((v) => !v)}
              >
                <Checkbox checked={wantCarousel} onCheckedChange={(v) => setWantCarousel(Boolean(v))} onClick={(e) => e.stopPropagation()} />
                <p className="text-sm text-foreground flex items-center gap-1.5"><Images className="w-3.5 h-3.5" /> Gerar carrossel de slides (MarkupGo)</p>
              </div>

              {wantCarousel && (
                <div className="glass rounded-xl p-5 space-y-3">
                  <h3 className="font-semibold text-foreground">Carrossel — Design Consistente</h3>
                  <CarouselBuilder
                    content={generatedPost.content}
                    modelId={modelId}
                    onSlidesReady={setCarouselSlides}
                    onImageUrlsChange={setCarouselImageUrls}
                    uploadedImages={images}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
