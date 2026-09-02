import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Clock3, ExternalLink, History, Loader2, Pause, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/apiClient";
import type { WordPressSite } from "@/services/wordpressService";
import type {
  ContentAutomationRule,
  ContentAutomationRun,
  ContentAutomationKind,
  ContentAutomationPublishMode,
} from "../../../cf-shared/contentAutomation";

type AutomationForm = {
  name: string; siteId: string; kind: ContentAutomationKind; niche: string; categories: string;
  publishMode: ContentAutomationPublishMode; mode: "interval" | "fixed"; intervalMinutes: string; times: string;
};

const DEFAULTS: AutomationForm = {
  name: "", siteId: "", kind: "news", niche: "", categories: "",
  publishMode: "draft", mode: "interval", intervalMinutes: "60", times: "08:00,12:00,18:00",
};

const formatWhen = (value?: string | null) => value
  ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
  : "Ainda não ocorreu";

const scheduleLabel = (rule: ContentAutomationRule) => rule.schedule.mode === "interval"
  ? `A cada ${Math.max(1, (rule.schedule.intervalMinutes || 60) / 60)}h`
  : `${rule.schedule.times?.join(", ") || "Sem horário"} · ${rule.schedule.timezone}`;

function stateOf(rule: ContentAutomationRule) {
  if (!rule.enabled) return { label: "Pausada", tone: "text-muted-foreground", icon: Pause };
  if (rule.runRequestedAt) return { label: "Na fila", tone: "text-amber-500", icon: Loader2 };
  if (rule.lastError) return { label: "Falhou", tone: "text-destructive", icon: AlertCircle };
  if (rule.nextRunAt && new Date(rule.nextRunAt).getTime() < Date.now() - 15 * 60_000) {
    return { label: "Atrasada", tone: "text-amber-500", icon: AlertCircle };
  }
  if (rule.lastSuccessAt) return { label: "Funcionando", tone: "text-emerald-500", icon: CheckCircle2 };
  return { label: "Aguardando", tone: "text-blue-500", icon: Clock3 };
}

export function ContentAutomationPanel({ sites }: { sites: WordPressSite[] }) {
  const [rules, setRules] = useState<ContentAutomationRule[]>([]);
  const [runs, setRuns] = useState<ContentAutomationRun[]>([]);
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [runningRuleId, setRunningRuleId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...DEFAULTS });

  const load = async (showError = false) => {
    try {
      const response = await apiFetch("/api/content-automations");
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível atualizar o painel");
      setRules(data.rules || []);
      setRuns(data.runs || []);
    } catch (error) {
      if (showError) toast.error(error instanceof Error ? error.message : "Erro ao atualizar");
    } finally { setLoading(false); }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const summary = useMemo(() => {
    const active = rules.filter((rule) => rule.enabled).length;
    const failed = rules.filter((rule) => rule.enabled && Boolean(rule.lastError)).length;
    const healthy = rules.filter((rule) => rule.enabled && Boolean(rule.lastSuccessAt) && !rule.lastError).length;
    const queued = rules.filter((rule) => Boolean(rule.runRequestedAt)).length;
    return { active, failed, healthy, queued };
  }, [rules]);

  const create = async () => {
    setSaving(true);
    try {
      const response = await apiFetch("/api/content-automations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name || `${form.kind} automático`,
          enabled: true, siteId: form.siteId,
          siteLabel: sites.find((site) => site.id === form.siteId)?.label,
          kind: form.kind, niche: form.niche,
          categories: form.categories.split(",").map((item) => item.trim()).filter(Boolean),
          keywords: [], audience: "", publishMode: form.publishMode,
          schedule: form.mode === "interval"
            ? { mode: "interval", intervalMinutes: Number(form.intervalMinutes), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
            : { mode: "fixed", times: form.times.split(",").map((item) => item.trim()), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível criar a automação");
      setRules((current) => [...current, data.rule]);
      setForm({ ...DEFAULTS });
      setOpen(false);
      toast.success("Automação criada e pronta para o agendador");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar");
    } finally { setSaving(false); }
  };

  const toggle = async (rule: ContentAutomationRule) => {
    const response = await apiFetch("/api/content-automations", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: rule.id, enabled: !rule.enabled }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return toast.error(data.error || "Erro ao atualizar automação");
    setRules((items) => items.map((item) => item.id === rule.id ? data.rule : item));
    toast.success(data.rule.enabled ? "Automação ativada" : "Automação pausada");
  };

  const runNow = async (rule: ContentAutomationRule) => {
    setRunningRuleId(rule.id);
    try {
      const response = await apiFetch("/api/content-automations", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: rule.id, action: "run_now" }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Erro ao solicitar execução");
      setRules((items) => items.map((item) => item.id === rule.id ? data.rule : item));
      toast.success("Execução solicitada. O resultado aparecerá neste painel.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao executar");
    } finally { setRunningRuleId(null); }
  };

  const remove = async (id: string) => {
    if (!window.confirm("Excluir esta regra de automação? O histórico será preservado.")) return;
    const response = await apiFetch("/api/content-automations", {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
    });
    if (!response.ok) return toast.error("Erro ao excluir automação");
    setRules((items) => items.filter((item) => item.id !== id));
  };

  return <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div><h3 className="text-sm font-semibold flex items-center gap-2"><Clock3 className="w-4 h-4 text-primary" /> Controle das automações</h3>
      <p className="text-xs text-muted-foreground mt-1">Acompanhe geração e publicação, veja falhas e execute novamente quando precisar.</p></div>
      <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void load(true)} disabled={loading} className="gap-1.5"><RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Atualizar</Button>
      <Button size="sm" onClick={() => setOpen((value) => !value)} className="gap-1.5"><Plus className="w-3.5 h-3.5" /> Nova regra</Button></div>
    </div>

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
      <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Regras ativas</p><p className="text-xl font-semibold">{summary.active}</p></div>
      <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Funcionando</p><p className="text-xl font-semibold text-emerald-500">{summary.healthy}</p></div>
      <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Com falha</p><p className={`text-xl font-semibold ${summary.failed ? "text-destructive" : ""}`}>{summary.failed}</p></div>
      <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">Na fila</p><p className="text-xl font-semibold text-amber-500">{summary.queued}</p></div>
    </div>

    {open && <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-t pt-3">
      <div><Label className="text-xs">Nome</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Notícias de tecnologia" /></div>
      <div><Label className="text-xs">Site</Label><Select value={form.siteId} onValueChange={(siteId) => setForm({ ...form, siteId })}><SelectTrigger><SelectValue placeholder="Escolha o site" /></SelectTrigger><SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label}</SelectItem>)}</SelectContent></Select></div>
      <div><Label className="text-xs">Tipo</Label><Select value={form.kind} onValueChange={(kind) => setForm({ ...form, kind: kind as ContentAutomationKind })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="news">Notícia recente</SelectItem><SelectItem value="article">Artigo de nicho</SelectItem><SelectItem value="review">Review de produto</SelectItem></SelectContent></Select></div>
      <div><Label className="text-xs">Destino</Label><Select value={form.publishMode} onValueChange={(publishMode) => setForm({ ...form, publishMode: publishMode as ContentAutomationPublishMode })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="draft">Salvar como rascunho</SelectItem><SelectItem value="publish">Publicar automaticamente</SelectItem></SelectContent></Select></div>
      <div><Label className="text-xs">Nicho permitido</Label><Input value={form.niche} onChange={(e) => setForm({ ...form, niche: e.target.value })} placeholder="tecnologia, celulares e IA" /></div>
      <div><Label className="text-xs">Categorias (vírgula)</Label><Input value={form.categories} onChange={(e) => setForm({ ...form, categories: e.target.value })} placeholder="Tecnologia, IA" /></div>
      <div className="md:col-span-2 flex flex-wrap gap-2 items-end"><div className="flex gap-2"><Button type="button" size="sm" variant={form.mode === "interval" ? "default" : "outline"} onClick={() => setForm({ ...form, mode: "interval" })}>Intervalo</Button><Button type="button" size="sm" variant={form.mode === "fixed" ? "default" : "outline"} onClick={() => setForm({ ...form, mode: "fixed" })}>Horários fixos</Button></div>
      {form.mode === "interval" ? <Input className="max-w-48" value={form.intervalMinutes} onChange={(e) => setForm({ ...form, intervalMinutes: e.target.value })} placeholder="60 minutos" /> : <Input className="max-w-64" value={form.times} onChange={(e) => setForm({ ...form, times: e.target.value })} placeholder="08:00,12:00,18:00" />}
      <Button size="sm" disabled={saving} onClick={create}>{saving ? "Salvando..." : "Ativar regra"}</Button></div>
    </div>}

    {loading && rules.length === 0 ? <div className="py-8 text-center text-xs text-muted-foreground">Carregando automações...</div> : rules.length === 0 ? <div className="py-8 text-center text-xs text-muted-foreground">Nenhuma regra criada.</div> : <div className="space-y-2">
      {rules.map((rule) => {
        const state = stateOf(rule);
        const StateIcon = state.icon;
        return <div key={rule.id} className="rounded-lg border border-border p-3 text-xs space-y-2">
          <div className="flex items-start gap-3">
            <Switch checked={rule.enabled} onCheckedChange={() => void toggle(rule)} aria-label={rule.enabled ? "Pausar regra" : "Ativar regra"} />
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="font-medium">{rule.name}</p><span className={`inline-flex items-center gap-1 font-medium ${state.tone}`}><StateIcon className={`w-3.5 h-3.5 ${rule.runRequestedAt ? "animate-spin" : ""}`} />{state.label}</span></div>
              <p className="text-muted-foreground mt-1">{rule.siteLabel || rule.siteId} · {rule.categories.join(", ")} · {scheduleLabel(rule)} · {rule.publishMode === "publish" ? "publicação automática" : "rascunho"}</p>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" className="h-8 gap-1" disabled={runningRuleId === rule.id || Boolean(rule.runRequestedAt)} onClick={() => void runNow(rule)}><Play className="w-3.5 h-3.5" /><span className="hidden sm:inline">Executar agora</span></Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => void remove(rule.id)} aria-label="Excluir regra"><Trash2 className="w-4 h-4 text-destructive" /></Button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-md bg-muted/30 p-2 text-[11px]">
            <p><span className="text-muted-foreground">Última tentativa:</span> {formatWhen(rule.lastRunAt)}</p>
            <p><span className="text-muted-foreground">Último sucesso:</span> {formatWhen(rule.lastSuccessAt)}</p>
            <p><span className="text-muted-foreground">Próxima execução:</span> {rule.schedule.mode === "fixed" ? rule.schedule.times?.join(", ") : formatWhen(rule.nextRunAt)}</p>
          </div>
          {rule.lastError && <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-destructive"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /><span className="break-words">{rule.lastError}</span></div>}
        </div>;
      })}
    </div>}

    <div className="border-t pt-3">
      <Button variant="ghost" size="sm" className="gap-1.5 px-1" onClick={() => setHistoryOpen((value) => !value)}><History className="w-4 h-4" /> Histórico de execuções ({runs.length})</Button>
      {historyOpen && <div className="mt-2 space-y-2 max-h-96 overflow-y-auto">
        {runs.length === 0 ? <p className="text-xs text-muted-foreground py-3">O histórico começará a ser registrado nas próximas execuções.</p> : runs.slice(0, 30).map((run) => {
          const rule = rules.find((item) => item.id === run.ruleId);
          return <div key={run.id} className="flex items-start gap-2 rounded-lg border border-border p-3 text-xs">
            {run.status === "success" ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> : <AlertCircle className="w-4 h-4 text-destructive shrink-0" />}
            <div className="flex-1 min-w-0"><p className="font-medium">{rule?.name || "Regra removida"} · {run.status === "success" ? "Sucesso" : "Falha"}</p><p className="text-muted-foreground mt-1">{formatWhen(run.finishedAt || run.startedAt)} · {run.trigger === "manual" ? "execução manual" : "agendador"}</p>{run.candidateTitle && <p className="mt-1 truncate">{run.candidateTitle}</p>}{run.message && <p className={run.status === "success" ? "text-muted-foreground mt-1" : "text-destructive mt-1"}>{run.message}</p>}</div>
            {run.postUrl && <a href={run.postUrl} target="_blank" rel="noreferrer" className="text-primary inline-flex items-center gap-1">Abrir <ExternalLink className="w-3.5 h-3.5" /></a>}
          </div>;
        })}
      </div>}
    </div>
  </div>;
}
