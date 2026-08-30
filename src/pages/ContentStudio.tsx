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
  Search, ShieldAlert, Share2, Video, BarChart3, Image as ImageIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { toast } from "sonner";
import ModelSelector, { getStoredModel } from "@/components/ModelSelector";
import { generateRaw } from "@/services/aiService";
import { extractFromUrl } from "@/services/scrapingService";
import { fetchSites, saveSite, deleteSite, testSite, publishToWordPress, type WordPressSite } from "@/services/wordpressService";
import { getApiKey, setApiKeyLocal } from "@/services/apiKeyService";
import {
  assembleArticleHtml,
  buildContentPrompt,
  findFirsthandClaims,
  parseGeneratedContent,
  slugify,
  type ContentMode,
  type ExperienceType,
  type GeneratedContent,
} from "../../cf-shared/contentStudio";
import { DEFAULT_DISCLOSURE, detectMarketplace, ensureDisclosure, resolveAffiliateUrl } from "../../cf-shared/affiliate";
import { hasBlockers, runPreflight, type PreflightIssue } from "../../cf-shared/preflight";
import { factsToNotes } from "../../cf-shared/productLookup";
import { buildArticleJsonLd } from "../../cf-shared/schema";
import {
  LENGTH_LABELS,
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
import { VIDEO_URL_HELP, buildVideoEmbed } from "../../cf-shared/videoEmbed";
import { buildTrackingScript, type EventSummary } from "../../cf-shared/reviewEvents";
import { extractAsin, extractMlbId } from "../../cf-shared/affiliate";
import { AffiliateLinksPanel } from "@/components/AffiliateLinksPanel";
import { findInCatalog, ambiguousMatches, type AffiliateLink } from "../../cf-shared/affiliateCatalog";
import { apiFetch } from "@/lib/apiClient";
import { ContentAutomationPanel } from "@/components/content-studio/ContentAutomationPanel";

const AMAZON_TAG_KEY = "amazon_associate_tag";
const DISCLOSURE_KEY = "affiliate_disclosure";

const emptySite = { id: "", label: "", baseUrl: "", username: "", appPassword: "" };

export default function ContentStudio() {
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

  // Configuração de afiliado
  const [amazonTag, setAmazonTag] = useState("");
  const [disclosure, setDisclosure] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);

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
  const [videoMode, setVideoMode] = useState<"none" | "link" | "later">("none");
  const [videoUrl, setVideoUrl] = useState("");
  const [socialChannel, setSocialChannel] = useState<SocialChannel>("instagram");
  const [socialBusy, setSocialBusy] = useState(false);
  const [stats, setStats] = useState<{ summary: EventSummary; semCliques: { slug: string; title?: string }[]; totalPublicados: number } | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);

  /** Nomes preenchidos, sem repetidos — é o que vale como lista do comparativo. */
  const comparadosLimpos = useMemo(
    () => [...new Set(comparedNames.map((n) => n.trim()).filter(Boolean))],
    [comparedNames],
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
        toast.success("Configuração de afiliado salva");
      } else {
        toast.error(
          "⚠️ Salvo só neste navegador — não sincronizou com o servidor. create_article e a publicação automática ainda vão gerar links SEM a tag de afiliado. Verifique sua conexão e salve de novo.",
          { duration: 14000 },
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveSite = async () => {
    if (!siteForm.label || !siteForm.baseUrl || !siteForm.username) {
      toast.error("Preencha nome, endereço e usuário do site");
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
      else toast.success("Site salvo e conectado!");
      setSiteForm(emptySite);
      setShowSiteForm(false);
      loadSites();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar o site", { duration: 12000 });
    } finally {
      setSavingSite(false);
    }
  };

  const handleTestSite = async (id: string) => {
    setTestingSite(true);
    try {
      const r = await testSite(id);
      if (r.ok) toast.success(`Conectado como ${r.user}`);
      else toast.error(r.error || "Falha ao conectar", { duration: 12000 });
    } finally {
      setTestingSite(false);
    }
  };

  const handleReadProduct = async () => {
    const url = productUrl.trim();
    if (!url) {
      toast.error("Cole o link do produto");
      return;
    }
    setReading(true);
    try {
      const r = await extractFromUrl(url);
      setProductNotes(r.content.slice(0, 6000));
      if (r.title) setTopic((t) => t || r.title!);
      toast.success("Página do produto lida. Revise as informações antes de gerar.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não consegui ler a página do produto", { duration: 12000 });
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
    toast.success(`Link de "${entry.name}" carregado do seu catálogo.`);
  };

  const handleSearchProducts = async () => {
    const term = productQuery.trim();
    if (!term) {
      toast.error("Digite o que você quer pesquisar");
      return;
    }
    setSearching(true);
    try {
      const found = await searchProducts(term);
      setCandidates(found);
      if (found.length === 0) toast.info("Nenhum produto encontrado para esse termo.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro na busca", { duration: 12000 });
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
      toast.success("Ficha técnica carregada. Revise antes de gerar.");
    } catch {
      toast.info("Peguei o produto, mas não consegui a ficha completa — complete as informações à mão.");
    }
  };

  const handleGenerate = async () => {
    if (!topic.trim()) {
      toast.error(mode === "review" ? "Informe o produto" : "Informe o tema do artigo");
      return;
    }
    if (mode === "comparativo" && comparadosLimpos.length < 2) {
      toast.error("O comparativo precisa de pelo menos 2 produtos");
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
        sourceMaterial: sourceMaterial.trim() || undefined,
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
      const prompt = buildContentPrompt(brief);

      let parsed;
      if (length === "curto") {
        parsed = parseGeneratedContent((await generateRaw(prompt, modelId, maxTokensForWords(LENGTH_TARGETS[length]))).content);
      } else {
        // Pauta primeiro, seções depois: uma chamada só para 3.000 palavras é
        // cortada no meio e as últimas seções repetem as primeiras.
        const budget = planSectionBudget(LENGTH_TARGETS[length]);
        setProgress("Montando a pauta...");
        const plan = parseOutline(
          (await generateRaw(buildOutlinePrompt(brief, LENGTH_TARGETS[length], budget.count), modelId, OUTLINE_MAX_TOKENS)).content,
          budget.wordsEach,
        );

        // Em paralelo, algumas de cada vez. O contador conta o que TERMINOU,
        // não o que começou: com várias no ar ao mesmo tempo, "escrevendo a
        // seção 3" não quer mais dizer nada.
        let prontas = 0;
        setProgress(`Escrevendo ${plan.sections.length} seções…`);
        const partes = await writeSections(
          plan,
          async (i) => {
            const html = cleanSectionHtml(
              (await generateRaw(buildSectionPrompt(brief, plan, i), modelId, maxTokensForWords(plan.sections[i].targetWords))).content,
            );
            setProgress(`${++prontas} de ${plan.sections.length} seções prontas`);
            return html;
          },
          // Uma seção que falha não derruba o artigo, mas some do texto —
          // então precisa aparecer, não sumir junto.
          (heading, motivo) => toast.warning(`Seção "${heading}" falhou: ${motivo}`),
        );
        if (partes.length === 0) throw new Error("Nenhuma seção foi escrita. Tente de novo ou troque o modelo.");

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
        };
      }
      setContent(parsed);
      setProgress("");

      // A trava do §5.4: análise por pesquisa não pode dizer que testou.
      const found = findFirsthandClaims(`${parsed.bodyHtml} ${parsed.quickAnswer}`, experience);
      setClaims(found);
      if (found.length > 0) {
        toast.warning(
          `O texto afirma teste pessoal (${found.join(", ")}), mas o modo é análise por pesquisa. Gere de novo ou corrija antes de publicar.`,
          { duration: 14000 },
        );
      } else {
        toast.success("Artigo gerado! Revise antes de publicar.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar o artigo", { duration: 12000 });
    } finally {
      setGenerating(false);
      setProgress("");
    }
  };

  const videoEmbed = useMemo(
    () => (videoMode === "link" && videoUrl.trim() ? buildVideoEmbed(videoUrl) : null),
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
    const prompt = content.imagePrompt || content.title;
    setGeneratingCover(true);
    try {
      const apiKeys = await fetchApiKeysForEdge();
      const { data, error } = await invokeEdgeFunction<GenerateImageResponse>("generate-image", {
        prompt,
        quantity: 1,
        aspectRatio: "16:9",
        engine: "workers-ai",
        ...apiKeys,
      });
      if (error) throw new Error(edgeErrorMessage(error, "Erro ao gerar a capa"));
      if (data?.error) throw new Error(data.error);
      const url = data?.imageUrls?.[0];
      if (!url) throw new Error("A geração não devolveu imagem.");
      setFeaturedImageUrl(url);
      toast.success("Capa gerada. Ela vira a imagem destacada do post.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao gerar a capa", { duration: 12000 });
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
        ctaLabel: r.marketplace === "amazon" ? "Ver na Amazon" : "Ver preço",
        imageUrl: achado.entry.imageUrl,
      };
    }
    return mapa;
  }, [mode, comparadosLimpos, catalog, amazonTag, disclosure]);

  const finalHtml = useMemo(() => {
    if (!content) return "";
    // A divulgação entra JÁ na prévia, e não só no servidor: quem revisa
    // precisa ver o artigo como ele vai sair, e o preflight precisa poder
    // conferir que ela existe. ensureDisclosure é idempotente, então a
    // aplicação no servidor continua valendo como rede de segurança para
    // qualquer caminho que não passe por esta tela.
    const html = assembleArticleHtml(content, {
      ctaUrl: affiliate?.url,
      ctaLabel: affiliate?.marketplace === "amazon" ? "Ver preço atual na Amazon" : "Ver no Mercado Livre",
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
    return mode === "review" || mode === "comparativo" ? ensureDisclosure(html, disclosure) : html;
  }, [content, affiliate, mode, disclosure, videoEmbed, videoMode, siteId, productUrl, featuredImageUrl, sites, topic, comparedLinks]);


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

  const blocked = hasBlockers(preflight);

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
      const { content: raw } = await generateRaw(prompt, modelId);
      navigate("/publicar-direto", { state: { scrapedContent: trimToChannel(raw, socialChannel) } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar o post", { duration: 12000 });
    } finally {
      setSocialBusy(false);
    }
  };

  const handlePublish = async () => {
    if (!content) return;
    if (!siteId) {
      toast.error("Escolha o site de destino");
      return;
    }
    // O preflight não é decoração: com bloqueio pendente a publicação para
    // aqui, no cliente e de novo no servidor (que aplica a divulgação).
    if (blocked) {
      toast.error("Resolva os bloqueios do preflight antes de publicar.");
      return;
    }
    if (publishStatus === "future") {
      const quando = new Date(scheduledAt);
      if (!scheduledAt || Number.isNaN(quando.getTime())) {
        toast.error("Escolha a data e a hora do agendamento.");
        return;
      }
      if (quando.getTime() < Date.now() + 60_000) {
        toast.error("Agende com pelo menos um minuto de antecedência — antes disso o WordPress publica na hora.");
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
      });
      if (r.url) {
        setResult({ url: r.url, status: r.status || publishStatus });
        toast.success(
          publishStatus === "draft"
            ? "Rascunho criado no site!"
            : publishStatus === "future"
              ? "Artigo agendado no site! 🗓️"
              : "Artigo publicado!",
        );
      }
      (r.warnings || []).forEach((w) => toast.warning(w, { duration: 10000 }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao publicar", { duration: 14000 });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Store className="w-6 h-6 text-primary" />
          Content Studio
        </h1>
        <p className="text-muted-foreground text-sm">
          Artigos de review com link de afiliado e artigos comuns para os seus sites — otimizados para busca (SEO),
          resposta direta (AEO) e citação por IA (GEO).
        </p>
      </div>

      <ContentAutomationPanel sites={sites} />

      {/* ── Sites WordPress */}
      <Collapsible open={sitesOpen} onOpenChange={setSitesOpen}>
        <CollapsibleTrigger asChild>
          <Button variant="outline" size="sm" className="gap-2 text-xs">
            <Globe className="w-4 h-4 text-primary" />
            Sites WordPress ({sites.length})
            <ChevronDown className={`w-4 h-4 transition-transform ${sitesOpen ? "rotate-180" : ""}`} />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2">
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
                      toast.success("Site removido");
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
                    <Label className="text-xs">Nome</Label>
                    <Input value={siteForm.label} onChange={(e) => setSiteForm({ ...siteForm, label: e.target.value })} placeholder="Blog de Tecnologia" className="text-sm bg-accent/20 border-border" />
                  </div>
                  <div>
                    <Label className="text-xs">Endereço</Label>
                    <Input value={siteForm.baseUrl} onChange={(e) => setSiteForm({ ...siteForm, baseUrl: e.target.value })} placeholder="https://meusite.com.br" className="text-sm bg-accent/20 border-border" />
                  </div>
                  <div>
                    <Label className="text-xs">Usuário do WordPress (não o e-mail)</Label>
                    <Input value={siteForm.username} onChange={(e) => setSiteForm({ ...siteForm, username: e.target.value })} placeholder="admin" className="text-sm bg-accent/20 border-border" />
                  </div>
                  <div>
                    <Label className="text-xs">Application Password</Label>
                    <Input type="password" value={siteForm.appPassword} onChange={(e) => setSiteForm({ ...siteForm, appPassword: e.target.value })} placeholder="abcd EFGH ijkl MNOP" className="text-sm bg-accent/20 border-border" />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground flex gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-blue-400" />
                  No WordPress: Usuários → seu perfil → "Senhas de aplicativo". Use o <strong>nome de usuário</strong>, não o
                  e-mail, e um usuário com papel de Autor ou superior. O endereço é sempre salvo em <code>https://</code> —
                  em <code>http://</code> o servidor perde as credenciais no redirecionamento.
                </p>
                <div className="flex gap-2">
                  <Button size="sm" onClick={handleSaveSite} disabled={savingSite} className="gap-2">
                    {savingSite ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    Salvar site
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => { setShowSiteForm(false); setSiteForm(emptySite); }}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="outline" className="gap-1" onClick={() => setShowSiteForm(true)}>
                <Plus className="w-4 h-4" /> Adicionar site
              </Button>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>

      {/* ── Configuração de afiliado */}
      <Collapsible open={configOpen} onOpenChange={setConfigOpen}>
        <CollapsibleTrigger asChild>
          <Button variant="outline" size="sm" className="gap-2 text-xs">
            <Link2 className="w-4 h-4 text-primary" />
            Configuração de afiliado
            <ChevronDown className={`w-4 h-4 transition-transform ${configOpen ? "rotate-180" : ""}`} />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2">
          <div className="glass rounded-xl p-4 space-y-3">
            <div>
              <Label className="text-xs">Tag de associado da Amazon</Label>
              <Input value={amazonTag} onChange={(e) => setAmazonTag(e.target.value)} placeholder="seusite-20" className="text-sm bg-accent/20 border-border" />
            </div>
            <div>
              <Label className="text-xs">Texto de divulgação (obrigatório por lei e pelo programa)</Label>
              <Textarea
                value={disclosure}
                onChange={(e) => setDisclosure(e.target.value)}
                placeholder={DEFAULT_DISCLOSURE}
                className="min-h-[70px] text-sm bg-accent/20 border-border"
              />
              <p className="text-[11px] text-muted-foreground mt-1">
                Deixe vazio para usar o texto padrão. Ele é inserido no topo de todo artigo de review — não dá para
                desligar, porque omitir é infração do programa de Associados e do CDC.
              </p>
            </div>
            <div className="rounded-lg border border-border/60 p-2.5">
              <p className="text-xs font-medium text-foreground mb-1">Mercado Livre</p>
              <p className="text-[11px] text-muted-foreground">
                Não existe campo de ID aqui porque o Mercado Livre não funciona como a Amazon. Na Amazon, a tag acima é
                anexada a qualquer link de produto. No ML, <strong>cada produto tem seu próprio link de afiliado</strong>,
                gerado na Central de Afiliados — não há parâmetro público que transforme a URL comum em link rastreado.
                Por isso o campo do link fica junto do produto, no formulário abaixo, e não aqui.
              </p>
            </div>
            <Button size="sm" onClick={saveConfig} disabled={savingConfig} className="gap-2">
              {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Salvar configuração
            </Button>
          </div>
        </CollapsibleContent>
      </Collapsible>

      {/* ── Desempenho dos links */}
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
            Desempenho dos links
            <ChevronDown className={`w-4 h-4 transition-transform ${statsOpen ? "rotate-180" : ""}`} />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2">
          <div className="glass rounded-xl p-4 space-y-3">
            {!stats ? (
              <p className="text-xs text-muted-foreground">Carregando…</p>
            ) : stats.summary.totalClicks === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nenhum clique registrado ainda. Os números começam a aparecer depois que um artigo publicado por aqui
                receber visitas — o registro é feito pelo próprio artigo, sem mudar o destino do link.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-4">
                  <div>
                    <p className="text-2xl font-bold text-foreground">{stats.summary.totalClicks}</p>
                    <p className="text-[11px] text-muted-foreground">cliques no total</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-foreground">{stats.summary.clicksLast30Days}</p>
                    <p className="text-[11px] text-muted-foreground">nos últimos 30 dias</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-foreground">{stats.totalPublicados}</p>
                    <p className="text-[11px] text-muted-foreground">artigos publicados</p>
                  </div>
                </div>

                {stats.summary.byProduct.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-foreground mb-1">Produtos com mais clique</p>
                    {stats.summary.byProduct.slice(0, 5).map((p) => (
                      <p key={`${p.marketplace}:${p.productId}`} className="text-[11px] text-muted-foreground">
                        {p.productId} {p.marketplace ? `· ${p.marketplace}` : ""} — {p.clicks}
                      </p>
                    ))}
                  </div>
                )}

                {stats.summary.byArticle.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-foreground mb-1">Artigos com mais clique</p>
                    {stats.summary.byArticle.slice(0, 5).map((a) => (
                      <p key={`${a.siteId}:${a.slug}`} className="text-[11px] text-muted-foreground">/{a.slug} — {a.clicks}</p>
                    ))}
                  </div>
                )}
              </>
            )}

            {stats && stats.semCliques.length > 0 && (
              <div>
                <p className="text-xs font-medium text-amber-400 mb-1">Publicados sem nenhum clique</p>
                {/* É a métrica mais acionável do painel: com visita e zero
                    clique, o problema é a CTA ou a escolha do produto. */}
                {stats.semCliques.slice(0, 5).map((a) => (
                  <p key={a.slug} className="text-[11px] text-muted-foreground">{a.title || a.slug}</p>
                ))}
                <p className="text-[11px] text-muted-foreground mt-1">
                  Se um deles tem visita e nenhum clique, o problema é a chamada ou o produto escolhido — não o texto.
                </p>
              </div>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>

      {/* ── Briefing */}
      <div className="glass rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap gap-2">
          {(["review", "comparativo", "article"] as ContentMode[]).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`px-3 py-1.5 rounded-lg border text-xs transition ${mode === m ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
            >
              {m === "review" ? "Review de produto" : m === "comparativo" ? "Comparativo" : "Artigo comum"}
            </button>
          ))}
        </div>

        {mode === "review" && (
          <>
            {/* O catálogo vem PRIMEIRO: é o caminho em que não se abre loja
                nenhuma. A busca por palavra fica abaixo, para o produto que
                ainda não foi cadastrado. */}
            <div className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">Meus links de afiliado ({catalog.length} produto(s))</Label>
                <Button variant="ghost" size="sm" className="text-xs h-7" onClick={() => setCatalogOpen((v) => !v)}>
                  {catalogOpen ? "Fechar" : "Gerenciar"}
                </Button>
              </div>

              {catalogHit ? (
                <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 p-2">
                  <p className="text-xs text-foreground flex-1 min-w-0 truncate">
                    Achei no seu catálogo: <strong>{catalogHit.name}</strong>
                    {catalogHit.marketplace === "mercadolivre" && !catalogHit.affiliateUrl ? " (sem link de afiliado)" : ""}
                  </p>
                  <Button size="sm" className="h-7 text-xs shrink-0" onClick={() => usarDoCatalogo(catalogHit)}>
                    Usar este link
                  </Button>
                </div>
              ) : topic.trim() && catalog.length > 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  {ambiguousMatches(catalog, topic).length > 0
                    ? `"${topic}" pode ser: ${ambiguousMatches(catalog, topic).map((c) => c.name).join(", ")} — escreva o nome completo.`
                    : `"${topic}" não está no catálogo. Cadastre em "Gerenciar" e nunca mais precise colar o link.`}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Cadastre o produto uma vez e o link aparece sozinho ao digitar o nome — aqui e na automação por MCP.
                </p>
              )}

              {catalogOpen && (
                <div className="pt-2 border-t" style={{ borderColor: "var(--border-subtle)" }}>
                  <AffiliateLinksPanel onChanged={setCatalog} />
                </div>
              )}
            </div>

            <div>
              <Label className="text-xs">Pesquisar produto por palavra (usa sua chave do RapidAPI)</Label>
              <div className="flex gap-2">
                <Input
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSearchProducts()}
                  placeholder="fone bluetooth com cancelamento de ruído"
                  className="text-sm bg-accent/20 border-border"
                />
                <Button onClick={handleSearchProducts} disabled={searching} variant="outline" className="gap-2 shrink-0">
                  {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  Buscar
                </Button>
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
                        {/* Preço aparece só para escolher — não entra no artigo. */}
                        {c.priceLabel || "sem preço"}
                        {c.rating ? ` · ${c.rating}★` : ""}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div>
              <Label className="text-xs">Ou cole o link do produto (Amazon ou Mercado Livre)</Label>
              <div className="flex gap-2">
                <Input value={productUrl} onChange={(e) => setProductUrl(e.target.value)} placeholder="https://www.amazon.com.br/dp/..." className="text-sm bg-accent/20 border-border" />
                <Button onClick={handleReadProduct} disabled={reading} variant="outline" className="gap-2 shrink-0">
                  {reading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />}
                  Ler página
                </Button>
              </div>
            </div>

            {/* Sempre visível, e não só quando um link do ML é detectado: quem
                procura onde pôr o "ID do Mercado Livre" não acha um campo que
                aparece condicionalmente — e sai achando que a integração não
                existe. */}
            <div>
              <Label className="text-xs">Link de afiliado do Mercado Livre (só para produtos do ML)</Label>
              <Input value={mlAffiliateUrl} onChange={(e) => setMlAffiliateUrl(e.target.value)} placeholder="https://mercadolivre.com/sec/..." className="text-sm bg-accent/20 border-border" />
              <p className="text-[11px] text-muted-foreground mt-1">
                O Mercado Livre <strong>não tem um ID de afiliado global</strong> como a Amazon: o link é gerado por produto
                na Central de Afiliados do ML e colado aqui. Deixe vazio se o produto for da Amazon.
              </p>
            </div>

            {affiliate?.problem && (
              <div className="rounded-lg border border-amber-500/30 p-3 flex gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-300">{affiliate.problem}</p>
              </div>
            )}

            <div>
              <Label className="text-xs mb-1 block">Tipo de análise</Label>
              <Select value={experience} onValueChange={(v) => setExperience(v as ExperienceType)}>
                <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="research">Análise baseada em pesquisa</SelectItem>
                  <SelectItem value="hands_on">Produto testado por mim</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground mt-1">
                Em "pesquisa", o texto é proibido de dizer que você testou — e isso é verificado no resultado.
              </p>
            </div>

            <div>
              <Label className="text-xs">Informações do produto (revise antes de gerar — é o que vira fato no texto)</Label>
              <Textarea value={productNotes} onChange={(e) => setProductNotes(e.target.value)} placeholder="Ficha técnica, o que a página diz, o que usuários relatam..." className="min-h-[100px] text-sm bg-accent/20 border-border" />
            </div>
          </>
        )}

        {mode === "comparativo" && (
          <div className="rounded-lg border border-border p-3 space-y-2">
            <Label className="text-xs">Produtos a comparar (2 a 6) *</Label>
            <p className="text-[11px] text-muted-foreground">
              Cada nome é procurado no seu catálogo de links e depois na busca da Amazon — é assim que cada linha da
              tabela sai com o link de afiliado do produto certo. Nome que não for encontrado entra sem botão.
            </p>
            {comparedNames.map((nome, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  value={nome}
                  onChange={(e) =>
                    setComparedNames((prev) => prev.map((n, j) => (j === i ? e.target.value : n)))
                  }
                  placeholder={`Produto ${i + 1}`}
                  className="text-sm bg-accent/20 border-border"
                />
                {comparedNames.length > 2 && (
                  <button
                    onClick={() => setComparedNames((prev) => prev.filter((_, j) => j !== i))}
                    className="p-2 rounded text-muted-foreground hover:text-destructive shrink-0"
                    title="Remover"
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
                <Plus className="w-3.5 h-3.5" /> Adicionar produto
              </Button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">
              {mode === "review" ? "Nome do produto *" : mode === "comparativo" ? "Tema da comparação *" : "Tema do artigo *"}
            </Label>
            <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={mode === "review" ? "Fone Bluetooth XYZ Pro" : mode === "comparativo" ? "melhor fone bluetooth até R$300" : "Como economizar energia em casa"} className="text-sm bg-accent/20 border-border" />
          </div>
          <div>
            <Label className="text-xs">Palavra-chave principal</Label>
            <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="fone bluetooth até 200 reais" className="text-sm bg-accent/20 border-border" />
          </div>
          <div>
            <Label className="text-xs">Público-alvo</Label>
            <Input value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="quem quer o primeiro fone sem fio" className="text-sm bg-accent/20 border-border" />
          </div>
          <div>
            <Label className="text-xs mb-1 block">Modelo de IA</Label>
            <ModelSelector value={modelId} onChange={setModelId} />
          </div>
        </div>

        {/* Material de pesquisa vale para os dois modos: é onde entra a
            transcrição do vídeo, e um review também pode nascer de um vídeo. */}
        <div>
          <div>
            <Label className="text-xs">Material de pesquisa (opcional — vem preenchido da Central de Scraping)</Label>
            <Textarea value={sourceMaterial} onChange={(e) => setSourceMaterial(e.target.value)} placeholder="Cole aqui a pesquisa que embasa o artigo..." className="min-h-[90px] text-sm bg-accent/20 border-border" />
          </div>
        </div>

        <div>
          <Label className="text-xs mb-1 block">Tamanho do artigo</Label>
          <Select value={length} onValueChange={(v) => setLength(v as ArticleLength)}>
            <SelectTrigger className="bg-accent/20 border-border max-w-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(LENGTH_LABELS) as ArticleLength[]).map((k) => (
                <SelectItem key={k} value={k}>{LENGTH_LABELS[k]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground mt-1">
            {length === "curto"
              ? "Uma chamada só — mais rápido e mais barato."
              : "Escrito por partes: pauta primeiro, depois cada seção. Demora mais e não corta no meio."}
          </p>
        </div>

        <div className="rounded-lg border border-border/60 p-3 space-y-2">
          <Label className="text-xs flex items-center gap-1.5">
            <Video className="w-3.5 h-3.5 text-primary" />
            Vídeo dentro do artigo
          </Label>
          <div className="flex flex-wrap gap-2">
            <button
              disabled
              title="Ainda não disponível — a geração automática entra numa fase própria"
              className="px-3 py-1.5 rounded-lg border border-border text-xs text-muted-foreground opacity-50 cursor-not-allowed"
            >
              Gerar automático (em breve)
            </button>
            {([
              ["link", "Colar link de um vídeo"],
              ["later", "Gerar depois"],
              ["none", "Sem vídeo"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                onClick={() => setVideoMode(value)}
                className={`px-3 py-1.5 rounded-lg border text-xs transition ${videoMode === value ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
              >
                {label}
              </button>
            ))}
          </div>

          {videoMode === "link" && (
            <div>
              <Input
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://youtu.be/... ou https://vimeo.com/... ou um .mp4"
                className="text-sm bg-accent/20 border-border"
              />
              {videoUrl.trim() && !videoEmbed && <p className="text-[11px] text-amber-400 mt-1">{VIDEO_URL_HELP}</p>}
              {videoEmbed && (
                <p className="text-[11px] text-emerald-400 mt-1">
                  Vídeo do {videoEmbed.provider === "file" ? "arquivo" : videoEmbed.provider} reconhecido — vai entrar logo
                  abaixo da resposta rápida, que é onde ele é visto sem rolagem.
                </p>
              )}
            </div>
          )}

          {videoMode === "later" && (
            <p className="text-[11px] text-muted-foreground">
              O artigo sai sem vídeo, com uma marcação invisível no HTML (<code>pmia:video-pendente</code>). Quando o vídeo
              estiver pronto, procure por ela no editor do WordPress para achar onde encaixá-lo.
            </p>
          )}
        </div>

        <Button onClick={handleGenerate} disabled={generating} className="w-full gap-2">
          {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {generating ? "Escrevendo..." : "Gerar artigo"}
        </Button>
      </div>

      {/* ── Prévia e publicação */}
      {content && (
        <div className="glass rounded-xl p-5 space-y-4">
          <h3 className="text-lg font-semibold text-foreground">Prévia</h3>

          {claims.length > 0 && (
            <div className="rounded-lg border border-red-500/40 p-3 flex gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p className="text-xs text-red-300">
                O texto afirma teste pessoal ({claims.join(", ")}) mas o modo escolhido é análise por pesquisa. Isso é
                conteúdo enganoso — gere de novo ou corrija antes de publicar.
              </p>
            </div>
          )}

          <div className="space-y-1 text-xs">
            <p className="text-foreground font-semibold text-sm">{content.title}</p>
            <p className="text-muted-foreground">Título SEO: {content.metaTitle || "—"}</p>
            <p className="text-muted-foreground">Meta: {content.metaDescription || "—"}</p>
            <p className="text-muted-foreground">Palavra-chave: {content.focusKeyword || "—"}</p>
            <p className="text-muted-foreground">Slug: /{content.slug}</p>
            {content.tags.length > 0 && <p className="text-muted-foreground">Tags: {content.tags.join(", ")}</p>}
          </div>

          {/* Capa: sem ela o post sai com um retângulo cinza no Discover, no
              compartilhamento e na home do site. */}
          <div className="rounded-lg border border-border p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-sm font-medium text-foreground">Imagem destacada</p>
                <p className="text-xs text-muted-foreground">
                  {featuredImageUrl ? "Vai como capa do post." : "Nenhuma — o post sairá sem imagem destacada."}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={handleGenerateCover} disabled={generatingCover} className="gap-1.5">
                {generatingCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
                {featuredImageUrl ? "Gerar outra" : "Gerar capa"}
              </Button>
            </div>
            <Input
              value={featuredImageUrl}
              onChange={(e) => setFeaturedImageUrl(e.target.value)}
              placeholder="ou cole a URL de uma imagem sua"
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
            // O HTML aqui é o mesmo que vai para o site: mostrar renderizado é
            // a única forma de revisar o que será publicado de fato.
            dangerouslySetInnerHTML={{ __html: finalHtml }}
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs mb-1 block">Site de destino</Label>
              <Select value={siteId} onValueChange={setSiteId}>
                <SelectTrigger className="bg-accent/20 border-border"><SelectValue placeholder="Escolha um site" /></SelectTrigger>
                <SelectContent>
                  {sites.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Categorias (separadas por vírgula)</Label>
              <Input value={categories} onChange={(e) => setCategories(e.target.value)} placeholder="Reviews, Áudio" className="text-sm bg-accent/20 border-border" />
            </div>
            <div>
              <Label className="text-xs mb-1 block">Como publicar</Label>
              <Select value={publishStatus} onValueChange={(v) => setPublishStatus(v as "draft" | "publish" | "future")}>
                <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Rascunho (revisar no site)</SelectItem>
                  <SelectItem value="publish">Publicar agora</SelectItem>
                  <SelectItem value="future">Agendar</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {publishStatus === "future" && (
            <div>
              <Label className="text-xs mb-1 block">Data e hora da publicação</Label>
              <Input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="text-sm bg-accent/20 border-border max-w-xs"
              />
              {/* O WordPress publica na hora quando a data já passou — melhor
                  dizer isso aqui do que a pessoa descobrir com o post no ar. */}
              {scheduledAt && new Date(scheduledAt).getTime() < Date.now() + 60_000 && (
                <p className="text-xs text-red-300 mt-1">
                  Esse horário já passou (ou está a menos de um minuto). O WordPress publicaria na hora.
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
                    {issue.level === "block" ? "Bloqueio: " : "Aviso: "}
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
              Gerar post desta rede e abrir no Publicar Direto
            </Button>
          </div>

          <Button onClick={handlePublish} disabled={publishing || sites.length === 0 || blocked} className="w-full gap-2">
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {publishStatus === "draft"
              ? "Enviar rascunho para o site"
              : publishStatus === "future"
                ? "Agendar no site"
                : "Publicar no site"}
          </Button>

          {sites.length === 0 && (
            <p className="text-[11px] text-muted-foreground text-center">
              Cadastre um site WordPress acima para poder publicar.
            </p>
          )}

          {result && (
            <div className="rounded-lg border border-emerald-500/30 p-3">
              <p className="text-xs text-emerald-400">
                {result.status === "draft" ? "Rascunho criado" : "Publicado"} —{" "}
                <a href={result.url} target="_blank" rel="noreferrer" className="underline">
                  abrir no site
                </a>
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
