import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, BookOpen, CheckCircle2, Link2, ListTree, Loader2, Network, ScanSearch, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/apiClient";
import { generateRaw } from "@/services/aiService";
import type { WordPressSite } from "@/services/wordpressService";
import {
  DEFAULT_CLUSTER_SATELLITES,
  MAX_STRATEGY_ITEMS,
  parseStrategyTitles,
  uniqueTitles,
  type CannibalizationRisk,
  type ContentStrategyProject,
} from "../../../cf-shared/contentStrategy";

type InterlinkSuggestion = {
  id: number;
  title: string;
  url: string;
  score: number;
  anchor: string | null;
  alreadyLinked: boolean;
  canInject: boolean;
};

type InterlinkReport = {
  post: { id: number; title: string; url: string; status: string };
  suggestions: InterlinkSuggestion[];
  inspectedPosts: number;
};

async function responseJson(response: Response, fallback: string) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || fallback);
  return data;
}

export function ContentStrategyPanel({ sites, modelId }: { sites: WordPressSite[]; modelId: string }) {
  const [section, setSection] = useState<"links" | "cluster" | "glossary">("links");
  const [siteId, setSiteId] = useState("");
  const selectedSite = useMemo(() => sites.find((site) => site.id === siteId), [sites, siteId]);

  const [postId, setPostId] = useState("");
  const [linkReport, setLinkReport] = useState<InterlinkReport | null>(null);
  const [selectedLinks, setSelectedLinks] = useState<number[]>([]);
  const [appendRelated, setAppendRelated] = useState(true);
  const [linkBusy, setLinkBusy] = useState<"scan" | "apply" | null>(null);

  const [pillar, setPillar] = useState("");
  const [satellites, setSatellites] = useState("");
  const [clusterAudience, setClusterAudience] = useState("");
  const [clusterBusy, setClusterBusy] = useState<"plan" | "queue" | null>(null);

  const [glossaryTopic, setGlossaryTopic] = useState("");
  const [glossaryLetters, setGlossaryLetters] = useState("A, B, C, D, E");
  const [termsPerLetter, setTermsPerLetter] = useState("3");
  const [glossaryAudience, setGlossaryAudience] = useState("");
  const [glossaryIntent, setGlossaryIntent] = useState("definição, como funciona, problemas e soluções, SEO/GEO/AEO");
  const [glossaryTerms, setGlossaryTerms] = useState("");
  const [glossaryBusy, setGlossaryBusy] = useState<"plan" | "queue" | null>(null);

  const [risks, setRisks] = useState<CannibalizationRisk[]>([]);
  const [projects, setProjects] = useState<ContentStrategyProject[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);

  useEffect(() => {
    if (!siteId && sites[0]?.id) setSiteId(sites[0].id);
  }, [siteId, sites]);

  const loadProjects = async () => {
    setLoadingProjects(true);
    try {
      const response = await apiFetch("/api/content-strategy");
      const data = await responseJson(response, "Não foi possível carregar os projetos editoriais.");
      setProjects(data.projects || []);
    } catch {
      // Lista vazia é normal para uma conta que ainda não criou projetos.
    } finally {
      setLoadingProjects(false);
    }
  };

  useEffect(() => { void loadProjects(); }, []);

  const scanLinks = async () => {
    if (!siteId) return toast.error("Escolha o site.");
    if (!/^\d+$/.test(postId)) return toast.error("Informe o ID numérico do post.");
    setLinkBusy("scan");
    try {
      const response = await apiFetch("/api/wp-interlinks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "scan", siteId, postId: Number(postId) }),
      });
      const data = await responseJson(response, "Não foi possível analisar os links.");
      setLinkReport(data);
      setSelectedLinks([]);
      toast.success("O artigo foi comparado com " + data.inspectedPosts + " posts do site.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha na análise de links.");
    } finally {
      setLinkBusy(null);
    }
  };

  const applyLinks = async () => {
    if (!linkReport || !selectedLinks.length) return toast.error("Selecione até três artigos relacionados.");
    setLinkBusy("apply");
    try {
      const response = await apiFetch("/api/wp-interlinks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply",
          siteId,
          postId: linkReport.post.id,
          candidateIds: selectedLinks,
          appendRelated,
        }),
      });
      const data = await responseJson(response, "Não foi possível atualizar os links.");
      toast.success(data.linked.length + " link(s) interno(s) gravado(s) no WordPress.");
      await scanLinks();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao aplicar links.");
    } finally {
      setLinkBusy(null);
    }
  };

  const toggleLink = (id: number, checked: boolean) => {
    setSelectedLinks((current) => {
      if (!checked) return current.filter((item) => item !== id);
      if (current.includes(id)) return current;
      if (current.length >= 3) {
        toast.warning("O limite seguro é de três links por operação.");
        return current;
      }
      return [...current, id];
    });
  };

  const planCluster = async () => {
    if (!pillar.trim()) return toast.error("Informe a palavra-chave da página pilar.");
    setClusterBusy("plan");
    try {
      const prompt = [
        "Crie exatamente " + DEFAULT_CLUSTER_SATELLITES + " pautas satélites para um cluster SEO/GEO/AEO.",
        "Página pilar: " + pillar.trim(),
        clusterAudience.trim() ? "Público: " + clusterAudience.trim() : "",
        "Cada pauta deve cobrir uma intenção diferente, complementar a pilar e não competir com ela.",
        "Responda somente com um array JSON de strings em português.",
      ].filter(Boolean).join("\n");
      const generated = await generateRaw(prompt, modelId, 900);
      const titles = parseStrategyTitles(generated.content, DEFAULT_CLUSTER_SATELLITES);
      if (titles.length < 2) throw new Error("A IA não devolveu pautas suficientes.");
      setSatellites(titles.join("\n"));
      toast.success(titles.length + " pautas satélites planejadas.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao planejar cluster.");
    } finally {
      setClusterBusy(null);
    }
  };

  const parsedLetters = () => uniqueTitles(
    glossaryLetters.split(/[\s,;]+/).map((letter) => letter.trim().charAt(0).toUpperCase()).filter((letter) => /^[A-Z]$/.test(letter)),
    20,
  );

  const planGlossary = async () => {
    if (!glossaryTopic.trim()) return toast.error("Informe o tema do glossário.");
    const letters = parsedLetters();
    if (!letters.length) return toast.error("Informe ao menos uma letra de A a Z.");
    const amount = Math.max(1, Math.min(15, Number(termsPerLetter) || 1));
    const total = Math.min(MAX_STRATEGY_ITEMS, letters.length * amount);
    setGlossaryBusy("plan");
    try {
      const prompt = [
        "Planeje " + total + " títulos de verbetes para um glossário editorial sobre " + glossaryTopic.trim() + ".",
        "Use estas letras iniciais: " + letters.join(", ") + ". Distribua os verbetes entre elas.",
        glossaryAudience.trim() ? "Público: " + glossaryAudience.trim() : "",
        glossaryIntent.trim() ? "Intenções: " + glossaryIntent.trim() : "",
        "Os títulos devem ser úteis para SEO, GEO e AEO, sem duplicatas e sem canibalização óbvia.",
        "Responda somente com um array JSON de strings em português.",
      ].filter(Boolean).join("\n");
      const generated = await generateRaw(prompt, modelId, 1400);
      const titles = parseStrategyTitles(generated.content, total);
      if (!titles.length) throw new Error("A IA não devolveu verbetes válidos.");
      setGlossaryTerms(titles.join("\n"));
      toast.success(titles.length + " verbetes planejados.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao planejar glossário.");
    } finally {
      setGlossaryBusy(null);
    }
  };

  const scanCannibalization = async (topics: string[]) => {
    const response = await apiFetch("/api/content-strategy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "scan_cannibalization", siteId, topics }),
    });
    const data = await responseJson(response, "Não foi possível verificar canibalização.");
    setRisks(data.risks || []);
    return data.risks as CannibalizationRisk[];
  };

  const attachBatch = async (project: ContentStrategyProject) => {
    const response = await apiFetch("/api/content-batches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        siteId: project.siteId,
        siteLabel: project.siteLabel,
        kind: "article",
        publishMode: "draft",
        categories: [],
        audience: project.audience,
        topics: project.items.map((item) => item.title),
      }),
    });
    const data = await responseJson(response, "O plano foi salvo, mas a fila não pôde ser criada.");
    const update = await apiFetch("/api/content-strategy", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: project.id, action: "attach_batch", batchId: data.batch.id }),
    });
    await responseJson(update, "A fila foi criada, mas não pôde ser vinculada ao projeto.");
    await loadProjects();
    toast.success("Projeto salvo e enviado para a fila de geração em massa.");
  };

  const saveAndQueue = async (kind: "cluster" | "glossary") => {
    if (!siteId || !selectedSite) return toast.error("Escolha o site.");
    const satelliteTitles = parseStrategyTitles(satellites, MAX_STRATEGY_ITEMS - 1);
    const termTitles = parseStrategyTitles(glossaryTerms, MAX_STRATEGY_ITEMS);
    const topics = kind === "cluster" ? uniqueTitles([pillar, ...satelliteTitles]) : termTitles;
    if (kind === "cluster" && topics.length < 2) return toast.error("Adicione a página pilar e ao menos um satélite.");
    if (kind === "glossary" && !topics.length) return toast.error("Gere ou informe ao menos um verbete.");

    const setBusy = kind === "cluster" ? setClusterBusy : setGlossaryBusy;
    setBusy("queue");
    try {
      const foundRisks = await scanCannibalization(topics);
      const blockers = foundRisks.filter((risk) => risk.severity === "block");
      if (blockers.length) {
        toast.error("A fila foi bloqueada: revise " + blockers.length + " pauta(s) muito parecida(s) com artigos existentes.", { duration: 12000 });
        return;
      }
      const create = await apiFetch("/api/content-strategy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "cluster" ? {
          kind,
          siteId,
          name: pillar,
          pillar,
          satellites: satelliteTitles,
          audience: clusterAudience,
          intent: ["informacional", "GEO", "AEO"],
        } : {
          kind,
          siteId,
          name: "Glossário: " + glossaryTopic,
          terms: termTitles,
          audience: glossaryAudience,
          intent: glossaryIntent.split(",").map((item) => item.trim()).filter(Boolean),
        }),
      });
      const data = await responseJson(create, "Não foi possível salvar o projeto editorial.");
      await attachBatch(data.project);
      if (foundRisks.length) toast.warning(foundRisks.length + " possível(is) sobreposição(ões) foram registradas para revisão.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao enfileirar o projeto.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold flex items-center gap-2"><Network className="w-4 h-4 text-primary" /> Estratégia editorial GEO Método SEO</h3>
        <p className="text-xs text-muted-foreground mt-1">Interlinking, clusters pilar/satélites, glossário A–Z e prevenção de canibalização, integrados à fila confiável do Content Studio.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={section === "links" ? "default" : "outline"} onClick={() => setSection("links")} className="gap-1.5"><Link2 className="w-3.5 h-3.5" /> Links internos</Button>
        <Button size="sm" variant={section === "cluster" ? "default" : "outline"} onClick={() => setSection("cluster")} className="gap-1.5"><ListTree className="w-3.5 h-3.5" /> Cluster SEO</Button>
        <Button size="sm" variant={section === "glossary" ? "default" : "outline"} onClick={() => setSection("glossary")} className="gap-1.5"><BookOpen className="w-3.5 h-3.5" /> Glossário A–Z</Button>
      </div>

      <div>
        <Label className="text-xs">Site WordPress</Label>
        <Select value={siteId} onValueChange={(value) => { setSiteId(value); setLinkReport(null); setRisks([]); }}>
          <SelectTrigger><SelectValue placeholder="Escolha o site" /></SelectTrigger>
          <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {sites.length === 0 && <p className="text-xs text-amber-500">Cadastre um site WordPress para usar os módulos editoriais.</p>}

      {section === "links" && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
            <div><Label className="text-xs">ID do post que receberá os links</Label><Input value={postId} onChange={(event) => { setPostId(event.target.value); setLinkReport(null); }} placeholder="123" inputMode="numeric" /></div>
            <Button size="sm" onClick={() => void scanLinks()} disabled={linkBusy !== null || !siteId} className="gap-1.5">
              {linkBusy === "scan" ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />} Analisar relações
            </Button>
          </div>

          {linkReport && (
            <div className="space-y-2">
              <div className="rounded-lg border border-border p-3 text-xs">
                <p className="font-medium">{linkReport.post.title}</p>
                <p className="text-muted-foreground mt-1">{linkReport.inspectedPosts} artigos comparados · escolha até 3 destinos</p>
              </div>
              {linkReport.suggestions.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum artigo relacionado foi encontrado.</p> : linkReport.suggestions.map((item) => (
                <label key={item.id} className={"flex items-start gap-2 rounded-lg border p-3 text-xs " + (item.alreadyLinked ? "opacity-60" : "cursor-pointer border-border")}>
                  <input type="checkbox" className="mt-0.5" disabled={item.alreadyLinked} checked={selectedLinks.includes(item.id)} onChange={(event) => toggleLink(item.id, event.target.checked)} />
                  <span className="flex-1"><span className="font-medium">{item.title}</span><span className="block text-muted-foreground mt-1">{item.alreadyLinked ? "Já está vinculado" : item.anchor ? "Âncora contextual: " + item.anchor : "Sem âncora direta; será usado no bloco Leia também"}</span></span>
                  {item.score > 0 && <span className="text-primary">relevância {item.score}</span>}
                </label>
              ))}
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={appendRelated} onChange={(event) => setAppendRelated(event.target.checked)} /> Criar bloco “Leia também” quando não houver âncora contextual.</label>
              <Button size="sm" onClick={() => void applyLinks()} disabled={linkBusy !== null || !selectedLinks.length} className="gap-1.5">
                {linkBusy === "apply" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} Aplicar no WordPress
              </Button>
            </div>
          )}
        </div>
      )}

      {section === "cluster" && (
        <div className="space-y-3">
          <div><Label className="text-xs">Página pilar / palavra-chave principal</Label><Input value={pillar} onChange={(event) => { setPillar(event.target.value); setRisks([]); }} placeholder="Ex.: automação de marketing para pequenas empresas" /></div>
          <div><Label className="text-xs">Público e contexto</Label><Input value={clusterAudience} onChange={(event) => setClusterAudience(event.target.value)} placeholder="Ex.: gestores iniciantes de pequenas empresas" /></div>
          <div><Label className="text-xs">Pautas satélites — uma por linha</Label><Textarea rows={6} value={satellites} onChange={(event) => { setSatellites(event.target.value); setRisks([]); }} placeholder="Como começar...&#10;Ferramentas para...&#10;Erros comuns..." /></div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void planCluster()} disabled={clusterBusy !== null} className="gap-1.5">
              {clusterBusy === "plan" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Planejar 5 satélites com IA
            </Button>
            <Button size="sm" onClick={() => void saveAndQueue("cluster")} disabled={clusterBusy !== null || !siteId} className="gap-1.5">
              {clusterBusy === "queue" ? <Loader2 className="w-4 h-4 animate-spin" /> : <ListTree className="w-4 h-4" />} Validar e enfileirar cluster
            </Button>
          </div>
        </div>
      )}

      {section === "glossary" && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div><Label className="text-xs">Tema/nicho do glossário</Label><Input value={glossaryTopic} onChange={(event) => setGlossaryTopic(event.target.value)} placeholder="Ex.: inteligência artificial para marketing" /></div>
            <div><Label className="text-xs">Público</Label><Input value={glossaryAudience} onChange={(event) => setGlossaryAudience(event.target.value)} placeholder="Ex.: profissionais de marketing" /></div>
            <div><Label className="text-xs">Letras</Label><Input value={glossaryLetters} onChange={(event) => setGlossaryLetters(event.target.value)} placeholder="A, B, C, D, E" /></div>
            <div><Label className="text-xs">Termos por letra (1–15; lote máximo 20)</Label><Input value={termsPerLetter} onChange={(event) => setTermsPerLetter(event.target.value)} inputMode="numeric" /></div>
          </div>
          <div><Label className="text-xs">Intenções de busca</Label><Input value={glossaryIntent} onChange={(event) => setGlossaryIntent(event.target.value)} /></div>
          <div><Label className="text-xs">Verbetes — um por linha</Label><Textarea rows={7} value={glossaryTerms} onChange={(event) => { setGlossaryTerms(event.target.value); setRisks([]); }} placeholder="Algoritmo de busca&#10;Autoridade temática&#10;AEO..." /></div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void planGlossary()} disabled={glossaryBusy !== null} className="gap-1.5">
              {glossaryBusy === "plan" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Planejar verbetes com IA
            </Button>
            <Button size="sm" onClick={() => void saveAndQueue("glossary")} disabled={glossaryBusy !== null || !siteId} className="gap-1.5">
              {glossaryBusy === "queue" ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4" />} Validar e enfileirar glossário
            </Button>
          </div>
        </div>
      )}

      {risks.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-2 text-xs">
          <p className="font-medium flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-500" /> Risco de canibalização</p>
          {risks.map((risk) => <p key={risk.topic + risk.existing.id}><span className={risk.severity === "block" ? "text-destructive font-medium" : "text-amber-600"}>{risk.severity === "block" ? "Bloqueado" : "Revisar"}</span> · “{risk.topic}” se parece com <a href={risk.existing.url} target="_blank" rel="noreferrer" className="text-primary">{risk.existing.title}</a> ({Math.round(risk.score * 100)}%).</p>)}
        </div>
      )}

      <div className="border-t border-border pt-3">
        <p className="text-xs font-medium flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Projetos editoriais recentes</p>
        {loadingProjects ? <Loader2 className="w-4 h-4 animate-spin mt-2" /> : projects.length === 0 ? <p className="text-xs text-muted-foreground mt-2">Nenhum cluster ou glossário salvo ainda.</p> : (
          <div className="mt-2 grid gap-2">
            {projects.slice(0, 5).map((project) => (
              <div key={project.id} className="rounded-lg border border-border p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span><span className="font-medium">{project.name}</span><span className="block text-muted-foreground">{project.kind === "cluster" ? "Cluster" : "Glossário"} · {project.items.length} pautas · {project.status}</span></span>
                {project.status === "planned" && <Button size="sm" variant="outline" onClick={() => void attachBatch(project)}>Retomar fila</Button>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
