import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Clock3, Loader2, PauseCircle, Play, Plus, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/apiClient";
import type { WordPressSite } from "@/services/wordpressService";
import {
  MAX_BATCH_ITEMS,
  batchStatusFromItems,
  type ContentBatch,
  type ContentBatchKind,
  type ContentBatchPublishMode,
} from "../../../cf-shared/contentBatch";

const DEFAULTS = {
  siteId: "",
  kind: "article" as ContentBatchKind,
  publishMode: "draft" as ContentBatchPublishMode,
  keyword: "",
  audience: "",
  categories: "",
  sourceMaterial: "",
  topics: "",
};

function statusLabel(status: ContentBatch["status"]): string {
  return {
    queued: "Na fila",
    running: "Processando",
    completed: "Concluído",
    partial: "Concluído com falhas",
    failed: "Falhou",
    cancelled: "Cancelado",
  }[status];
}

function statusIcon(status: ContentBatch["status"]) {
  if (status === "completed") return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
  if (status === "failed" || status === "partial") return <AlertCircle className="w-4 h-4 text-destructive" />;
  if (status === "cancelled") return <XCircle className="w-4 h-4 text-muted-foreground" />;
  if (status === "running") return <Loader2 className="w-4 h-4 text-primary animate-spin" />;
  return <Clock3 className="w-4 h-4 text-amber-500" />;
}

function itemSummary(batch: ContentBatch): string {
  const done = batch.items.filter((item) => item.status === "succeeded").length;
  const failed = batch.items.filter((item) => item.status === "failed").length;
  const pending = batch.items.filter((item) => item.status === "queued" || item.status === "running").length;
  return `${done} concluído(s) · ${failed} falha(s) · ${pending} pendente(s)`;
}

export function ContentBatchPanel({ sites }: { sites: WordPressSite[] }) {
  const [batches, setBatches] = useState<ContentBatch[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form, setForm] = useState(DEFAULTS);

  const load = useCallback(async (showError = false) => {
    try {
      const response = await apiFetch("/api/content-batches");
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar os lotes.");
      setBatches(data.batches || []);
    } catch (error) {
      if (showError) toast.error(error instanceof Error ? error.message : "Erro ao carregar os lotes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    setForm((current) => current.siteId ? current : { ...current, siteId: sites[0]?.id || "" });
  }, [sites]);

  const topics = useMemo(
    () => form.topics.split("\n").map((topic) => topic.trim()).filter(Boolean),
    [form.topics],
  );

  const summary = useMemo(() => ({
    queued: batches.filter((batch) => batch.status === "queued").length,
    running: batches.filter((batch) => batch.status === "running").length,
    failed: batches.filter((batch) => batch.status === "failed" || batch.status === "partial").length,
  }), [batches]);

  const create = async () => {
    if (topics.length === 0) return toast.error("Adicione pelo menos um tema.");
    if (topics.length > MAX_BATCH_ITEMS) return toast.error(`O lote aceita no máximo ${MAX_BATCH_ITEMS} temas.`);
    if (!form.siteId) return toast.error("Escolha o site de destino.");

    setSaving(true);
    try {
      const response = await apiFetch("/api/content-batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId: form.siteId,
          siteLabel: sites.find((site) => site.id === form.siteId)?.label,
          kind: form.kind,
          publishMode: form.publishMode,
          keyword: form.keyword,
          audience: form.audience,
          categories: form.categories.split(",").map((item) => item.trim()).filter(Boolean),
          sourceMaterial: form.sourceMaterial,
          topics,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível criar o lote.");
      setBatches((current) => [data.batch, ...current].slice(0, 50));
      setForm({ ...DEFAULTS, siteId: form.siteId });
      setOpen(false);
      toast.success("Lote criado. O primeiro item será processado pelo próximo ciclo.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao criar lote.");
    } finally {
      setSaving(false);
    }
  };

  const action = async (batch: ContentBatch, actionName: "cancel" | "retry") => {
    setBusyId(batch.id);
    try {
      const response = await apiFetch("/api/content-batches", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: batch.id, action: actionName }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível atualizar o lote.");
      setBatches((current) => current.map((item) => item.id === batch.id ? data.batch : item));
      toast.success(actionName === "cancel" ? "Lote cancelado." : "Falhas reencaminhadas para a fila.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao atualizar o lote.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Play className="w-4 h-4 text-primary" /> Geração em massa
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            Crie até {MAX_BATCH_ITEMS} artigos por lote com acompanhamento, cancelamento e retry.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => void load(true)} disabled={loading} className="gap-1.5">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
          <Button size="sm" onClick={() => setOpen((value) => !value)} className="gap-1.5">
            <Plus className="w-3.5 h-3.5" /> Novo lote
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Na fila</p><p className="text-xl font-semibold text-amber-500">{summary.queued}</p></div>
        <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Processando</p><p className="text-xl font-semibold text-primary">{summary.running}</p></div>
        <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Com atenção</p><p className="text-xl font-semibold text-destructive">{summary.failed}</p></div>
      </div>

      {open && (
        <div className="border-t pt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="md:col-span-2">
            <Label className="text-xs">Temas — um por linha</Label>
            <Textarea
              value={form.topics}
              onChange={(event) => setForm({ ...form, topics: event.target.value })}
              placeholder={"Como escolher um notebook para trabalhar\nMelhores ferramentas de produtividade em 2026"}
              className="min-h-[120px] text-sm bg-accent/20 border-border"
            />
            <p className={`text-[11px] mt-1 ${topics.length > MAX_BATCH_ITEMS ? "text-destructive" : "text-muted-foreground"}`}>
              {topics.length}/{MAX_BATCH_ITEMS} temas
            </p>
          </div>
          <div>
            <Label className="text-xs">Site de destino</Label>
            <Select value={form.siteId} onValueChange={(siteId) => setForm({ ...form, siteId })}>
              <SelectTrigger><SelectValue placeholder="Escolha um site" /></SelectTrigger>
              <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Tipo</Label>
            <Select value={form.kind} onValueChange={(kind) => setForm({ ...form, kind: kind as ContentBatchKind })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="article">Artigo</SelectItem>
                <SelectItem value="news">Notícia</SelectItem>
                <SelectItem value="review">Review</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Destino</Label>
            <Select value={form.publishMode} onValueChange={(publishMode) => setForm({ ...form, publishMode: publishMode as ContentBatchPublishMode })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="draft">Salvar como rascunho</SelectItem><SelectItem value="publish">Publicar automaticamente</SelectItem></SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Palavra-chave comum</Label>
            <Input value={form.keyword} onChange={(event) => setForm({ ...form, keyword: event.target.value })} placeholder="opcional" />
          </div>
          <div>
            <Label className="text-xs">Categorias</Label>
            <Input value={form.categories} onChange={(event) => setForm({ ...form, categories: event.target.value })} placeholder="tecnologia, guias" />
          </div>
          <div className="md:col-span-2">
            <Label className="text-xs">Público</Label>
            <Input value={form.audience} onChange={(event) => setForm({ ...form, audience: event.target.value })} placeholder="leitores brasileiros iniciantes" />
          </div>
          <div className="md:col-span-2">
            <Label className="text-xs">Material-fonte comum</Label>
            <Textarea value={form.sourceMaterial} onChange={(event) => setForm({ ...form, sourceMaterial: event.target.value })} placeholder="Opcional: fatos, links ou briefing para orientar todos os artigos." className="min-h-[80px] text-sm bg-accent/20 border-border" />
          </div>
          <div className="md:col-span-2 flex gap-2">
            <Button size="sm" onClick={() => void create()} disabled={saving || sites.length === 0} className="gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Criar lote
            </Button>
            <Button size="sm" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
          </div>
          {sites.length === 0 && <p className="md:col-span-2 text-xs text-amber-500">Cadastre um site WordPress antes de criar um lote.</p>}
        </div>
      )}

      {loading && batches.length === 0 ? (
        <div className="py-8 text-center text-xs text-muted-foreground">Carregando lotes…</div>
      ) : batches.length === 0 ? (
        <div className="py-8 text-center text-xs text-muted-foreground">Nenhum lote criado ainda.</div>
      ) : (
        <div className="space-y-2">
          {batches.map((batch) => (
            <div key={batch.id} className="rounded-lg border border-border p-3 text-xs space-y-2">
              <div className="flex items-start gap-3">
                {statusIcon(batch.status)}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="font-medium">{batch.siteLabel || batch.siteId}</p>
                    <span className="text-muted-foreground">{statusLabel(batch.status)}</span>
                  </div>
                  <p className="text-muted-foreground mt-1">{batch.kind} · {batch.publishMode === "publish" ? "publicação automática" : "rascunho"} · {itemSummary(batch)}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {(batch.status === "queued" || batch.status === "running") && (
                    <Button variant="outline" size="sm" className="h-8 gap-1" disabled={busyId === batch.id} onClick={() => void action(batch, "cancel")}>
                      <PauseCircle className="w-3.5 h-3.5" /><span className="hidden sm:inline">Cancelar</span>
                    </Button>
                  )}
                  {(batch.status === "failed" || batch.status === "partial") && batch.items.some((item) => item.status === "failed" && item.attempts < batch.maxAttempts) && (
                    <Button variant="outline" size="sm" className="h-8 gap-1" disabled={busyId === batch.id} onClick={() => void action(batch, "retry")}>
                      <RefreshCw className="w-3.5 h-3.5" /><span className="hidden sm:inline">Tentar falhas</span>
                    </Button>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                {batch.items.map((item) => (
                  <div key={item.id} className="flex items-center gap-2 rounded-md bg-muted/30 px-2 py-1.5">
                    {item.status === "succeeded" ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : item.status === "failed" ? <AlertCircle className="w-3.5 h-3.5 text-destructive shrink-0" /> : item.status === "running" ? <Loader2 className="w-3.5 h-3.5 text-primary animate-spin shrink-0" /> : item.status === "cancelled" ? <XCircle className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> : <Clock3 className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                    <span className="truncate flex-1">{item.topic}</span>
                    <span className="text-muted-foreground shrink-0">{item.status === "succeeded" ? "ok" : item.status === "failed" ? `falhou (${item.attempts}/${batch.maxAttempts})` : item.status}</span>
                    {item.postUrl && <a href={item.postUrl} target="_blank" rel="noreferrer" className="text-primary shrink-0">Abrir</a>}
                  </div>
                ))}
              </div>
              {batch.lastError && <p className="text-destructive break-words">{batch.lastError}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
