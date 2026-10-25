import { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, ImageIcon, Loader2, RefreshCw, ScanSearch } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiFetch } from "@/lib/apiClient";
import { edgeErrorMessage, fetchApiKeysForEdge, invokeEdgeFunction, type GenerateImageResponse } from "@/services/edgeFunctionDebug";
import type { WordPressSite } from "@/services/wordpressService";
import type { ImageRecoveryDiagnostic } from "../../../cf-shared/imageRecovery";

type ScanResult = {
  post: { id: number; title: string; url: string; status: string; featuredMediaId?: number };
  diagnostic: ImageRecoveryDiagnostic;
};

export function ContentImageRecoveryPanel({ sites }: { sites: WordPressSite[] }) {
  const [siteId, setSiteId] = useState("");
  const [postId, setPostId] = useState("");
  const [report, setReport] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [recovering, setRecovering] = useState<"featured" | string | null>(null);

  const selectedSite = useMemo(() => sites.find((site) => site.id === siteId), [sites, siteId]);

  const scan = async () => {
    if (!siteId) return toast.error("Escolha o site de destino.");
    if (!/^\d+$/.test(postId)) return toast.error("Informe o ID numérico do post no WordPress.");
    setScanning(true);
    try {
      const response = await apiFetch("/api/wp-image-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "scan", siteId, postId: Number(postId) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível analisar o post.");
      setReport(data);
      toast.success(data.diagnostic.issues.length ? "Diagnóstico concluído." : "Nenhum problema de imagem encontrado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao analisar imagens.");
    } finally {
      setScanning(false);
    }
  };

  const recover = async (kind: "featured" | "body", sourceUrl?: string) => {
    if (!report || !selectedSite) return;
    const recoveryKey = kind === "featured" ? "featured" : sourceUrl || "body";
    setRecovering(recoveryKey);
    try {
      const prompt = kind === "featured"
        ? "Imagem editorial profissional, horizontal 16:9, sem texto, para ilustrar o artigo: " + report.post.title + "."
        : "Imagem editorial profissional, horizontal 16:9, sem texto, para ilustrar uma seção do artigo: " + report.post.title + ". Evite logotipos e marcas registradas.";
      const { data, error } = await invokeEdgeFunction<GenerateImageResponse>("generate-image", {
        prompt,
        rawPrompt: true,
        quantity: 1,
        aspectRatio: "16:9",
        engine: "workers-ai",
        ...(await fetchApiKeysForEdge()),
      });
      if (error) throw new Error(edgeErrorMessage(error, "Não foi possível gerar a imagem de reposição."));
      const imageUrl = data?.imageUrls?.[0] || data?.imageUrl;
      if (!imageUrl) throw new Error("A geração não devolveu uma imagem.");
      const response = await apiFetch("/api/wp-image-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: kind === "featured" ? "replace_featured" : "replace_body",
          siteId,
          postId: report.post.id,
          imageUrl,
          sourceUrl,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Não foi possível gravar a imagem no WordPress.");
      toast.success(kind === "featured" ? "Capa reprocessada e salva na biblioteca do WordPress." : "Imagem do corpo substituída por uma cópia local.");
      await scan();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao reprocessar imagem.");
    } finally {
      setRecovering(null);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold flex items-center gap-2"><ImageIcon className="w-4 h-4 text-primary" /> Diagnóstico e recuperação de imagens</h3>
        <p className="text-xs text-muted-foreground mt-1">Analisa um artigo já publicado e troca imagens temporárias por attachments permanentes da Biblioteca de Mídia do WordPress.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_150px_auto] gap-2 items-end">
        <div>
          <Label className="text-xs">Site</Label>
          <Select value={siteId} onValueChange={(value) => { setSiteId(value); setReport(null); }}>
            <SelectTrigger><SelectValue placeholder="Escolha o site" /></SelectTrigger>
            <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label className="text-xs">ID do post</Label><Input value={postId} onChange={(event) => { setPostId(event.target.value); setReport(null); }} placeholder="123" inputMode="numeric" /></div>
        <Button size="sm" onClick={() => void scan()} disabled={scanning || sites.length === 0} className="gap-1.5">
          {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />} Analisar
        </Button>
      </div>

      {sites.length === 0 && <p className="text-xs text-amber-500">Cadastre um site WordPress antes de usar o diagnóstico.</p>}

      {report && (
        <div className="space-y-3 text-xs">
          <div className="rounded-lg border border-border p-3 flex flex-wrap items-center justify-between gap-2">
            <div><p className="font-medium">{report.post.title}</p><p className="text-muted-foreground mt-1">Post #{report.post.id} · {report.diagnostic.bodyImages.length} imagem(ns) no corpo</p></div>
            <a className="text-primary" href={report.post.url} target="_blank" rel="noreferrer">Abrir post</a>
          </div>

          {report.diagnostic.issues.length === 0 ? (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 flex gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />As imagens analisadas não usam URLs temporárias e a capa está configurada.</div>
          ) : (
            <div className="space-y-2">
              {report.diagnostic.issues.map((issue, index) => {
                const key = issue.code + "-" + (issue.imageUrl || index);
                return (
                  <div key={key} className="rounded-lg border border-border p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                    <AlertCircle className={"w-4 h-4 shrink-0 " + (issue.level === "block" ? "text-destructive" : "text-amber-500")} />
                    <p className="flex-1">{issue.message}</p>
                    {issue.code === "missing_featured" && (
                      <Button size="sm" variant="outline" disabled={recovering !== null} onClick={() => void recover("featured")} className="gap-1.5">
                        {recovering === "featured" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Reprocessar capa
                      </Button>
                    )}
                    {issue.code === "temporary_body_image" && issue.imageUrl && (
                      <Button size="sm" variant="outline" disabled={recovering !== null} onClick={() => void recover("body", issue.imageUrl)} className="gap-1.5">
                        {recovering === issue.imageUrl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Reprocessar imagem
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
