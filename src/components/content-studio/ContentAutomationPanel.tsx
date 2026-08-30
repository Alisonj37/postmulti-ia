import { useEffect, useState } from "react";
import { Clock3, Pause, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { apiFetch } from "@/lib/apiClient";
import type { WordPressSite } from "@/services/wordpressService";
import type { ContentAutomationRule, ContentAutomationKind, ContentAutomationPublishMode } from "../../../cf-shared/contentAutomation";

type AutomationForm = {
  name: string; siteId: string; kind: ContentAutomationKind; niche: string; categories: string;
  publishMode: ContentAutomationPublishMode; mode: "interval" | "fixed"; intervalMinutes: string; times: string;
};

const DEFAULTS: AutomationForm = {
  name: "", siteId: "", kind: "news", niche: "", categories: "",
  publishMode: "draft", mode: "interval", intervalMinutes: "60", times: "08:00,12:00,18:00",
};

export function ContentAutomationPanel({ sites }: { sites: WordPressSite[] }) {
  const [rules, setRules] = useState<ContentAutomationRule[]>([]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ ...DEFAULTS });

  const load = async () => {
    const response = await apiFetch("/api/content-automations");
    const data = await response.json().catch(() => ({}));
    if (response.ok) setRules(data.rules || []);
  };
  useEffect(() => { void load(); }, []);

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
  };
  const remove = async (id: string) => {
    const response = await apiFetch("/api/content-automations", {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
    });
    if (!response.ok) return toast.error("Erro ao excluir automação");
    setRules((items) => items.filter((item) => item.id !== id));
  };

  return <div className="rounded-xl border border-border bg-card/40 p-4 space-y-3">
    <div className="flex items-start justify-between gap-3">
      <div><h3 className="text-sm font-semibold flex items-center gap-2"><Clock3 className="w-4 h-4 text-primary" /> Automação de conteúdo</h3>
      <p className="text-xs text-muted-foreground mt-1">Crie notícias, artigos ou reviews por site e categoria. O agendador executa mesmo com o navegador fechado.</p></div>
      <Button size="sm" onClick={() => setOpen((value) => !value)} className="gap-1.5"><Plus className="w-3.5 h-3.5" /> Nova regra</Button>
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
    {rules.length > 0 && <div className="space-y-2">{rules.map((rule) => <div key={rule.id} className="flex items-center gap-3 rounded-lg border border-border p-3 text-xs"><Switch checked={rule.enabled} onCheckedChange={() => void toggle(rule)} /><div className="flex-1 min-w-0"><p className="font-medium">{rule.name} <span className="text-muted-foreground">· {rule.kind} · {rule.publishMode === "publish" ? "publicação automática" : "rascunho"}</span></p><p className="text-muted-foreground truncate">{rule.siteLabel || rule.siteId} · {rule.categories.join(", ")} · {rule.lastError ? `Erro: ${rule.lastError}` : rule.nextRunAt ? `Próxima execução: ${new Date(rule.nextRunAt).toLocaleString()}` : "Aguardando agendador"}</p></div><Button variant="ghost" size="icon" onClick={() => void remove(rule.id)} aria-label="Excluir regra"><Trash2 className="w-4 h-4 text-destructive" /></Button></div>)}</div>}
  </div>;
}
