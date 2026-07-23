import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ScanSearch, Loader2, Search, Link2, Copy, FileText, Check, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  extractFromUrl,
  searchWeb,
  configuredProviders,
  type ScrapeProvider,
  type ScrapeResult,
  type SearchResultItem,
} from "@/services/scrapingService";

const PROVIDER_LABELS: Record<ScrapeProvider, string> = {
  auto: "Automático",
  jina: "Jina AI",
  firecrawl: "Firecrawl",
  tavily: "Tavily",
  exa: "Exa",
};

export default function ScrapingHub() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"extract" | "search">("extract");
  const [provider, setProvider] = useState<ScrapeProvider>("auto");
  const [configured, setConfigured] = useState<Record<string, boolean>>({ jina: true });
  const [target, setTarget] = useState("");
  const [loading, setLoading] = useState(false);
  const [extractResult, setExtractResult] = useState<ScrapeResult | null>(null);
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    configuredProviders().then(setConfigured).catch(() => {});
  }, []);

  const handleRun = async () => {
    const value = target.trim();
    if (!value) {
      toast.error(mode === "extract" ? "Cole o link da página" : "Digite uma palavra-chave ou pergunta");
      return;
    }
    setLoading(true);
    setExtractResult(null);
    setSearchResults([]);
    try {
      if (mode === "extract") {
        const result = await extractFromUrl(value, provider);
        if (!result.content) {
          toast.error("Nenhum conteúdo extraído dessa URL");
        } else {
          setExtractResult(result);
        }
      } else {
        const results = await searchWeb(value, provider);
        if (results.length === 0) toast.error("Nenhum resultado encontrado");
        setSearchResults(results);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao processar", { duration: 9000 });
    } finally {
      setLoading(false);
    }
  };

  const copy = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success("Copiado!");
    setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
  };

  const sendToCompose = (content: string) => {
    navigate("/compose", { state: { scrapedContent: content } });
  };

  const providerOptions: ScrapeProvider[] = ["auto", "jina", "firecrawl", "tavily", "exa"];

  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <ScanSearch className="w-6 h-6 text-primary" />
          Central de Scraping
        </h1>
        <p className="text-muted-foreground text-sm">
          Extraia conteúdo de qualquer página, ou pesquise na web, usando Jina AI, Firecrawl, Tavily ou Exa — depois use o resultado como base para um post.
        </p>
      </div>

      <div className="glass rounded-xl p-5 space-y-4">
        <Tabs value={mode} onValueChange={(v) => setMode(v as "extract" | "search")}>
          <TabsList>
            <TabsTrigger value="extract" className="gap-2"><Link2 className="w-4 h-4" /> Extrair de uma URL</TabsTrigger>
            <TabsTrigger value="search" className="gap-2"><Search className="w-4 h-4" /> Pesquisar na web</TabsTrigger>
          </TabsList>
        </Tabs>

        <div>
          <p className="text-xs text-muted-foreground mb-1.5">Provedor</p>
          <div className="flex flex-wrap gap-2">
            {providerOptions.map((p) => {
              const disabled = p !== "auto" && p !== "jina" && configured[p] === false;
              return (
                <button
                  key={p}
                  onClick={() => !disabled && setProvider(p)}
                  disabled={disabled}
                  title={disabled ? "Configure a chave em Configurações" : undefined}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs transition disabled:opacity-40 disabled:cursor-not-allowed ${
                    provider === p ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"
                  }`}
                >
                  {PROVIDER_LABELS[p]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex gap-2">
          <Input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleRun()}
            placeholder={mode === "extract" ? "https://exemplo.com/artigo" : "Ex: tendências de marketing digital 2026"}
            className="text-sm bg-accent/20 border-border"
          />
          <Button onClick={handleRun} disabled={loading} className="gap-2 shrink-0">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === "extract" ? <Link2 className="w-4 h-4" /> : <Search className="w-4 h-4" />}
            {mode === "extract" ? "Extrair" : "Pesquisar"}
          </Button>
        </div>
      </div>

      {extractResult && (
        <div className="glass rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-foreground">{extractResult.title || extractResult.url}</p>
              <p className="text-[11px] text-muted-foreground">via {PROVIDER_LABELS[extractResult.provider as ScrapeProvider] || extractResult.provider} · {extractResult.url}</p>
            </div>
            <div className="flex gap-2 shrink-0">
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => copy("extract", extractResult.content)}>
                {copiedKey === "extract" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Copiar
              </Button>
              <Button size="sm" className="gap-1.5" onClick={() => sendToCompose(extractResult.content)}>
                <Send className="w-3.5 h-3.5" /> Usar no Criar Post
              </Button>
            </div>
          </div>
          <pre className="text-xs text-foreground/90 whitespace-pre-wrap max-h-96 overflow-y-auto rounded-lg bg-accent/20 border border-border p-3">
            {extractResult.content}
          </pre>
        </div>
      )}

      {searchResults.length > 0 && (
        <div className="space-y-3">
          {searchResults.map((r, i) => (
            <div key={i} className="glass rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">{r.title || r.url}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{r.url}</p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => copy(`s${i}`, r.content)}>
                    {copiedKey === `s${i}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </Button>
                  <Button size="sm" className="gap-1.5" onClick={() => sendToCompose(r.content)}>
                    <FileText className="w-3.5 h-3.5" /> Usar
                  </Button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-4">{r.content}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
