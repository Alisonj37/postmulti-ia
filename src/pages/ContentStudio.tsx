// Content Studio — artigos de review e artigos comuns, do tema até o site.
//
// Nasceu de dois problemas do mesmo dono: reviews de afiliado que não vendem
// e um site de AdSense com receita fraca. Os dois se resolvem com a mesma
// coisa — volume de artigo bem estruturado e indexável —, então a página tem
// DOIS MODOS em vez de duas páginas. O que muda entre eles é o que o texto
// pode afirmar e se existe CTA de afiliado; o resto (otimização, publicação,
// site de destino) é idêntico.
//
// Nada de motor novo: a pesquisa vem da Central de Scraping, o texto do
// aiService, e a publicação do cliente WordPress. Esta tela é a costura.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Store, Loader2, Sparkles, Send, Globe, Link2, AlertTriangle, Check, Plus, Trash2, Info, ChevronDown, ScanSearch,
  Search, ShieldAlert, Share2, Video, BarChart3, Image as ImageIcon, PenLine, Layers, Settings2, FileText,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { toast } from "sonner";
import ModelSelector, { getStoredModel } from "@/components/ModelSelector";
import {
  generatePrioritizedStudioText,
  getActivePrioritizationPolicy,
  previewStudioPrioritization,
  subscribeToContentStudioMetrics,
} from "@/services/contentStudioMetricsService";
import { extractFromUrl } from "@/services/scrapingService";
import { fetchSites, saveSite, deleteSite, testSite, publishToWordPress, type WordPressSite } from "@/services/wordpressService";
import { getApiKey, setApiKeyLocal } from "@/services/apiKeyService";
import {
  assembleArticleHtml,
  buildContentPrompt,
  findFirsthandClaims,
  parseGeneratedContent,
  sanitizePreviewHtml,
  slugify,
  type ContentMode,
  type ExperienceType,
  type GeneratedContent,
} from "../../cf-shared/contentStudio";
import { DEFAULT_DISCLOSURE, detectMarketplace, ensureDisclosure, resolveAffiliateUrl } from "../../cf-shared/affiliate";
import { hasBlockers, runPreflight, type PreflightIssue } from "../../cf-shared/preflight";
import { evaluateContentQuality } from "../../cf-shared/contentQuality";
import { factsToNotes } from "../../cf-shared/productLookup";
import { buildArticleJsonLd } from "../../cf-shared/schema";
import { buildAuthorBox, templateInstructions, type ArticleTemplate, type EditorialAuthorProfile } from "../../cf-shared/editorialAssets";
import {
  LENGTH_TARGETS,
  buildOutlinePrompt,
  buildSectionPrompt,
  writeSections,
  cleanSectionHtml,
  parseOutline,
  planSectionBudget,
  type ArticleLength,
} from "../../cf-shared/longForm";
import { OUTLINE_MAX_TOKENS, maxTokensForWords } from "../../cf-shared/articleQuota";
import { edgeErrorMessage, fetchApiKeysForEdge, invokeEdgeFunction, type GenerateImageResponse } from "@/services/edgeFunctionDebug";

import { searchProducts, getProductDetails, type ProductCandidate } from "@/services/productLookupService";
import { buildSocialPostPrompt, trimToChannel, type SocialChannel } from "../../cf-shared/socialPost";
import { CabecalhoDaPagina } from "@/components/CascaDaPagina";
import { VIDEO_URL_HELP, buildVideoEmbed } from "../../cf-shared/videoEmbed";
import { buildTrackingScript, type EventSummary } from "../../cf-shared/reviewEvents";
import { extractAsin, extractMlbId } from "../../cf-shared/affiliate";
import { AffiliateLinksPanel } from "@/components/AffiliateLinksPanel";
import { findInCatalog, ambiguousMatches, type AffiliateLink } from "../../cf-shared/affiliateCatalog";
import { apiFetch } from "@/lib/apiClient";
import { ContentAutomationPanel } from "@/components/content-studio/ContentAutomationPanel";
import { ContentBatchPanel } from "@/components/content-studio/ContentBatchPanel";
import { ContentImageRecoveryPanel } from "@/components/content-studio/ContentImageRecoveryPanel";
import { ContentStrategyPanel } from "@/components/content-studio/ContentStrategyPanel";
import { ArtigosPublicadosPanel } from "@/components/content-studio/ArtigosPublicadosPanel";
import { ContentAdvancedAuthoringPanel } from "@/components/content-studio/ContentAdvancedAuthoringPanel";
import { ContentMediaCenterPanel } from "@/components/content-studio/ContentMediaCenterPanel";
import { ContentOperationsPanel } from "@/components/content-studio/ContentOperationsPanel";
import { ContentTechnicalSeoPanel } from "@/components/content-studio/ContentTechnicalSeoPanel";
import { SearchConsolePanel } from "@/components/content-studio/SearchConsolePanel";
import { ContentEditorialAssetsPanel } from "@/components/content-studio/ContentEditorialAssetsPanel";
import { ContentArticleMediaPanel } from "@/components/content-studio/ContentArticleMediaPanel";
import { useIdioma } from "@/contexts/IdiomaContext";
import { generateAIVideo, isKieConfigured } from "@/services/kieai";
import { Destacado } from "@/components/Destacado";
import type { ChaveDeTexto } from "@/lib/i18n";

const AMAZON_TAG_KEY = "amazon_associate_tag";
const DISCLOSURE_KEY = "affiliate_disclosure";

const emptySite = { id: "", label: "", baseUrl: "", username: "", appPassword: "" };

/**
 * As abas do Content Studio, na ordem em que aparecem.
 *
 * "Criar artigo" vem primeiro e é a aba inicial porque é o que a tela existe
 * para fazer — antes disto ela abria com o controle de automações, e o botão
 * de gerar artigo ficava no fim de onze painéis empilhados.
 */
const ABAS = [
  { id: "criar", titulo: "Criar artigo", resumo: "Briefing e publicação", Icone: PenLine },
  { id: "massa", titulo: "Produção em massa", resumo: "Automações e lotes", Icone: Layers },
  { id: "seo", titulo: "SEO e desempenho", resumo: "Estratégia e indexação", Icone: BarChart3 },
  { id: "midia", titulo: "Mídia", resumo: "Stories e imagens", Icone: ImageIcon },
  { id: "artigos", titulo: "Artigos publicados", resumo: "Links para divulgar", Icone: FileText },
  { id: "operacoes", titulo: "Operações", resumo: "Sites e backups", Icone: Settings2 },
] as const;

/**
 * O rótulo de cada tamanho de artigo, por CHAVE de tradução.
 *
 * LENGTH_LABELS, no cf-shared, é texto fixo em português. Aqui só o nome da
 * chave mora no módulo — a tradução acontece na renderização, onde o hook
 * existe. Constante de módulo não pode chamar hook.
 */
const TAMANHOS = {
  curto: "cs.tamanhoCurto",
  padrao: "cs.tamanhoPadrao",
  longo: "cs.tamanhoLongo",
  completo: "cs.tamanhoCompleto",
} as const satisfies Record<ArticleLength, ChaveDeTexto>;

export default function ContentStudio() {
  const { t } = useIdioma();
  const location = useLocation();
  const navigate = useNavigate();

  const [mode, setMode] = useState<ContentMode>("review");
  // Nomes dos produtos do comparativo. Cada um é resolvido no catálogo, do
  // mesmo jeito que o review individual — é o que dá uma CTA por linha.
  const [comparedNames, setComparedNames] = useState<string[]>(["", ""]);
  const [modelId, setModelId] = useState(getStoredModel());
  const [topic, setTopic] = useState("");
  const [keyword, setKeyword] = useState("");
  const [audience, setAudience] = useState("");
  const [experience, setExperience] = useState<ExperienceType>("research");

  // Produto (modo review)
  const [productUrl, setProductUrl] = useState("");
  const [mlAffiliateUrl, setMlAffiliateUrl] = useState("");
  const [productNotes, setProductNotes] = useState("");
  const [reading, setReading] = useState(false);
  const [productQuery, setProductQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<ProductCandidate[]>([]);

  // Catálogo de links do usuário — é o que faz o review dispensar colar URL.
  const [catalog, setCatalog] = useState<AffiliateLink[]>([]);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogHit, setCatalogHit] = useState<AffiliateLink | null>(null);

  const [sourceMaterial, setSourceMaterial] = useState("");
  const [editorialTemplate, setEditorialTemplate] = useState<ArticleTemplate | null>(null);
  const [editorialAuthor, setEditorialAuthor] = useState<EditorialAuthorProfile | null>(null);

  // Configuração de afiliado
  const [amazonTag, setAmazonTag] = useState("");
  const [disclosure, setDisclosure] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [aba, setAba] = useState<string>(ABAS[0].id);

  // Sites
  const [featuredImageUrl, setFeaturedImageUrl] = useState("");
  const [generatingCover, setGeneratingCover] = useState(false);
  const [sites, setSites] = useState<WordPressSite[]>([]);
  const [siteId, setSiteId] = useState("");
  const [siteForm, setSiteForm] = useState(emptySite);
  const [showSiteForm, setShowSiteForm] = useState(false);
  const [savingSite, setSavingSite] = useState(false);
  const [testingSite, setTestingSite] = useState(false);
  const [sitesOpen, setSitesOpen] = useState(false);

  // Geração e publicação
  const [generating, setGenerating] = useState(false);
  const [content, setContent] = useState<GeneratedContent | null>(null);
  const [claims, setClaims] = useState<string[]>([]);
  const [categories, setCategories] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [publishStatus, setPublishStatus] = useState<"draft" | "publish" | "future">("draft");
  const [scheduledAt, setScheduledAt] = useState("");
  const [length, setLength] = useState<ArticleLength>("padrao");
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<{ url: string; status: string } | null>(null);
  // Três modos, e a geração automática ainda não existe: ela custa tempo de
  // máquina e dinheiro por artigo, então não pode ser efeito colateral de
  // clicar em "gerar". Fica anunciada e desligada até ter fase própria.
  // "auto" é o modo que gera o vídeo aqui mesmo. Ele existia como botão
  // desabilitado com a etiqueta "em breve"; agora é um modo de verdade.
  const [videoMode, setVideoMode] = useState<"none" | "link" | "later" | "auto">("none");
  const [videoUrl, setVideoUrl] = useState("");
  const [gerandoVideo, setGerandoVideo] = useState(false);
  const [socialChannel, setSocialChannel] = useState<SocialChannel>("instagram");
  const [socialBusy, setSocialBusy] = useState(false);
  const [stats, setStats] = useState<{ summary: EventSummary; semCliques: { slug: string; title?: string }[]; totalPublicados: number } | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);

  /** Nomes preenchidos, sem repetidos — é o que vale como lista do comparativo. */
  const comparadosLimpos = useMemo(
    () => [...new Set(comparedNames.map((n) => n.trim()).filter(Boolean))],
    [comparedNames],
  );

  const [prioritizationPolicy, setPrioritizationPolicy] = useState(() =>
    getActivePrioritizationPolicy(),
  );

  useEffect(() => {
    return subscribeToContentStudioMetrics(() => {
      setPrioritizationPolicy(getActivePrioritizationPolicy());
    });
  }, []);

  const currentBrief = useMemo(
    () => ({
      mode,
      topic: topic.trim() || (mode === "review" ? "Review de produto" : "Artigo editorial"),
      keyword: keyword.trim() || undefined,
      audience: audience.trim() || undefined,
      experience,
      sourceMaterial:
        [
          sourceMaterial.trim(),
          templateInstructions(editorialTemplate, keyword.trim() || topic.trim()),
        ]
          .filter(Boolean)
          .join("\n\n") || undefined,
      siteName: sites.find((s) => s.id === siteId)?.label,
      product:
        mode === "review"
          ? {
              name: topic.trim(),
              notes: productNotes.trim() || undefined,
              marketplace: productUrl ? detectMarketplace(productUrl) : undefined,
              productUrl: productUrl.trim() || undefined,
            }
          : undefined,
      products: mode === "comparativo" ? comparadosLimpos.map((name) => ({ name })) : undefined,
    }),
    [
      mode,
      topic,
      keyword,
      audience,
      experience,
      sourceMaterial,
      editorialTemplate,
      sites,
      siteId,
      productNotes,
      productUrl,
      comparadosLimpos,
    ],
  );

  const prioritizationPreview = useMemo(
    () => previewStudioPrioritization(currentBrief, modelId, prioritizationPolicy),
    [currentBrief, modelId, prioritizationPolicy],
  );

  const loadSites = useCallback(async () => {
    try {
      const r = await fetchSites();
      setSites(r.sites);
      setSiteId((current) => current || r.sites[0]?.id || "");
    } catch {
      /* sem sites cadastrados ainda é um estado normal */
    }
  }, []);

  useEffect(() => {
    loadSites();
    getApiKey(AMAZON_TAG_KEY).then((v) => setAmazonTag(v || ""));
    getApiKey(DISCLOSURE_KEY).then((v) => setDisclosure(v || ""));
  }, [loadSites]);

  // A Central de Scraping manda a pesquisa pronta por aqui — mesmo caminho que
  // ela já usa para o Criar Post.
  useEffect(() => {
    const state = location.state as { scrapedContent?: string; scrapedTitle?: string; scrapedUrl?: string } | null;
    if (!state?.scrapedContent) return;
    setSourceMaterial(state.scrapedContent);
    if (state.scrapedTitle) setTopic((t) => t || state.scrapedTitle!);
    if (state.scrapedUrl && detectMarketplace(state.scrapedUrl) !== "outro") {
      setProductUrl((u) => u || state.scrapedUrl!);
      setMode("review");
    } else if (state.scrapedContent) {
      setMode("article");
    }
    toast.success("Pesquisa carregada da Central de Scraping");
  }, [location.state]);

  const affiliate = useMemo(() => {
    if (mode !== "review" || !productUrl.trim()) return null;
    return resolveAffiliateUrl(
      { url: productUrl.trim(), affiliateUrl: mlAffiliateUrl.trim() || undefined },
      { amazonTag, disclosure },
    );
  }, [mode, productUrl, mlAffiliateUrl, amazonTag, disclosure]);

  const loadStats = async () => {
    try {
      const res = await apiFetch("/api/review-events");
      if (res.ok) setStats(await res.json());
    } catch {
      /* sem números ainda é o estado normal de quem acabou de começar */
    }
  };

  const saveConfig = async () => {
    setSavingConfig(true);
    try {
      // create_article roda no servidor e lê esta chave do KV do Cloudflare —
      // se o POST falhar em silêncio, a tela mostraria "salvo" enquanto os
      // artigos continuam saindo sem a tag (has_affiliate_url:false), sem
      // ninguém perceber o motivo.
      const tagSynced = await setApiKeyLocal(AMAZON_TAG_KEY, amazonTag.trim());
      const disclosureSynced = await setApiKeyLocal(DISCLOSURE_KEY, disclosure.trim());
      if (tagSynced && disclosureSynced) {
        toast.success(t("cs.configSalva"));
      } else {
        toast.error(t("cs.configNaoSincronizou"), { duration: 14000 });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("cs.erroSalvar"));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveSite = async () => {
    if (!siteForm.label || !siteForm.baseUrl || !siteForm.username) {
      toast.error(t("cs.preenchaSite"));
      return;
    }
    setSavingSite(true);
    try {
      const { warning } = await saveSite({
        id: siteForm.id || undefined,
        label: siteForm.label,
        baseUrl: siteForm.baseUrl,
        username: siteForm.username,
        appPassword: siteForm.appPassword || undefined,
      });
      // Credencial que não conecta é salva assim mesmo, mas com o aviso na
      // cara: descobrir isso só na hora de publicar é pior.
      if (warning) toast.warning(warning, { duration: 12000 });
      else toast.success(t("cs.siteSalvo"));
      setSiteForm(emptySite);
      setShowSiteForm(false);
      loadSites();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("cs.erroSalvarSite"), { duration: 12000 });
    } finally {
      setSavingSite(false);
    }
  };

  const handleTestSite = async (id: string) => {
    setTestingSite(true);
    try {
      const r = await testSite(id);
      if (r.ok) toast.success(t("cs.conectadoComo", { usuario: r.user ?? "" }));
      else toast.error(r.error || t("cs.falhaConectar"), { duration: 12000 });
    } finally {
      setTestingSite(false);
    }
  };

  const handleReadProduct = async () => {
    const url = productUrl.trim();
    if (!url) {
      toast.error(t("cs.coleLinkProduto"));
      return;
    }
    setReading(true);
    try {
      const r = await extractFromUrl(url);
      setProductNotes(r.content.slice(0, 6000));
      if (r.title) setTopic((t) => t || r.title!);
      toast.success(t("cs.paginaLida"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("cs.erroLerPagina"), { duration: 12000 });
    } finally {
      setReading(false);
    }
  };

  // Digitou o nome do produto: o link aparece sozinho, vindo do catálogo.
  //
  // É o coração do pedido "não quero entrar em cada plataforma para pegar o
  // link". Só preenche quando o campo de URL está vazio — nunca sobrescreve
  // uma escolha que a pessoa já fez.
  useEffect(() => {
    if (mode !== "review" || !topic.trim()) {
      setCatalogHit(null);
      return;
    }
    const achado = findInCatalog(catalog, topic);
    setCatalogHit(achado?.entry ?? null);
  }, [mode, topic, catalog]);

  const usarDoCatalogo = (entry: AffiliateLink) => {
    setProductUrl(entry.productUrl);
    if (entry.affiliateUrl) setMlAffiliateUrl(entry.affiliateUrl);
    if (entry.notes && !productNotes.trim()) setProductNotes(entry.notes);
    toast.success(t("cs.linkCarregado", { nome: entry.name }));
  };

  const handleSearchProducts = async () => {
    const term = productQuery.trim();
    if (!term) {
      toast.error(t("cs.digiteBusca"));
      return;
    }
    setSearching(true);
    try {
      const found = await searchProducts(term);
      setCandidates(found);
      if (found.length === 0) toast.info(t("cs.nadaEncontrado"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("cs.erroBusca"), { duration: 12000 });
    } finally {
      setSearching(false);
    }
  };

  /**
   * Escolher um resultado preenche a ficha, não o preço.
   *
   * Preço e foto vêm do provedor, mas ficam fora do texto: o contrato de
   * Associados exige valor atual da fonte oficial, e imagem da Amazon fora dos
   * canais oficiais é risco de conta.
   */
  const handlePickCandidate = async (c: ProductCandidate) => {
    setProductUrl(c.url);
    setTopic(c.title);
    setCandidates([]);
    try {
      const details = await getProductDetails(c.externalId);
      setProductNotes(factsToNotes(details));
      toast.success(t("cs.fichaCarregada"));
    } catch {
      toast.info(t("cs.fichaIncompleta"));
    }
  };

  const handleGenerate = async () => {
    if (!topic.trim()) {
      toast.error(mode === "review" ? t("cs.informeProduto") : t("cs.informeTema"));
      return;
    }
    if (mode === "comparativo" && comparadosLimpos.length < 2) {
      toast.error(t("cs.comparativoMinimo"));
      return;
    }
    setGenerating(true);
    setResult(null);
    try {
      const brief = {
        mode,
        topic: topic.trim(),
        keyword: keyword.trim() || undefined,
        audience: audience.trim() || undefined,
        experience,
        sourceMaterial: [sourceMaterial.trim(), templateInstructions(editorialTemplate, keyword.trim() || topic.trim())].filter(Boolean).join("\n\n") || undefined,
        siteName: sites.find((s) => s.id === siteId)?.label,
        product:
          mode === "review"
            ? {
                name: topic.trim(),
                notes: productNotes.trim() || undefined,
                marketplace: productUrl ? detectMarketplace(productUrl) : undefined,
                productUrl: productUrl.trim() || undefined,
              }
            : undefined,
        products: mode === "comparativo" ? comparadosLimpos.map((name) => ({ name })) : undefined,
      };
      const seoAeoEnabled = prioritizationPreview.intent.seoAeoEnabled;
      const fullPromptBaseline = buildContentPrompt(brief, { seoAeoEnabled: true });
      const prompt = buildContentPrompt(brief, {
        prioritizeByIntent: true,
        seoAeoEnabled,
      });

      let parsed;
      if (length === "curto") {
        const res = await generatePrioritizedStudioText({
          brief,
          stage: "article",
          prompt,
          fullPromptLengthEstimate: fullPromptBaseline.length,
          requestedModel: modelId,
          baseMaxTokens: maxTokensForWords(LENGTH_TARGETS[length]),
        });
        parsed = parseGeneratedContent(res.content);
      } else {
        // Pauta primeiro, seções depois: uma chamada só para 3.000 palavras é
        // cortada no meio e as últimas seções repetem as primeiras.
        const budget = planSectionBudget(LENGTH_TARGETS[length]);
        setProgress(t("cs.montandoPauta"));
        const fullOutlineBaseline = buildOutlinePrompt(brief, LENGTH_TARGETS[length], budget.count, {
          seoAeoEnabled: true,
        });
        const outlinePrompt = buildOutlinePrompt(brief, LENGTH_TARGETS[length], budget.count, {
          prioritizeByIntent: true,
          seoAeoEnabled,
        });
        const outlineRes = await generatePrioritizedStudioText({
          brief,
          stage: "outline",
          prompt: outlinePrompt,
          fullPromptLengthEstimate: fullOutlineBaseline.length,
          requestedModel: modelId,
          baseMaxTokens: OUTLINE_MAX_TOKENS,
        });
        const plan = parseOutline(outlineRes.content, budget.wordsEach);

        // Em paralelo, algumas de cada vez. O contador conta o que TERMINOU,
        // não o que começou: com várias no ar ao mesmo tempo, "escrevendo a
        // seção 3" não quer mais dizer nada.
        let prontas = 0;
        setProgress(t("cs.escrevendoSecoes", { quantas: plan.sections.length }));
        const partes = await writeSections(
          plan,
          async (i) => {
            const fullSectionBaseline = buildSectionPrompt(brief, plan, i, {
              seoAeoEnabled: true,
            });
            const sectionPrompt = buildSectionPrompt(brief, plan, i, {
              prioritizeByIntent: true,
              seoAeoEnabled,
            });
            const secRes = await generatePrioritizedStudioText({
              brief,
              stage: "section",
              prompt: sectionPrompt,
              fullPromptLengthEstimate: fullSectionBaseline.length,
              requestedModel: modelId,
              baseMaxTokens: maxTokensForWords(plan.sections[i].targetWords),
            });
            const html = cleanSectionHtml(secRes.content);
            setProgress(t("cs.secoesProntas", { prontas: ++prontas, total: plan.sections.length }));
            return html;
          },
          // Uma seção que falha não derruba o artigo, mas some do texto —
          // então precisa aparecer, não sumir junto.
          (heading, motivo) => toast.warning(t("cs.secaoFalhou", { titulo: heading, motivo })),
        );
        if (partes.length === 0) throw new Error(t("cs.nenhumaSecao"));

        parsed = {
          title: plan.title,
          metaTitle: plan.metaTitle,
          metaDescription: plan.metaDescription,
          slug: plan.slug || slugify(plan.title),
          quickAnswer: plan.quickAnswer,
          bodyHtml: partes.join("\n\n"),
          faq: plan.faq,
          tags: plan.tags,
          focusKeyword: plan.focusKeyword,
          keyTakeaways: plan.keyTakeaways,
          imagePrompt: plan.imagePrompt,
          imageAlt: plan.imageAlt,
          review: plan.review,
          comparison: plan.comparison,
        };
      }
      setContent(parsed);
      setProgress("");

      // A trava do §5.4: análise por pesquisa não pode dizer que testou.
      const found =
        mode === "review" || mode === "comparativo"
          ? findFirsthandClaims(`${parsed.bodyHtml} ${parsed.quickAnswer}`, experience)
          : [];
      setClaims(found);
      if (found.length > 0) {
        toast.warning(t("cs.avisoTestePessoal", { trechos: found.join(", ") }), { duration: 14000 });
      } else {
        toast.success(t("cs.artigoGerado"));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("cs.erroGerar"), { duration: 12000 });
    } finally {
      setGenerating(false);
      setProgress("");
    }
  };

  /**
   * Gera o vídeo do artigo, de verdade.
   *
   * Este botão existia DESABILITADO, com a etiqueta "em breve" — uma promessa
   * que a tela fazia e não cumpria. O motor já existia (`generateAIVideo`, o
   * mesmo que o Estúdio de Vídeo usa): só não estava ligado aqui.
   *
   * O prompt sai do TEMA, e não do artigo pronto: assim dá para gerar o vídeo
   * enquanto o texto ainda está sendo escrito, em vez de esperar as duas
   * coisas em série.
   */
  const handleGerarVideo = async () => {
    const tema = topic.trim();
    if (!tema) {
      toast.error(t("cs.videoPrecisaTema"));
      return;
    }
    // A chave é do cliente, e o crédito também: sem ela, dizer o que falta é
    // melhor do que deixar a chamada falhar com erro do provedor.
    if (!(await isKieConfigured())) {
      toast.error(t("cs.videoPrecisaKie"), { duration: 10000 });
      return;
    }
    setGerandoVideo(true);
    try {
      const url = await generateAIVideo({
        prompt: [tema, keyword.trim(), "cinematic, professional, no text overlay"].filter(Boolean).join(". "),
        aspectRatio: "16:9",
      });
      // Cai no MESMO caminho do modo "colar link": o vídeo gerado é um .mp4
      // como qualquer outro, e reaproveitar o caminho evita um segundo jeito
      // de encaixar vídeo no artigo.
      setVideoUrl(url);
      toast.success(t("cs.videoGerado"));
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("cs.erroGerarVideo"), { duration: 12000 });
    } finally {
      setGerandoVideo(false);
    }
  };

  const videoEmbed = useMemo(
    // "auto" entra aqui JUNTO com "link": o vídeo gerado é um .mp4 como
    // qualquer outro. Sem esta linha o vídeo seria gerado, apareceria na
    // prévia do painel e NÃO entraria no artigo — o motor ligado a nada.
    () => ((videoMode === "link" || videoMode === "auto") && videoUrl.trim() ? buildVideoEmbed(videoUrl) : null),
    [videoMode, videoUrl],
  );

  /**
   * Capa do artigo.
   *
   * Sem imagem destacada o post sai com um retângulo cinza no Discover, no
   * compartilhamento e na home do site. O prompt vem do próprio artigo, então
   * a capa fala do assunto em vez de ser um genérico bonito.
   */
  const handleGenerateCover = async () => {
    if (!content) return;
    const hasVisualPrompt = Boolean(content.imagePrompt?.trim());
    const prompt = content.imagePrompt || content.title;
    setGeneratingCover(true);
    try {
      const apiKeys = await fetchApiKeysForEdge();
      const { data, error } = await invokeEdgeFunction<GenerateImageResponse>("generate-image", {
        prompt,
        rawPrompt: hasVisualPrompt,
        quantity: 1,
        aspectRatio: "16:9",
        engine: "workers-ai",
        ...apiKeys,
      });
      if (error) throw new Error(edgeErrorMessage(error, t("cs.erroGerarCapa")));
      if (data?.error) throw new Error(data.error);
      const url = data?.imageUrls?.[0] || data?.imageUrl;
      if (!url) throw new Error(t("cs.geracaoSemImagem"));
      setFeaturedImageUrl(url);
      toast.success(t("cs.capaGerada"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("cs.erroGerarCapa"), { duration: 12000 });
    } finally {
      setGeneratingCover(false);
    }
  };

  /**
   * Link de afiliado de cada produto do comparativo, casado pelo nome.
   *
   * Usa o mesmo catálogo do review individual: sem isso a tabela sairia com
   * uma coluna "onde comprar" vazia, que é o ponto inteiro do comparativo.
   */
  const comparedLinks = useMemo(() => {
    if (mode !== "comparativo") return undefined;
    const mapa: Record<string, { ctaUrl?: string; ctaLabel?: string; imageUrl?: string }> = {};
    for (const nome of comparadosLimpos) {
      const achado = findInCatalog(catalog, nome);
      if (!achado) {
        mapa[nome] = {};
        continue;
      }
      const r = resolveAffiliateUrl(
        { url: achado.entry.productUrl, affiliateUrl: achado.entry.affiliateUrl, fromCatalog: true },
        { amazonTag: amazonTag.trim() || undefined, disclosure },
      );
      mapa[nome] = {
        // Link sem rastreio não vira botão: mandaria o leitor à loja sem pagar
        // comissão, que é o pior resultado num artigo monetizado.
        ctaUrl: r.problem ? undefined : r.url,
        ctaLabel: r.marketplace === "amazon" ? t("cs.verNaAmazon") : t("cs.verPreco"),
        imageUrl: achado.entry.imageUrl,
      };
    }
    return mapa;
    // `t` entra nas dependências porque o rótulo do botão de compra sai
    // daqui: trocar de idioma tem que reescrever "Ver na Amazon" na prévia.
  }, [mode, comparadosLimpos, catalog, amazonTag, disclosure, t]);

  const finalHtml = useMemo(() => {
    if (!content) return "";
    // A divulgação entra JÁ na prévia, e não só no servidor: quem revisa
    // precisa ver o artigo como ele vai sair, e o preflight precisa poder
    // conferir que ela existe. ensureDisclosure é idempotente, então a
    // aplicação no servidor continua valendo como rede de segurança para
    // qualquer caminho que não passe por esta tela.
    const html = assembleArticleHtml(content, {
      ctaUrl: affiliate?.url,
      ctaLabel: affiliate?.marketplace === "amazon" ? t("cs.verPrecoAmazon") : t("cs.verNoMl"),
      ctaProblem: affiliate?.problem,
      videoHtml: videoEmbed?.html,
      videoPending: videoMode === "later",
      // O endpoint é absoluto porque o script roda no site do usuário, fora
      // do domínio do app — caminho relativo bateria no WordPress dele.
      trackingScript: buildTrackingScript({
        endpoint: `${window.location.origin}/api/review-events`,
        siteId,
        slug: content.slug,
        productId: extractAsin(productUrl) || extractMlbId(productUrl) || undefined,
        marketplace: affiliate?.marketplace,
      }),
      // O grafo completo (Article + FAQPage + trilha), e não só o FAQ solto:
      // sem Article não há autor, data nem imagem declarada, que é o que a
      // busca e os mecanismos de resposta leem antes do texto.
      jsonLd: buildArticleJsonLd({
        headline: content.title,
        description: content.metaDescription,
        imageUrl: featuredImageUrl || undefined,
        datePublished: new Date().toISOString(),
        authorName: editorialAuthor?.name || undefined,
        authorUrl: editorialAuthor?.linkedinUrl || undefined,
        authorJobTitle: editorialAuthor?.expertise || undefined,
        authorDescription: editorialAuthor?.bio || undefined,
        authorSameAs: editorialAuthor?.linkedinUrl ? [editorialAuthor.linkedinUrl] : undefined,
        authorCredentials: editorialAuthor?.credentials || undefined,
        siteName: sites.find((s) => s.id === siteId)?.label,
        siteUrl: sites.find((s) => s.id === siteId)?.baseUrl,
        keywords: content.tags,
        faq: content.faq,
        wordCount: content.bodyHtml.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length,
      }),
      // Habilita os dados estruturados de Review (a estrela na busca) — só no
      // modo review, onde existe produto avaliado e nota.
      productName: mode === "review" ? topic.trim() || undefined : undefined,
      publisher: sites.find((s) => s.id === siteId)?.label,
      comparedLinks,
    });
    const withAuthor = html + buildAuthorBox(editorialAuthor);
    return mode === "review" || mode === "comparativo" ? ensureDisclosure(withAuthor, disclosure) : withAuthor;
  }, [content, affiliate, mode, disclosure, videoEmbed, videoMode, siteId, productUrl, featuredImageUrl, sites, topic, comparedLinks, editorialAuthor, t]);


  const preflight: PreflightIssue[] = useMemo(() => {
    if (!content) return [];
    return runPreflight({
      mode,
      experience,
      title: content.title,
      html: finalHtml,
      siteId,
      affiliateProblem: affiliate?.problem,
      monetized: mode === "review" || mode === "comparativo",
      metaDescription: content.metaDescription,
    });
  }, [content, finalHtml, mode, experience, siteId, affiliate]);

  const qualityReport = useMemo(() => {
    if (!content) return null;
    return evaluateContentQuality({
      mode,
      experience,
      title: content.title,
      metaTitle: content.metaTitle,
      metaDescription: content.metaDescription,
      focusKeyword: content.focusKeyword,
      quickAnswer: content.quickAnswer,
      keyTakeaways: content.keyTakeaways,
      faq: content.faq,
      bodyHtml: content.bodyHtml,
      finalHtml,
      featuredImageUrl,
      imageAlt: content.imageAlt,
      sourceMaterial,
    });
  }, [content, mode, experience, finalHtml, featuredImageUrl, sourceMaterial]);

  const blocked = hasBlockers(preflight) || qualityReport?.status === "blocked";

  /**
   * Gera o post da rede escolhida e leva para o Publicar Direto.
   *
   * O texto NÃO é o mesmo em toda rede de propósito: o Instagram não tem link
   * clicável na legenda, então mandar a mesma chamada para todas produz posts
   * que pedem uma ação impossível em metade delas.
   */
  const handleSocialPost = async () => {
    if (!content) return;
    setSocialBusy(true);
    try {
      const prompt = buildSocialPostPrompt({
        channel: socialChannel,
        articleTitle: content.title,
        summary: content.quickAnswer || content.metaDescription,
        productName: mode === "review" ? topic : undefined,
        ctaUrl: affiliate?.url,
        ctaProblem: affiliate?.problem,
      });
      const { content: raw } = await generatePrioritizedStudioText({
        brief: currentBrief,
        stage: "social",
        prompt,
        requestedModel: modelId,
        baseMaxTokens: 900,
      });
      navigate("/publicar-direto", { state: { scrapedContent: trimToChannel(raw, socialChannel) } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("cs.erroGerarPost"), { duration: 12000 });
    } finally {
      setSocialBusy(false);
    }
  };

  const handlePublish = async () => {
    if (!content) return;
    if (!siteId) {
      toast.error(t("cs.escolhaDestino"));
      return;
    }
    // O preflight não é decoração: com bloqueio pendente a publicação para
    // aqui, no cliente e de novo no servidor (que aplica a divulgação).
    if (blocked) {
      toast.error(t("cs.resolvaBloqueios"));
      return;
    }
    if (publishStatus === "future") {
      const quando = new Date(scheduledAt);
      if (!scheduledAt || Number.isNaN(quando.getTime())) {
        toast.error(t("cs.escolhaDataHora"));
        return;
      }
      if (quando.getTime() < Date.now() + 60_000) {
        toast.error(t("cs.agendeComAntecedencia"));
        return;
      }
    }
    setPublishing(true);
    try {
      const r = await publishToWordPress({
        siteId,
        title: content.title,
        contentHtml: finalHtml,
        excerpt: content.metaDescription,
        slug: content.slug,
        status: publishStatus,
        scheduledAt: publishStatus === "future" && scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
        categories: categories.split(",").map((c) => c.trim()).filter(Boolean),
        tags: content.tags,
        affiliate: mode === "review" || mode === "comparativo",
        disclosure,
        featuredImageUrl: featuredImageUrl || undefined,
        // Os campos do plugin de SEO: sem eles o Rank Math fica vazio e
        // inventa título e descrição a partir do texto.
        metaTitle: content.metaTitle,
        focusKeyword: content.focusKeyword,
        // O servidor recalcula a qualidade; estes campos só dão contexto para
        // repetir a mesma política fora do navegador.
        mode,
        experience,
        quickAnswer: content.quickAnswer,
        keyTakeaways: content.keyTakeaways,
        sourceMaterial: sourceMaterial.trim() || undefined,
      });
      if (r.url) {
        setResult({ url: r.url, status: r.status || publishStatus });
        toast.success(
          publishStatus === "draft"
            ? t("cs.rascunhoCriadoSite")
            : publishStatus === "future"
              ? t("cs.artigoAgendado")
              : t("cs.artigoPublicado"),
        );
      }
      (r.warnings || []).forEach((w) => toast.warning(w, { duration: 10000 }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("comum.erroPublicar"), { duration: 14000 });
    } finally {
      setPublishing(false);
    }
  };

  const [subAbaCriar, setSubAbaCriar] = useState<"redacao" | "auxiliares" | "midia_artigo">("redacao");
  const [subAbaMassa, setSubAbaMassa] = useState<"automacao" | "lote">("automacao");
  const [subAbaSeo, setSubAbaSeo] = useState<"estrategia" | "tecnico" | "gsc">("estrategia");
  const [subAbaMidia, setSubAbaMidia] = useState<"central" | "recuperacao">("central");
  const [subAbaOperacoes, setSubAbaOperacoes] = useState<"clone_ops" | "sites_wp" | "estatisticas">("clone_ops");

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-6xl mx-auto">
      <CabecalhoDaPagina
        titulo="Content Studio"
        subtitulo={t("cs.subtitulo")}
        Icone={Store}
      />

      {/* Faixa de Resumo Profissional do Estúdio */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setAba("operacoes");
            setSubAbaOperacoes("sites_wp");
            setSitesOpen(true);
          }}
          className="flex items-center justify-between rounded-xl border border-border/80 bg-card/60 px-4 py-3 text-left hover:border-primary/50 transition"
        >
          <div className="min-w-0">
            <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">WordPress Conectados</span>
            <span className="text-sm font-semibold text-foreground truncate">
              {t("cs.sitesWordpress", { quantos: sites.length })}
            </span>
          </div>
          <Globe className="w-4 h-4 text-primary shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => {
            setAba("criar");
            setSubAbaCriar("redacao");
            setMode("review");
            setCatalogOpen(true);
          }}
          className="flex items-center justify-between rounded-xl border border-border/80 bg-card/60 px-4 py-3 text-left hover:border-primary/50 transition"
        >
          <div className="min-w-0">
            <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Catálogo Monetizado</span>
            <span className="text-sm font-semibold text-foreground truncate">
              {t("cs.meusLinks", { quantos: catalog.length })}
            </span>
          </div>
          <Link2 className="w-4 h-4 text-primary shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => navigate("/settings")}
          className="flex items-center justify-between rounded-xl border border-border/80 bg-card/60 px-4 py-3 text-left hover:border-primary/50 transition"
        >
          <div className="min-w-0">
            <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Motor Editorial &amp; Cache</span>
            <span className="text-sm font-semibold text-emerald-400 truncate">
              Score {prioritizationPreview.intent.score}/100 · Cache {prioritizationPolicy.cacheEnabled ? "ON" : "OFF"}
            </span>
          </div>
          <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
        </button>
      </div>

      <Tabs value={aba} onValueChange={setAba} className="space-y-5">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-2 bg-transparent p-0 lg:grid-cols-6">
          {ABAS.map(({ id, titulo, resumo, Icone }) => (
            <TabsTrigger
              key={id}
              value={id}
              className="h-auto justify-start gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-left data-[state=active]:border-primary data-[state=active]:bg-primary/10"
            >
              <Icone className="h-4 w-4 shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold leading-tight">{titulo}</span>
                <span className="block truncate text-[11px] font-normal text-muted-foreground">{resumo}</span>
              </span>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="massa" className="mt-0 space-y-4">
          <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-card/60 p-2">
            <button
              type="button"
              onClick={() => setSubAbaMassa("automacao")}
              className={`flex-1 min-w-[180px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaMassa === "automacao"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              ⚡ Automação Contínua (Piloto Automático)
            </button>
            <button
              type="button"
              onClick={() => setSubAbaMassa("lote")}
              className={`flex-1 min-w-[180px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaMassa === "lote"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              📚 Produção em Lote (Fila de Títulos)
            </button>
          </div>

          {subAbaMassa === "automacao" ? (
            <ContentAutomationPanel sites={sites} />
          ) : (
            <ContentBatchPanel sites={sites} />
          )}
        </TabsContent>

        <TabsContent value="seo" className="mt-0 space-y-4">
          <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-card/60 p-2">
            <button
              type="button"
              onClick={() => setSubAbaSeo("estrategia")}
              className={`flex-1 min-w-[160px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaSeo === "estrategia"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              🧭 Estratégia &amp; Pauta IA
            </button>
            <button
              type="button"
              onClick={() => setSubAbaSeo("tecnico")}
              className={`flex-1 min-w-[160px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaSeo === "tecnico"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              🛠️ Auditoria &amp; SEO Técnico
            </button>
            <button
              type="button"
              onClick={() => setSubAbaSeo("gsc")}
              className={`flex-1 min-w-[160px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaSeo === "gsc"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              📈 Google Search Console
            </button>
          </div>

          {subAbaSeo === "estrategia" && <ContentStrategyPanel sites={sites} modelId={modelId} />}
          {subAbaSeo === "tecnico" && <ContentTechnicalSeoPanel sites={sites} />}
          {subAbaSeo === "gsc" && <SearchConsolePanel />}
        </TabsContent>

        <TabsContent value="midia" className="mt-0 space-y-4">
          <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-card/60 p-2">
            <button
              type="button"
              onClick={() => setSubAbaMidia("central")}
              className={`flex-1 min-w-[180px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaMidia === "central"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              🎨 Central de Mídia &amp; Web Stories
            </button>
            <button
              type="button"
              onClick={() => setSubAbaMidia("recuperacao")}
              className={`flex-1 min-w-[180px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaMidia === "recuperacao"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              🩹 Recuperação de Imagens nos Posts
            </button>
          </div>

          {subAbaMidia === "central" ? (
            <ContentMediaCenterPanel sites={sites} modelId={modelId} />
          ) : (
            <ContentImageRecoveryPanel sites={sites} />
          )}
        </TabsContent>

        <TabsContent value="artigos" className="mt-0 space-y-5">
          <ArtigosPublicadosPanel />
        </TabsContent>

        <TabsContent value="operacoes" className="mt-0 space-y-4">
          <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-card/60 p-2">
            <button
              type="button"
              onClick={() => setSubAbaOperacoes("clone_ops")}
              className={`flex-1 min-w-[170px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaOperacoes === "clone_ops"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              🛡️ Backup, Clone &amp; Operações WP
            </button>
            <button
              type="button"
              onClick={() => {
                setSubAbaOperacoes("sites_wp");
                setSitesOpen(true);
                setConfigOpen(true);
              }}
              className={`flex-1 min-w-[170px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaOperacoes === "sites_wp"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              🌐 Sites WordPress &amp; Afiliados ({sites.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSubAbaOperacoes("estatisticas");
                setStatsOpen(true);
                loadStats();
              }}
              className={`flex-1 min-w-[170px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaOperacoes === "estatisticas"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              📊 Desempenho &amp; Cliques nos Links
            </button>
          </div>

          {subAbaOperacoes === "clone_ops" && <ContentOperationsPanel sites={sites} />}

          {subAbaOperacoes === "sites_wp" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              {/* ── Sites WordPress */}
              <Collapsible open={sitesOpen} onOpenChange={setSitesOpen} className="space-y-2">
                <CollapsibleTrigger asChild>
                  <Button variant="outline" size="sm" className="w-full justify-between gap-2 text-xs h-9">
                    <span className="flex items-center gap-2">
                      <Globe className="w-4 h-4 text-primary" />
                      {t("cs.sitesWordpress", { quantos: sites.length })}
                    </span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${sitesOpen ? "rotate-180" : ""}`} />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="glass rounded-xl p-4 space-y-3">
                    {sites.map((s) => (
                      <div key={s.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-border">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{s.label}</p>
                          <p className="text-[11px] text-muted-foreground truncate">{s.baseUrl} · {s.username}</p>
                        </div>
                        <div className="flex gap-1 shrink-0">
                          <Button size="sm" variant="outline" disabled={testingSite} onClick={() => handleTestSite(s.id)}>
                            {testingSite ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              await deleteSite(s.id);
                              toast.success(t("cs.siteRemovido"));
                              loadSites();
                            }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}

                    {showSiteForm ? (
                      <div className="rounded-lg border border-border p-3 space-y-2">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          <div>
                            <Label className="text-xs">{t("cs.nome")}</Label>
                            <Input value={siteForm.label} onChange={(e) => setSiteForm({ ...siteForm, label: e.target.value })} placeholder={t("cs.exemploBlog")} className="text-sm bg-accent/20 border-border" />
                          </div>
                          <div>
                            <Label className="text-xs">{t("cs.endereco")}</Label>
                            <Input value={siteForm.baseUrl} onChange={(e) => setSiteForm({ ...siteForm, baseUrl: e.target.value })} placeholder="https://meusite.com.br" className="text-sm bg-accent/20 border-border" />
                          </div>
                          <div>
                            <Label className="text-xs">{t("cs.usuarioWp")}</Label>
                            <Input value={siteForm.username} onChange={(e) => setSiteForm({ ...siteForm, username: e.target.value })} placeholder="admin" className="text-sm bg-accent/20 border-border" />
                          </div>
                          <div>
                            <Label className="text-xs">{t("cs.senhaApp")}</Label>
                            <Input type="password" value={siteForm.appPassword} onChange={(e) => setSiteForm({ ...siteForm, appPassword: e.target.value })} placeholder="abcd EFGH ijkl MNOP" className="text-sm bg-accent/20 border-border" />
                          </div>
                        </div>
                        <p className="text-[11px] text-muted-foreground flex gap-1.5">
                          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-blue-400" />
                          <Destacado texto={t("cs.ajudaSenhaApp")} />
                        </p>
                        <div className="flex gap-2">
                          <Button size="sm" onClick={handleSaveSite} disabled={savingSite} className="gap-2">
                            {savingSite ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                            {t("cs.salvarSite")}
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => { setShowSiteForm(false); setSiteForm(emptySite); }}>
                            {t("comum.cancelar")}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button size="sm" variant="outline" className="gap-1" onClick={() => setShowSiteForm(true)}>
                        <Plus className="w-4 h-4" /> {t("cs.adicionarSite")}
                      </Button>
                    )}
                  </div>
                </CollapsibleContent>
              </Collapsible>

              {/* ── Configuração de afiliado */}
              <Collapsible open={configOpen} onOpenChange={setConfigOpen} className="space-y-2">
                <CollapsibleTrigger asChild>
                  <Button variant="outline" size="sm" className="w-full justify-between gap-2 text-xs h-9">
                    <span className="flex items-center gap-2">
                      <Link2 className="w-4 h-4 text-primary" />
                      {t("cs.configAfiliado")}
                    </span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${configOpen ? "rotate-180" : ""}`} />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="glass rounded-xl p-4 space-y-3">
                    <div>
                      <Label className="text-xs">{t("cs.tagAmazon")}</Label>
                      <Input value={amazonTag} onChange={(e) => setAmazonTag(e.target.value)} placeholder="seusite-20" className="text-sm bg-accent/20 border-border" />
                    </div>
                    <div>
                      <Label className="text-xs">{t("cs.textoDivulgacao")}</Label>
                      <Textarea
                        value={disclosure}
                        onChange={(e) => setDisclosure(e.target.value)}
                        placeholder={DEFAULT_DISCLOSURE}
                        className="min-h-[70px] text-sm bg-accent/20 border-border"
                      />
                      <p className="text-[11px] text-muted-foreground mt-1">
                        {t("cs.ajudaDivulgacao")}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border/60 p-2.5">
                      <p className="text-xs font-medium text-foreground mb-1">{t("cs.mercadoLivre")}</p>
                      <p className="text-[11px] text-muted-foreground">
                        <Destacado texto={t("cs.ajudaMercadoLivre")} />
                      </p>
                    </div>
                    <Button size="sm" onClick={saveConfig} disabled={savingConfig} className="gap-2">
                      {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                      {t("cs.salvarConfig")}
                    </Button>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>
          )}

          {subAbaOperacoes === "estatisticas" && (
            <Collapsible
              open={statsOpen}
              onOpenChange={(open) => {
                setStatsOpen(open);
                if (open) loadStats();
              }}
            >
              <CollapsibleTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2 text-xs">
                  <BarChart3 className="w-4 h-4 text-primary" />
                  {t("cs.desempenhoLinks")}
                  <ChevronDown className={`w-4 h-4 transition-transform ${statsOpen ? "rotate-180" : ""}`} />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2">
                <div className="glass rounded-xl p-4 space-y-3">
                  {!stats ? (
                    <p className="text-xs text-muted-foreground">{t("comum.carregando")}</p>
                  ) : stats.summary.totalClicks === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {t("cs.semCliquesAinda")}
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-4">
                        <div>
                          <p className="text-2xl font-bold text-foreground">{stats.summary.totalClicks}</p>
                          <p className="text-[11px] text-muted-foreground">{t("cs.cliquesTotal")}</p>
                        </div>
                        <div>
                          <p className="text-2xl font-bold text-foreground">{stats.summary.clicksLast30Days}</p>
                          <p className="text-[11px] text-muted-foreground">{t("cs.ultimos30")}</p>
                        </div>
                        <div>
                          <p className="text-2xl font-bold text-foreground">{stats.totalPublicados}</p>
                          <p className="text-[11px] text-muted-foreground">{t("cs.artigosPublicados")}</p>
                        </div>
                      </div>

                      {stats.summary.byProduct.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-foreground mb-1">{t("cs.produtosMaisClique")}</p>
                          {stats.summary.byProduct.slice(0, 5).map((p) => (
                            <p key={`${p.marketplace}:${p.productId}`} className="text-[11px] text-muted-foreground">
                              {p.productId} {p.marketplace ? `· ${p.marketplace}` : ""} — {p.clicks}
                            </p>
                          ))}
                        </div>
                      )}

                      {stats.summary.byArticle.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-foreground mb-1">{t("cs.artigosMaisClique")}</p>
                          {stats.summary.byArticle.slice(0, 5).map((a) => (
                            <p key={`${a.siteId}:${a.slug}`} className="text-[11px] text-muted-foreground">/{a.slug} — {a.clicks}</p>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {stats && stats.semCliques.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-amber-400 mb-1">{t("cs.publicadosSemClique")}</p>
                      {stats.semCliques.slice(0, 5).map((a) => (
                        <p key={a.slug} className="text-[11px] text-muted-foreground">{a.title || a.slug}</p>
                      ))}
                      <p className="text-[11px] text-muted-foreground mt-1">
                        {t("cs.dicaSemClique")}
                      </p>
                    </div>
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )}
        </TabsContent>

        <TabsContent value="criar" className="mt-0 space-y-4">
          {/* Sub-navegação limpa dentro de Criar Artigo */}
          <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-card/60 p-2">
            <button
              type="button"
              onClick={() => setSubAbaCriar("redacao")}
              className={`flex-1 min-w-[170px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaCriar === "redacao"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              ✍️ 1. Briefing, Redação &amp; Publicação
            </button>
            <button
              type="button"
              onClick={() => setSubAbaCriar("auxiliares")}
              className={`flex-1 min-w-[170px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaCriar === "auxiliares"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              🧰 2. Pautas, Templates &amp; YouTube para Artigo
            </button>
            <button
              type="button"
              onClick={() => setSubAbaCriar("midia_artigo")}
              className={`flex-1 min-w-[170px] rounded-lg px-3.5 py-2 text-xs font-semibold transition text-left ${
                subAbaCriar === "midia_artigo"
                  ? "bg-primary/15 text-foreground border border-primary/50"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              🖼️ 3. Imagens &amp; Mídia Interna do Artigo
            </button>
          </div>

          {subAbaCriar === "redacao" && (
            <div className="space-y-5">
              {/* ── Briefing */}
              <div className="glass rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    {(["review", "comparativo", "article"] as ContentMode[]).map((m) => (
                      <button
                        key={m}
                        onClick={() => setMode(m)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition ${mode === m ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
                      >
                        {m === "review" ? t("cs.modoReview") : m === "comparativo" ? t("cs.modoComparativo") : t("cs.modoArtigo")}
                      </button>
                    ))}
                  </div>
                  {content && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        setContent(null);
                        setResult(null);
                        setTopic("");
                        setKeyword("");
                        setSourceMaterial("");
                      }}
                    >
                      Limpar &amp; Novo Artigo
                    </Button>
                  )}
                </div>

                {mode === "review" && (
                  <>
                    {/* O catálogo vem PRIMEIRO: é o caminho em que não se abre loja
                        nenhuma. A busca por palavra fica abaixo, para o produto que
                        ainda não foi cadastrado. */}
                    <div className="rounded-lg border border-border p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs">{t("cs.meusLinks", { quantos: catalog.length })}</Label>
                        <Button variant="ghost" size="sm" className="text-xs h-7" onClick={() => setCatalogOpen((v) => !v)}>
                          {catalogOpen ? t("cs.fechar") : t("cs.gerenciar")}
                        </Button>
                      </div>

                      {catalogHit ? (
                        <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 p-2">
                          <p className="text-xs text-foreground flex-1 min-w-0 truncate">
                            {t("cs.acheiNoCatalogo")} <strong>{catalogHit.name}</strong>
                            {catalogHit.marketplace === "mercadolivre" && !catalogHit.affiliateUrl ? t("cs.semLinkAfiliado") : ""}
                          </p>
                          <Button size="sm" className="h-7 text-xs shrink-0" onClick={() => usarDoCatalogo(catalogHit)}>
                            {t("cs.usarEsteLink")}
                          </Button>
                        </div>
                      ) : topic.trim() && catalog.length > 0 ? (
                        <p className="text-[11px] text-muted-foreground">
                          {ambiguousMatches(catalog, topic).length > 0
                            ? t("cs.ambiguo", { termo: topic, opcoes: ambiguousMatches(catalog, topic).map((c) => c.name).join(", ") })
                            : t("cs.foraDoCatalogo", { termo: topic })}
                        </p>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          {t("cs.cadastreUmaVez")}
                        </p>
                      )}

                      {catalogOpen && (
                        <div className="pt-2 border-t" style={{ borderColor: "var(--border-subtle)" }}>
                          <AffiliateLinksPanel onChanged={setCatalog} />
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs">{t("cs.pesquisarProduto")}</Label>
                        <div className="flex gap-2">
                          <Input
                            value={productQuery}
                            onChange={(e) => setProductQuery(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && handleSearchProducts()}
                            placeholder={t("cs.exemploBusca")}
                            className="text-sm bg-accent/20 border-border"
                          />
                          <Button onClick={handleSearchProducts} disabled={searching} variant="outline" className="gap-2 shrink-0">
                            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                            {t("cs.buscar")}
                          </Button>
                        </div>
                      </div>

                      <div>
                        <Label className="text-xs">{t("cs.ouColeLink")}</Label>
                        <div className="flex gap-2">
                          <Input value={productUrl} onChange={(e) => setProductUrl(e.target.value)} placeholder="https://www.amazon.com.br/dp/..." className="text-sm bg-accent/20 border-border" />
                          <Button onClick={handleReadProduct} disabled={reading} variant="outline" className="gap-2 shrink-0">
                            {reading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />}
                            {t("cs.lerPagina")}
                          </Button>
                        </div>
                      </div>
                    </div>

                    {candidates.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-auto">
                        {candidates.map((c) => (
                          <button
                            key={c.externalId}
                            onClick={() => handlePickCandidate(c)}
                            className="flex gap-2 p-2 rounded-lg border border-border hover:border-primary text-left transition"
                          >
                            {c.imageUrl && <img src={c.imageUrl} alt="" className="w-12 h-12 object-contain shrink-0" />}
                            <div className="min-w-0">
                              <p className="text-xs text-foreground line-clamp-2">{c.title}</p>
                              <p className="text-[10px] text-muted-foreground">
                                {c.brand ? `${c.brand} · ` : ""}
                                {c.priceLabel || t("cs.semPreco")}
                                {c.rating ? ` · ${c.rating}★` : ""}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs">{t("cs.linkAfiliadoMl")}</Label>
                        <Input value={mlAffiliateUrl} onChange={(e) => setMlAffiliateUrl(e.target.value)} placeholder="https://mercadolivre.com/sec/..." className="text-sm bg-accent/20 border-border" />
                        <p className="text-[11px] text-muted-foreground mt-1">
                          <Destacado texto={t("cs.ajudaLinkMl")} />
                        </p>
                      </div>

                      <div>
                        <Label className="text-xs mb-1 block">{t("cs.tipoAnalise")}</Label>
                        <Select value={experience} onValueChange={(v) => setExperience(v as ExperienceType)}>
                          <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="research">{t("cs.analisePesquisa")}</SelectItem>
                            <SelectItem value="hands_on">{t("cs.analiseTestado")}</SelectItem>
                          </SelectContent>
                        </Select>
                        <p className="text-[11px] text-muted-foreground mt-1">
                          {t("cs.ajudaTipoAnalise")}
                        </p>
                      </div>
                    </div>

                    {affiliate?.problem && (
                      <div className="rounded-lg border border-amber-500/30 p-3 flex gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <p className="text-xs text-amber-300">{affiliate.problem}</p>
                      </div>
                    )}

                    <div>
                      <Label className="text-xs">{t("cs.infoProduto")}</Label>
                      <Textarea value={productNotes} onChange={(e) => setProductNotes(e.target.value)} placeholder={t("cs.infoProdutoPlaceholder")} className="min-h-[90px] text-sm bg-accent/20 border-border" />
                    </div>
                  </>
                )}

                {mode === "comparativo" && (
                  <div className="rounded-lg border border-border p-3 space-y-2">
                    <Label className="text-xs">{t("cs.produtosComparar")}</Label>
                    <p className="text-[11px] text-muted-foreground">
                      {t("cs.ajudaComparativo")}
                    </p>
                    {comparedNames.map((nome, i) => (
                      <div key={i} className="flex gap-2">
                        <Input
                          value={nome}
                          onChange={(e) =>
                            setComparedNames((prev) => prev.map((n, j) => (j === i ? e.target.value : n)))
                          }
                          placeholder={t("cs.produtoN", { n: i + 1 })}
                          className="text-sm bg-accent/20 border-border"
                        />
                        {comparedNames.length > 2 && (
                          <button
                            onClick={() => setComparedNames((prev) => prev.filter((_, j) => j !== i))}
                            className="p-2 rounded text-muted-foreground hover:text-destructive shrink-0"
                            title={t("comum.remover")}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                    {comparedNames.length < 6 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5 text-xs"
                        onClick={() => setComparedNames((prev) => [...prev, ""])}
                      >
                        <Plus className="w-3.5 h-3.5" /> {t("cs.adicionarProduto")}
                      </Button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs">
                      {mode === "review" ? t("cs.nomeProduto") : mode === "comparativo" ? t("cs.temaComparacao") : t("cs.temaArtigo")}
                    </Label>
                    <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={mode === "review" ? t("cs.exemploProduto") : mode === "comparativo" ? t("cs.exemploComparacao") : t("cs.exemploArtigo")} className="text-sm bg-accent/20 border-border" />
                  </div>
                  <div>
                    <Label className="text-xs">{t("cs.palavraChave")}</Label>
                    <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder={t("cs.exemploPalavraChave")} className="text-sm bg-accent/20 border-border" />
                  </div>
                  <div>
                    <Label className="text-xs">{t("cs.publicoAlvo")}</Label>
                    <Input value={audience} onChange={(e) => setAudience(e.target.value)} placeholder={t("cs.exemploPublico")} className="text-sm bg-accent/20 border-border" />
                  </div>
                  <div>
                    <Label className="text-xs mb-1 block">{t("cs.modeloIa")}</Label>
                    <ModelSelector value={modelId} onChange={setModelId} />
                  </div>
                </div>

                {/* Faixa de Priorização de Modelos e SEO/AEO por Intenção */}
                <div className="rounded-lg border border-border/80 bg-accent/15 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="space-y-0.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-semibold ${
                          prioritizationPreview.intent.seoAeoEnabled
                            ? "text-emerald-400"
                            : "text-amber-300"
                        }`}
                      >
                        {prioritizationPreview.intent.seoAeoEnabled
                          ? "Alta Intenção — SEO/AEO + GEO Priorizados"
                          : "Baixa Intenção — Economia de Tokens Ativa"}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                        · Score {prioritizationPreview.intent.score}/100 · Cache{" "}
                        {prioritizationPolicy.cacheEnabled ? "ON" : "OFF"}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {length === "curto"
                        ? `Modelo roteado: ${prioritizationPreview.articleDecision.actualModel} (${prioritizationPreview.articleDecision.reason})`
                        : `Pauta: ${prioritizationPreview.outlineDecision.actualModel} · Seções H2: ${prioritizationPreview.sectionDecision.actualModel}`}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => navigate("/settings")}
                    className="h-7 text-[11px] shrink-0"
                  >
                    Painel de Créditos &amp; Cache
                  </Button>
                </div>

                <div>
                  <Label className="text-xs">{t("cs.materialPesquisa")}</Label>
                  <Textarea value={sourceMaterial} onChange={(e) => setSourceMaterial(e.target.value)} placeholder={t("cs.materialPlaceholder")} className="min-h-[85px] text-sm bg-accent/20 border-border" />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
                  <div className="rounded-lg border border-border/60 p-3 space-y-1.5">
                    <Label className="text-xs block">{t("cs.tamanhoArtigo")}</Label>
                    <Select value={length} onValueChange={(v) => setLength(v as ArticleLength)}>
                      <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(Object.keys(TAMANHOS) as ArticleLength[]).map((k) => (
                          <SelectItem key={k} value={k}>{t(TAMANHOS[k])}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground">
                      {length === "curto" ? t("cs.ajudaCurto") : t("cs.ajudaLongo")}
                    </p>
                  </div>

                  <div className="rounded-lg border border-border/60 p-3 space-y-2">
                    <Label className="text-xs flex items-center gap-1.5">
                      <Video className="w-3.5 h-3.5 text-primary" />
                      {t("cs.videoNoArtigo")}
                    </Label>
                    <div className="flex flex-wrap gap-1.5">
                      {([
                        ["auto", "cs.gerarAutomaticoNovo"],
                        ["link", "cs.colarLinkVideo"],
                        ["later", "cs.gerarDepois"],
                        ["none", "cs.semVideo"],
                      ] as const).map(([value, label]) => (
                        <button
                          key={value}
                          onClick={() => setVideoMode(value)}
                          className={`px-2.5 py-1 rounded-lg border text-xs transition ${videoMode === value ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
                        >
                          {t(label)}
                        </button>
                      ))}
                    </div>

                    {videoMode === "auto" && (
                      <div className="space-y-2">
                        <p className="text-[11px] text-muted-foreground">{t("cs.videoAutoAjuda")}</p>
                        {videoUrl ? (
                          <div className="space-y-2">
                            <p className="text-[11px] text-emerald-400">{t("cs.videoAutoPronto")}</p>
                            <video src={videoUrl} controls className="h-36 rounded-lg border border-border" />
                            <Button variant="outline" size="sm" className="gap-2 text-xs" onClick={handleGerarVideo} disabled={gerandoVideo}>
                              {gerandoVideo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Video className="w-3.5 h-3.5" />}
                              {gerandoVideo ? t("cs.gerandoVideo") : t("cs.trocarVideo")}
                            </Button>
                          </div>
                        ) : (
                          <Button variant="outline" size="sm" className="gap-2 text-xs" onClick={handleGerarVideo} disabled={gerandoVideo}>
                            {gerandoVideo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Video className="w-3.5 h-3.5" />}
                            {gerandoVideo ? t("cs.gerandoVideo") : t("cs.gerarVideoAgora")}
                          </Button>
                        )}
                      </div>
                    )}

                    {videoMode === "link" && (
                      <div>
                        <Input
                          value={videoUrl}
                          onChange={(e) => setVideoUrl(e.target.value)}
                          placeholder={t("cs.videoPlaceholder")}
                          className="text-sm bg-accent/20 border-border"
                        />
                        {videoUrl.trim() && !videoEmbed && <p className="text-[11px] text-amber-400 mt-1">{VIDEO_URL_HELP}</p>}
                        {videoEmbed && (
                          <p className="text-[11px] text-emerald-400 mt-1">
                            {t("cs.videoReconhecido", { provedor: videoEmbed.provider === "file" ? t("cs.arquivo") : videoEmbed.provider })}
                          </p>
                        )}
                      </div>
                    )}

                    {videoMode === "later" && (
                      <p className="text-[11px] text-muted-foreground">
                        {t("cs.videoDepois")}
                      </p>
                    )}
                  </div>
                </div>

                <Button onClick={handleGenerate} disabled={generating} className="w-full gap-2">
                  {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {generating ? t("cs.escrevendo") : t("cs.gerarArtigo")}
                </Button>
              </div>

              {/* ── Prévia e publicação */}
              {content && (
                <div className="glass rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold text-foreground">{t("cs.previa")}</h3>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-xs h-8"
                      onClick={() => setSubAbaCriar("midia_artigo")}
                    >
                      Gerenciar Imagens do Artigo →
                    </Button>
                  </div>

                  {claims.length > 0 && (
                    <div className="rounded-lg border border-red-500/40 p-3 flex gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <p className="text-xs text-red-300">
                        {t("cs.blocoTestePessoal", { trechos: claims.join(", ") })}
                      </p>
                    </div>
                  )}

                  {qualityReport && (
                    <div className="rounded-lg border border-border p-3 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-foreground">Qualidade GEO / AEO</p>
                          <p className="text-[11px] text-muted-foreground">
                            Validação determinística do HTML que será enviado ao WordPress.
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className={`text-2xl font-bold ${qualityReport.status === "blocked" ? "text-red-400" : qualityReport.status === "review" ? "text-amber-400" : "text-emerald-400"}`}>
                            {qualityReport.score}/100
                          </p>
                          <p className="text-[10px] uppercase text-muted-foreground">
                            {qualityReport.status === "blocked" ? "bloqueado" : qualityReport.status === "review" ? "revisar" : "pronto"}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                        <span className="rounded bg-accent/30 px-2 py-1">{qualityReport.metrics.words} palavras</span>
                        <span className="rounded bg-accent/30 px-2 py-1">{qualityReport.metrics.h2} H2 · {qualityReport.metrics.h3} H3</span>
                        <span className="rounded bg-accent/30 px-2 py-1">{qualityReport.metrics.faq} FAQ · {qualityReport.metrics.tables} tabela(s)</span>
                        <span className="rounded bg-accent/30 px-2 py-1">{qualityReport.metrics.hasSchema ? "Schema encontrado" : "Schema ausente"}</span>
                      </div>

                      <div className="space-y-1.5">
                        {qualityReport.checks.filter((check) => check.level !== "pass").map((check) => (
                          <div key={check.id} className={`rounded border p-2 flex gap-2 ${check.level === "block" ? "border-red-500/40" : "border-amber-500/30"}`}>
                            <ShieldAlert className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${check.level === "block" ? "text-red-400" : "text-amber-400"}`} />
                            <div className="text-[11px]">
                              <p className={check.level === "block" ? "text-red-300" : "text-amber-300"}>{check.label}: {check.detail}</p>
                              {check.recommendation && <p className="text-muted-foreground mt-0.5">{check.recommendation}</p>}
                            </div>
                          </div>
                        ))}
                        {qualityReport.checks.every((check) => check.level === "pass") && (
                          <p className="text-[11px] text-emerald-400">Todos os critérios essenciais passaram.</p>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1 text-xs">
                    <p className="text-foreground font-semibold text-sm">{content.title}</p>
                    <p className="text-muted-foreground">{t("cs.tituloSeo", { valor: content.metaTitle || t("cs.vazio") })}</p>
                    <p className="text-muted-foreground">{t("cs.meta", { valor: content.metaDescription || t("cs.vazio") })}</p>
                    <p className="text-muted-foreground">{t("cs.palavraChaveValor", { valor: content.focusKeyword || t("cs.vazio") })}</p>
                    <p className="text-muted-foreground">{t("cs.slug", { valor: content.slug })}</p>
                    {content.tags.length > 0 && <p className="text-muted-foreground">{t("cs.tagsValor", { valor: content.tags.join(", ") })}</p>}
                  </div>

                  <div className="rounded-lg border border-border p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <p className="text-sm font-medium text-foreground">{t("cs.imagemDestacada")}</p>
                        <p className="text-xs text-muted-foreground">
                          {featuredImageUrl ? t("cs.vaiComoCapa") : t("cs.semCapa")}
                        </p>
                      </div>
                      <Button variant="outline" size="sm" onClick={handleGenerateCover} disabled={generatingCover} className="gap-1.5">
                        {generatingCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
                        {featuredImageUrl ? t("cs.gerarOutra") : t("cs.gerarCapa")}
                      </Button>
                    </div>
                    <Input
                      value={featuredImageUrl}
                      onChange={(e) => setFeaturedImageUrl(e.target.value)}
                      placeholder={t("cs.ouColeImagem")}
                      className="bg-accent/20 border-border text-xs"
                    />
                    {featuredImageUrl && (
                      <img
                        src={featuredImageUrl}
                        alt={content.imageAlt || content.title}
                        className="w-full max-h-52 object-cover rounded-md border border-border"
                      />
                    )}
                  </div>

                  <div
                    className="rounded-lg border border-border p-4 max-h-[420px] overflow-auto bg-background/40 text-sm prose-invert"
                    dangerouslySetInnerHTML={{ __html: sanitizePreviewHtml(finalHtml) }}
                  />

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <Label className="text-xs mb-1 block">{t("cs.siteDestino")}</Label>
                      <Select value={siteId} onValueChange={setSiteId}>
                        <SelectTrigger className="bg-accent/20 border-border"><SelectValue placeholder={t("cs.escolhaSite")} /></SelectTrigger>
                        <SelectContent>
                          {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs">{t("cs.categorias")}</Label>
                      <Input value={categories} onChange={(e) => setCategories(e.target.value)} placeholder={t("cs.exemploCategorias")} className="text-sm bg-accent/20 border-border" />
                    </div>
                    <div>
                      <Label className="text-xs mb-1 block">{t("cs.comoPublicar")}</Label>
                      <Select value={publishStatus} onValueChange={(v) => setPublishStatus(v as "draft" | "publish" | "future")}>
                        <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="draft">{t("cs.rascunho")}</SelectItem>
                          <SelectItem value="publish">{t("cs.publicarAgora")}</SelectItem>
                          <SelectItem value="future">{t("cs.agendar")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {publishStatus === "future" && (
                    <div>
                      <Label className="text-xs mb-1 block">{t("cs.dataHoraPublicacao")}</Label>
                      <Input
                        type="datetime-local"
                        value={scheduledAt}
                        onChange={(e) => setScheduledAt(e.target.value)}
                        className="text-sm bg-accent/20 border-border max-w-xs"
                      />
                      {scheduledAt && new Date(scheduledAt).getTime() < Date.now() + 60_000 && (
                        <p className="text-xs text-red-300 mt-1">
                          {t("cs.horarioJaPassou")}
                        </p>
                      )}
                    </div>
                  )}

                  {preflight.length > 0 && (
                    <div className="space-y-1.5">
                      {preflight.map((issue, i) => (
                        <div
                          key={i}
                          className={`rounded-lg border p-2.5 flex gap-2 ${issue.level === "block" ? "border-red-500/40" : "border-amber-500/30"}`}
                        >
                          <ShieldAlert className={`w-4 h-4 shrink-0 mt-0.5 ${issue.level === "block" ? "text-red-400" : "text-amber-400"}`} />
                          <p className={`text-xs ${issue.level === "block" ? "text-red-300" : "text-amber-300"}`}>
                            {issue.level === "block" ? t("cs.bloqueio") : t("cs.aviso")}
                            {issue.message}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={socialChannel}
                      onChange={(e) => setSocialChannel(e.target.value as SocialChannel)}
                      className="text-xs rounded-md px-2 py-2 bg-accent/20 border border-border text-foreground"
                    >
                      {(["instagram", "facebook", "linkedin", "youtube", "tiktok", "x", "pinterest"] as SocialChannel[]).map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <Button onClick={handleSocialPost} disabled={socialBusy} variant="outline" className="gap-2 flex-1">
                      {socialBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
                      {t("cs.gerarPostRede")}
                    </Button>
                  </div>

                  <Button onClick={handlePublish} disabled={publishing || sites.length === 0 || blocked} className="w-full gap-2">
                    {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    {publishStatus === "draft"
                      ? t("cs.enviarRascunho")
                      : publishStatus === "future"
                        ? t("cs.agendarNoSite")
                        : t("cs.publicarNoSite")}
                  </Button>

                  {sites.length === 0 && (
                    <p className="text-[11px] text-muted-foreground text-center">
                      {t("cs.cadastreSite")}
                    </p>
                  )}

                  {result && (
                    <div className="rounded-lg border border-emerald-500/30 p-3">
                      <p className="text-xs text-emerald-400">
                        {result.status === "draft" ? t("cs.rascunhoCriado") : t("cs.publicado")} —{" "}
                        <a href={result.url} target="_blank" rel="noreferrer" className="underline">
                          {t("cs.abrirNoSite")}
                        </a>
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {subAbaCriar === "auxiliares" && (
            <div className="space-y-5">
              <ContentEditorialAssetsPanel
                sites={sites}
                onUseTitle={(item) => {
                  setMode("article");
                  setTopic(item.title);
                  setKeyword(item.keyword || item.title);
                  setContent(null);
                  setSubAbaCriar("redacao");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                onUseTemplate={(tpl) => {
                  setEditorialTemplate(tpl);
                  setSubAbaCriar("redacao");
                }}
                onAuthorChange={setEditorialAuthor}
              />
              <ContentAdvancedAuthoringPanel
                sites={sites}
                modelId={modelId}
                onUseYouTubeSource={({ title, sourceMaterial: importedSource, videoUrl: importedVideo }) => {
                  setMode("article");
                  setTopic(title);
                  setSourceMaterial(importedSource);
                  setVideoMode("link");
                  setVideoUrl(importedVideo);
                  setContent(null);
                  setSubAbaCriar("redacao");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            </div>
          )}

          {subAbaCriar === "midia_artigo" && (
            <ContentArticleMediaPanel
              content={content}
              onBodyHtmlChange={(bodyHtml) => setContent((current) => current ? { ...current, bodyHtml } : current)}
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
