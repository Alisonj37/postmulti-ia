import { useEffect, useState } from "react";
import { FileCode2, Gauge, Loader2, Radio, Save, ScanSearch, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/apiClient";
import type { WordPressSite } from "@/services/wordpressService";
import type { TechnicalSeoCheck } from "../../../cf-shared/technicalSeo";

async function responseJson(response: Response, fallback: string) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || fallback);
  return data;
}

export function ContentTechnicalSeoPanel({ sites }: { sites: WordPressSite[] }) {
  const [section, setSection] = useState<"audit" | "files" | "rankmath" | "indexing">("audit");
  const [siteId, setSiteId] = useState("");
  const [checks, setChecks] = useState<TechnicalSeoCheck[]>([]);
  const [robotsChecks, setRobotsChecks] = useState<TechnicalSeoCheck[]>([]);
  const [robots, setRobots] = useState("");
  const [llms, setLlms] = useState("");
  const [llmsError, setLlmsError] = useState("");
  const [rankMath, setRankMath] = useState("");
  const [rankMathError, setRankMathError] = useState("");
  const [indexUrls, setIndexUrls] = useState("");
  const [cwvUrl, setCwvUrl] = useState("");
  const [cwv, setCwv] = useState<{ performance: number; metrics: Record<string, string> } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!siteId && sites[0]?.id) setSiteId(sites[0].id);
  }, [siteId, sites]);

  const call = async (action: string, extra: Record<string, unknown> = {}) => {
    const response = await apiFetch("/api/content-technical-seo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, siteId, ...extra }),
    });
    return responseJson(response, "A operação de SEO técnico falhou.");
  };

  const load = async () => {
    if (!siteId) return toast.error("Escolha o site.");
    setBusy("load");
    try {
      const data = await call("load");
      setChecks(data.technicalChecks || []);
      setRobotsChecks(data.robotsChecks || []);
      setRobots(data.robots || "");
      setLlms(data.llms || "");
      setLlmsError(data.llmsError || "");
      setRankMath(data.rankMath ? JSON.stringify(data.rankMath, null, 2) : "");
      setRankMathError(data.rankMathError || "");
      setIndexUrls(data.site?.baseUrl || "");
      setCwvUrl(data.site?.baseUrl || "");
      toast.success("Auditoria técnica carregada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha na auditoria.");
    } finally {
      setBusy(null);
    }
  };

  const saveTextFile = async (kind: "robots" | "llms") => {
    setBusy(kind);
    try {
      await call(kind === "robots" ? "save_robots" : "save_llms", { content: kind === "robots" ? robots : llms });
      toast.success(kind === "robots" ? "robots.txt atualizado." : "llms.txt publicado na raiz do WordPress.");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao salvar arquivo.");
    } finally {
      setBusy(null);
    }
  };

  const generateLlms = async () => {
    setBusy("generate-llms");
    try {
      const data = await call("generate_llms");
      setLlms(data.content || "");
      toast.success("llms.txt montado com os conteúdos publicados.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao gerar llms.txt.");
    } finally {
      setBusy(null);
    }
  };

  const saveRankMath = async () => {
    setBusy("rankmath");
    try {
      const config = JSON.parse(rankMath);
      const data = await call("save_rankmath", { config });
      setRankMath(JSON.stringify(data.rankMath, null, 2));
      toast.success("Opções do Rank Math mescladas sem apagar campos existentes.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "JSON inválido.");
    } finally {
      setBusy(null);
    }
  };

  const ping = async () => {
    setBusy("indexnow");
    try {
      const urls = indexUrls.split(/\s+/).map((item) => item.trim()).filter(Boolean);
      const data = await call("indexnow", { urls });
      if (data.result?.submitted) toast.success(data.urls.length + " URL(s) enviadas ao IndexNow.");
      else toast.warning("O IndexNow recebeu a solicitação, mas não confirmou o envio.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no IndexNow.");
    } finally {
      setBusy(null);
    }
  };

  const runCwv = async () => {
    setBusy("cwv");
    try {
      const data = await call("cwv", { url: cwvUrl });
      setCwv(data);
      toast.success("Relatório mobile do PageSpeed carregado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no PageSpeed.");
    } finally {
      setBusy(null);
    }
  };

  const icon = (status: TechnicalSeoCheck["status"]) =>
    status === "pass" ? <span className="text-emerald-500">●</span> :
      status === "warn" ? <span className="text-amber-500">●</span> :
        <span className="text-destructive">●</span>;

  return (
    <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-primary" /> SEO técnico, indexação e Core Web Vitals</h3>
        <p className="text-xs text-muted-foreground mt-1">Audite canonical, Open Graph, schema e hreflang; gerencie robots/llms.txt, sitemap do Rank Math e IndexNow.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={section === "audit" ? "default" : "outline"} onClick={() => setSection("audit")}><ScanSearch className="w-3.5 h-3.5 mr-1.5" /> Auditoria</Button>
        <Button size="sm" variant={section === "files" ? "default" : "outline"} onClick={() => setSection("files")}><FileCode2 className="w-3.5 h-3.5 mr-1.5" /> robots/llms</Button>
        <Button size="sm" variant={section === "rankmath" ? "default" : "outline"} onClick={() => setSection("rankmath")}><ShieldCheck className="w-3.5 h-3.5 mr-1.5" /> Rank Math</Button>
        <Button size="sm" variant={section === "indexing" ? "default" : "outline"} onClick={() => setSection("indexing")}><Radio className="w-3.5 h-3.5 mr-1.5" /> Indexação/CWV</Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
        <div><Label className="text-xs">Site WordPress</Label><Select value={siteId} onValueChange={(value) => { setSiteId(value); setChecks([]); }}><SelectTrigger><SelectValue placeholder="Escolha o site" /></SelectTrigger><SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label}</SelectItem>)}</SelectContent></Select></div>
        <Button size="sm" onClick={() => void load()} disabled={busy !== null || !siteId}>{busy === "load" ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <ScanSearch className="w-4 h-4 mr-1.5" />} Carregar</Button>
      </div>

      {section === "audit" && (
        <div className="space-y-2">
          {[...checks, ...robotsChecks].length === 0 ? <p className="text-xs text-muted-foreground">Carregue o site para executar a auditoria.</p> : [...checks, ...robotsChecks].map((item) => (
            <div key={item.id} className="rounded-lg border border-border p-3 flex gap-2 text-xs">{icon(item.status)}<span><span className="font-medium">{item.label}</span><span className="block text-muted-foreground mt-1">{item.detail}</span></span></div>
          ))}
        </div>
      )}

      {section === "files" && (
        <div className="space-y-4">
          <div><Label className="text-xs">robots.txt</Label><Textarea rows={8} value={robots} onChange={(event) => setRobots(event.target.value)} className="font-mono text-xs" /><Button size="sm" className="mt-2" onClick={() => void saveTextFile("robots")} disabled={busy !== null || !robots}><Save className="w-4 h-4 mr-1.5" /> Salvar robots.txt</Button></div>
          <div className="border-t border-border pt-3"><Label className="text-xs">llms.txt</Label><Textarea rows={12} value={llms} onChange={(event) => setLlms(event.target.value)} className="font-mono text-xs" /><div className="flex flex-wrap gap-2 mt-2"><Button size="sm" variant="outline" onClick={() => void generateLlms()} disabled={busy !== null}><Sparkles className="w-4 h-4 mr-1.5" /> Gerar dos artigos</Button><Button size="sm" onClick={() => void saveTextFile("llms")} disabled={busy !== null || !llms}><Save className="w-4 h-4 mr-1.5" /> Publicar llms.txt</Button></div></div>
          {llmsError && <p className="text-xs text-amber-500">{llmsError} <a href="/postmulti-connector.php" download className="text-primary underline">Baixar conector atualizado</a></p>}
        </div>
      )}

      {section === "rankmath" && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">Editor avançado das opções reais de titles, general e sitemap. O salvamento faz merge raso e não remove configurações omitidas.</p>
          {rankMathError && <p className="text-xs text-amber-500">{rankMathError}</p>}
          <Textarea rows={18} value={rankMath} onChange={(event) => setRankMath(event.target.value)} className="font-mono text-xs" placeholder='{"titles":{},"general":{},"sitemap":{}}' />
          <Button size="sm" onClick={() => void saveRankMath()} disabled={busy !== null || !rankMath}><Save className="w-4 h-4 mr-1.5" /> Validar e salvar</Button>
        </div>
      )}

      {section === "indexing" && (
        <div className="space-y-4">
          <div><Label className="text-xs">URLs do próprio site — uma por linha</Label><Textarea rows={6} value={indexUrls} onChange={(event) => setIndexUrls(event.target.value)} /><Button size="sm" className="mt-2" onClick={() => void ping()} disabled={busy !== null || !indexUrls}><Radio className="w-4 h-4 mr-1.5" /> Enviar ao IndexNow</Button></div>
          <div className="border-t border-border pt-3"><Label className="text-xs">URL para Core Web Vitals/PageSpeed mobile</Label><div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2"><Input value={cwvUrl} onChange={(event) => setCwvUrl(event.target.value)} /><Button size="sm" onClick={() => void runCwv()} disabled={busy !== null || !cwvUrl}>{busy === "cwv" ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Gauge className="w-4 h-4 mr-1.5" />} Medir</Button></div></div>
          {cwv && <div className="rounded-lg border border-border p-3 text-xs"><p className="font-medium">Performance mobile: {cwv.performance}/100</p><div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-2">{Object.entries(cwv.metrics).map(([key, value]) => <span key={key}><span className="uppercase text-muted-foreground">{key}</span><span className="block font-medium">{value || "n/d"}</span></span>)}</div></div>}
        </div>
      )}
    </div>
  );
}
