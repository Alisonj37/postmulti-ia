import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Clock3, ExternalLink, History, Loader2, Pause, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/apiClient";
import AccountSelector from "@/components/AccountSelector";
import type { WordPressSite } from "@/services/wordpressService";
import type {
  ContentAutomationRule,
  ContentAutomationRun,
  ContentAutomationKind,
  ContentAutomationPublishMode,
} from "../../../cf-shared/contentAutomation";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { ChaveDeTexto } from "@/lib/i18n";

type AutomationForm = {
  name: string; siteId: string; kind: ContentAutomationKind; niche: string; categories: string;
  publishMode: ContentAutomationPublishMode; mode: "interval" | "fixed"; intervalMinutes: string; times: string;
};

const DEFAULTS: AutomationForm = {
  name: "", siteId: "", kind: "news", niche: "", categories: "",
  publishMode: "draft", mode: "interval", intervalMinutes: "60", times: "08:00,12:00,18:00",
};

// Estas três nasceram como funções de módulo com o texto embutido. Constante e
// função de módulo NÃO PODEM chamar hook, e `t` vem de um — então quem traduz é
// quem chama: a tradução é passada como argumento, e a função continua pura e
// testável fora do React.
type Tradutor = (chave: ChaveDeTexto, valores?: Record<string, string | number>) => string;

const formatWhen = (
  t: Tradutor,
  dataHora: (quando: Date | number | string) => string,
  value?: string | null,
) => (value ? dataHora(value) : t("auto.aindaNaoOcorreu"));

const scheduleLabel = (t: Tradutor, rule: ContentAutomationRule) =>
  rule.schedule.mode === "interval"
    ? t("auto.aCadaHoras", { horas: Math.max(1, (rule.schedule.intervalMinutes || 60) / 60) })
    : `${rule.schedule.times?.join(", ") || t("auto.semHorario")} · ${rule.schedule.timezone}`;

function stateOf(t: Tradutor, rule: ContentAutomationRule) {
  if (!rule.enabled) return { label: t("auto.pausada"), tone: "text-muted-foreground", icon: Pause };
  if (rule.runRequestedAt) return { label: t("auto.naFila"), tone: "text-amber-500", icon: Loader2 };
  if (rule.lastError) return { label: t("auto.falhou"), tone: "text-destructive", icon: AlertCircle };
  if (rule.nextRunAt && new Date(rule.nextRunAt).getTime() < Date.now() - 15 * 60_000) {
    return { label: t("auto.atrasada"), tone: "text-amber-500", icon: AlertCircle };
  }
  if (rule.lastSuccessAt) return { label: t("auto.funcionando"), tone: "text-emerald-500", icon: CheckCircle2 };
  return { label: t("auto.aguardando"), tone: "text-blue-500", icon: Clock3 };
}

export function ContentAutomationPanel({ sites }: { sites: WordPressSite[] }) {
  const { t, dataHora } = useIdioma();
  const [rules, setRules] = useState<ContentAutomationRule[]>([]);
  const [runs, setRuns] = useState<ContentAutomationRun[]>([]);
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [togglingRuleId, setTogglingRuleId] = useState<string | null>(null);
  const [runningRuleId, setRunningRuleId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...DEFAULTS });
  // Contas que recebem o resumo + imagem de cada artigo publicado.
  const [shareAccountIds, setShareAccountIds] = useState<string[]>([]);

  // `useCallback` por causa do `t`: com a mensagem de erro traduzida, `load`
  // passou a mudar a cada render, e a lista de dependências do efeito abaixo
  // deixou de ser honesta. Preso ao idioma, o efeito só se refaz quando o
  // idioma muda — o que custa um refetch e nada mais.
  const load = useCallback(async (showError = false) => {
    try {
      const response = await apiFetch("/api/content-automations");
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || t("auto.erroAtualizarPainel"));
      setRules(data.rules || []);
      setRuns(data.runs || []);
    } catch (error) {
      if (showError) toast.error(error instanceof Error ? error.message : t("auto.erroAtualizarGenerico"));
    } finally { setLoading(false); }
  }, [t]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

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
          name: form.name || t("auto.nomeAutomatico", { tipo: form.kind }),
          enabled: true, siteId: form.siteId,
          siteLabel: sites.find((site) => site.id === form.siteId)?.label,
          kind: form.kind, niche: form.niche,
          categories: form.categories.split(",").map((item) => item.trim()).filter(Boolean),
          keywords: [], audience: "", publishMode: form.publishMode,
          shareAccountIds: form.publishMode === "publish" ? shareAccountIds : [],
          schedule: form.mode === "interval"
            ? { mode: "interval", intervalMinutes: Number(form.intervalMinutes), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
            : { mode: "fixed", times: form.times.split(",").map((item) => item.trim()), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || t("auto.erroCriar"));
      setRules((current) => [...current, data.rule]);
      setForm({ ...DEFAULTS });
      setShareAccountIds([]);
      setOpen(false);
      toast.success(t("auto.criada"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar");
    } finally { setSaving(false); }
  };

  const toggle = async (rule: ContentAutomationRule, enabled: boolean) => {
    if (togglingRuleId === rule.id) return;
    setTogglingRuleId(rule.id);
    try {
      const response = await apiFetch("/api/content-automations", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: rule.id, enabled }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || t("auto.erroAtualizar"));
      setRules((items) => items.map((item) => item.id === rule.id ? data.rule : item));
      toast.success(data.rule.enabled ? t("auto.ativada") : t("auto.pausadaAviso"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("auto.erroAtualizar"));
    } finally {
      setTogglingRuleId(null);
    }
  };

  const runNow = async (rule: ContentAutomationRule) => {
    setRunningRuleId(rule.id);
    try {
      const response = await apiFetch("/api/content-automations", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: rule.id, action: "run_now" }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || t("auto.erroExecutar"));
      setRules((items) => items.map((item) => item.id === rule.id ? data.rule : item));
      toast.success(t("auto.execucaoSolicitada"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao executar");
    } finally { setRunningRuleId(null); }
  };

  const remove = async (id: string) => {
    if (!window.confirm(t("auto.confirmarExcluir"))) return;
    const response = await apiFetch("/api/content-automations", {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
    });
    if (!response.ok) return toast.error(t("auto.erroExcluir"));
    setRules((items) => items.filter((item) => item.id !== id));
  };

  return <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div><h3 className="text-sm font-semibold flex items-center gap-2"><Clock3 className="w-4 h-4 text-primary" /> {t("auto.titulo")}</h3>
      <p className="text-xs text-muted-foreground mt-1">{t("auto.subtitulo")}</p></div>
      <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void load(true)} disabled={loading} className="gap-1.5"><RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> {t("auto.atualizar")}</Button>
      <Button size="sm" onClick={() => setOpen((value) => !value)} className="gap-1.5"><Plus className="w-3.5 h-3.5" /> {t("auto.novaRegra")}</Button></div>
    </div>

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
      <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">{t("auto.regrasAtivas")}</p><p className="text-xl font-semibold">{summary.active}</p></div>
      <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">{t("auto.funcionando")}</p><p className="text-xl font-semibold text-emerald-500">{summary.healthy}</p></div>
      <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">{t("auto.comFalha")}</p><p className={`text-xl font-semibold ${summary.failed ? "text-destructive" : ""}`}>{summary.failed}</p></div>
      <div className="rounded-lg border border-border p-3"><p className="text-[11px] text-muted-foreground">{t("auto.naFila")}</p><p className="text-xl font-semibold text-amber-500">{summary.queued}</p></div>
    </div>

    {open && <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-t pt-3">
      <div><Label className="text-xs">{t("auto.nome")}</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("auto.exemploNome")} /></div>
      <div><Label className="text-xs">{t("auto.site")}</Label><Select value={form.siteId} onValueChange={(siteId) => setForm({ ...form, siteId })}><SelectTrigger><SelectValue placeholder={t("auto.escolhaSite")} /></SelectTrigger><SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label}</SelectItem>)}</SelectContent></Select></div>
      <div><Label className="text-xs">{t("auto.tipo")}</Label><Select value={form.kind} onValueChange={(kind) => setForm({ ...form, kind: kind as ContentAutomationKind })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="news">{t("auto.noticia")}</SelectItem><SelectItem value="article">{t("auto.artigoNicho")}</SelectItem><SelectItem value="review">{t("auto.review")}</SelectItem></SelectContent></Select></div>
      <div><Label className="text-xs">{t("auto.destino")}</Label><Select value={form.publishMode} onValueChange={(publishMode) => setForm({ ...form, publishMode: publishMode as ContentAutomationPublishMode })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="draft">{t("auto.salvarRascunho")}</SelectItem><SelectItem value="publish">{t("auto.publicarAutomatico")}</SelectItem></SelectContent></Select></div>
      <div><Label className="text-xs">{t("auto.nicho")}</Label><Input value={form.niche} onChange={(e) => setForm({ ...form, niche: e.target.value })} placeholder={t("auto.exemploNicho")} /></div>
      <div><Label className="text-xs">{t("auto.categorias")}</Label><Input value={form.categories} onChange={(e) => setForm({ ...form, categories: e.target.value })} placeholder={t("auto.exemploCategorias")} /></div>
      {form.publishMode === "publish" && <div className="md:col-span-2 space-y-1.5">
        <Label className="text-xs">{t("auto.divulgarNasRedes")}</Label>
        <p className="text-[11px] text-muted-foreground">{t("auto.divulgarExplica")}</p>
        <AccountSelector selectedIds={shareAccountIds} onChange={setShareAccountIds} />
      </div>}
      <div className="md:col-span-2 flex flex-wrap gap-2 items-end"><div className="flex gap-2"><Button type="button" size="sm" variant={form.mode === "interval" ? "default" : "outline"} onClick={() => setForm({ ...form, mode: "interval" })}>{t("auto.intervalo")}</Button><Button type="button" size="sm" variant={form.mode === "fixed" ? "default" : "outline"} onClick={() => setForm({ ...form, mode: "fixed" })}>{t("auto.horariosFixos")}</Button></div>
      {form.mode === "interval" ? <Input className="max-w-48" value={form.intervalMinutes} onChange={(e) => setForm({ ...form, intervalMinutes: e.target.value })} placeholder={t("auto.exemploIntervalo")} /> : <Input className="max-w-64" value={form.times} onChange={(e) => setForm({ ...form, times: e.target.value })} placeholder="08:00,12:00,18:00" />}
      <Button size="sm" disabled={saving} onClick={create}>{saving ? t("comum.salvando") : t("auto.ativarRegra")}</Button></div>
    </div>}

    {loading && rules.length === 0 ? <div className="py-8 text-center text-xs text-muted-foreground">{t("auto.carregandoRegras")}</div> : rules.length === 0 ? <div className="py-8 text-center text-xs text-muted-foreground">{t("auto.semRegras")}</div> : <div className="space-y-2">
      {rules.map((rule) => {
        const state = stateOf(t, rule);
        const StateIcon = state.icon;
        return <div key={rule.id} className="rounded-lg border border-border p-3 text-xs space-y-2">
          <div className="flex items-start gap-3">
            <Switch checked={rule.enabled} disabled={togglingRuleId === rule.id} onCheckedChange={(enabled) => void toggle(rule, enabled)} aria-label={rule.enabled ? t("auto.pausarRegra") : t("auto.ativarRegra")} />
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="font-medium">{rule.name}</p><span className={`inline-flex items-center gap-1 font-medium ${state.tone}`}><StateIcon className={`w-3.5 h-3.5 ${rule.runRequestedAt ? "animate-spin" : ""}`} />{state.label}</span></div>
              <p className="text-muted-foreground mt-1">{rule.siteLabel || rule.siteId} · {rule.categories.join(", ")} · {scheduleLabel(t, rule)} · {rule.publishMode === "publish" ? t("auto.publicacaoAutomatica") : t("auto.rascunho")}{rule.shareAccountIds?.length ? ` · ${t("auto.divulgaEm", { n: rule.shareAccountIds.length })}` : ""}</p>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" className="h-8 gap-1" disabled={!rule.enabled || runningRuleId === rule.id || Boolean(rule.runRequestedAt)} onClick={() => void runNow(rule)}><Play className="w-3.5 h-3.5" /><span className="hidden sm:inline">{t("auto.executarAgora")}</span></Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => void remove(rule.id)} aria-label={t("auto.excluirRegra")}><Trash2 className="w-4 h-4 text-destructive" /></Button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-md bg-muted/30 p-2 text-[11px]">
            <p><span className="text-muted-foreground">{t("auto.ultimaTentativa")}</span> {formatWhen(t, dataHora, rule.lastRunAt)}</p>
            <p><span className="text-muted-foreground">{t("auto.ultimoSucesso")}</span> {formatWhen(t, dataHora, rule.lastSuccessAt)}</p>
            <p><span className="text-muted-foreground">{t("auto.proximaExecucao")}</span> {rule.schedule.mode === "fixed" ? rule.schedule.times?.join(", ") : formatWhen(t, dataHora, rule.nextRunAt)}</p>
          </div>
          {rule.lastError && <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-destructive"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /><span className="break-words">{rule.lastError}</span></div>}
        </div>;
      })}
    </div>}

    <div className="border-t pt-3">
      <Button variant="ghost" size="sm" className="gap-1.5 px-1" onClick={() => setHistoryOpen((value) => !value)}><History className="w-4 h-4" /> {t("auto.historico", { quantas: runs.length })}</Button>
      {historyOpen && <div className="mt-2 space-y-2 max-h-96 overflow-y-auto">
        {runs.length === 0 ? <p className="text-xs text-muted-foreground py-3">{t("auto.semHistorico")}</p> : runs.slice(0, 30).map((run) => {
          const rule = rules.find((item) => item.id === run.ruleId);
          return <div key={run.id} className="flex items-start gap-2 rounded-lg border border-border p-3 text-xs">
            {run.status === "success" ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> : <AlertCircle className="w-4 h-4 text-destructive shrink-0" />}
            <div className="flex-1 min-w-0"><p className="font-medium">{rule?.name || t("auto.regraRemovida")} · {run.status === "success" ? t("auto.sucesso") : t("auto.falha")}</p><p className="text-muted-foreground mt-1">{formatWhen(t, dataHora, run.finishedAt || run.startedAt)} · {run.trigger === "manual" ? t("auto.execucaoManual") : t("auto.agendador")}</p>{run.candidateTitle && <p className="mt-1 truncate">{run.candidateTitle}</p>}{run.message && <p className={run.status === "success" ? "text-muted-foreground mt-1" : "text-destructive mt-1"}>{run.message}</p>}</div>
            {run.postUrl && <a href={run.postUrl} target="_blank" rel="noreferrer" className="text-primary inline-flex items-center gap-1">{t("auto.abrir")} <ExternalLink className="w-3.5 h-3.5" /></a>}
          </div>;
        })}
      </div>}
    </div>
  </div>;
}
