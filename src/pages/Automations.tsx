import { useState, useEffect } from "react";
import { Zap, Clock, Trash2, Loader2, Plus, Info, Repeat, Webhook } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { toast } from "sonner";
import {
  loadAutomations,
  setAutomationActive,
  addAutomation,
  deleteAutomation,
  type Automation,
  type AutomationTrigger,
  type AutomationAction,
} from "@/services/automationsStore";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import AccountSelector from "@/components/AccountSelector";

const TRIGGERS: { value: AutomationTrigger; label: string }[] = [
  { value: "post_published", label: "Post publicado agora" },
  { value: "post_scheduled", label: "Post agendado" },
  { value: "instagram_post_detected", label: "Novo post detectado no Instagram" },
];

function triggerLabel(trigger: AutomationTrigger): string {
  return TRIGGERS.find((t) => t.value === trigger)?.label ?? trigger;
}

function webhookHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function automationSummary(a: Automation): string {
  if (a.action === "repost") {
    const n = a.repostAccountIds?.length ?? 0;
    return `${triggerLabel(a.trigger)} → repostar em ${n} conta${n !== 1 ? "s" : ""}`;
  }
  return `${triggerLabel(a.trigger)} → webhook em ${webhookHost(a.webhookUrl || "")}`;
}

function timeAgo(dateStr: string | null): string {
  if (!dateStr) return "Nunca disparou";
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `Há ${mins}min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Há ${hours}h`;
  const days = Math.floor(hours / 24);
  return `Há ${days}d`;
}

export default function Automations() {
  const [flows, setFlows] = useState<Automation[]>([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  // Form state
  const [newName, setNewName] = useState("");
  const [newTrigger, setNewTrigger] = useState<AutomationTrigger | "">("");
  const [newAction, setNewAction] = useState<AutomationAction>("webhook");
  const [newWebhookUrl, setNewWebhookUrl] = useState("");
  const [newRepostAccountIds, setNewRepostAccountIds] = useState<string[]>([]);
  const [activateNow, setActivateNow] = useState(true);

  useEffect(() => {
    loadAutomations()
      .then(setFlows)
      .catch(() => toast.error("Erro ao carregar automações"))
      .finally(() => setLoading(false));
  }, []);

  const toggleActive = async (automation: Automation) => {
    setToggling(automation.id);
    const newActive = !automation.is_active;
    try {
      setFlows(await setAutomationActive(automation.id, newActive));
      toast.success(newActive ? `${automation.name} ativada` : `${automation.name} pausada`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar fluxo");
    } finally {
      setToggling(null);
    }
  };

  const handleDelete = async (automation: Automation) => {
    try {
      await deleteAutomation(automation.id);
      setFlows((prev) => prev.filter((a) => a.id !== automation.id));
      toast.success(`Fluxo "${automation.name}" removido`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir fluxo");
    }
  };

  const resetForm = () => {
    setNewName("");
    setNewTrigger("");
    setNewAction("webhook");
    setNewWebhookUrl("");
    setNewRepostAccountIds([]);
    setActivateNow(true);
  };

  const handleCreate = async () => {
    if (!newName.trim()) {
      toast.error("Dê um nome ao fluxo");
      return;
    }
    const trigger = newTrigger;
    if (!trigger) {
      toast.error("Selecione o gatilho");
      return;
    }
    if (newAction === "webhook") {
      const url = newWebhookUrl.trim();
      if (!url) {
        toast.error("Cole a URL do Webhook");
        return;
      }
      if (!/^https?:\/\//i.test(url)) {
        toast.error("A URL do Webhook precisa começar com http:// ou https://");
        return;
      }
    } else if (newRepostAccountIds.length === 0) {
      toast.error("Selecione ao menos uma conta de destino para o repost");
      return;
    }

    setCreating(true);
    try {
      const item = await addAutomation({
        name: newName.trim(),
        trigger,
        action: newAction,
        webhookUrl: newAction === "webhook" ? newWebhookUrl.trim() : undefined,
        repostAccountIds: newAction === "repost" ? newRepostAccountIds : undefined,
        is_active: activateNow,
      });
      setFlows((prev) => [...prev, item]);
      toast.success(`Fluxo "${newName.trim()}" criado!`);
      setModalOpen(false);
      resetForm();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar fluxo");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Automações</h1>
          <p className="text-muted-foreground text-sm">Repost automático nativo, ou dispare fluxos do n8n ao publicar/agendar</p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
        >
          <Zap className="w-4 h-4" /> Novo Fluxo
        </button>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-border bg-accent/20 p-3 text-xs text-muted-foreground">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          <strong>Repost automático</strong> é 100% nativo — publica de novo em outras contas conectadas, sem
          precisar de nenhuma ferramenta externa. <strong>Webhook do n8n</strong> entrega o evento para um fluxo
          externo (n8n, Zapier, Make, etc.) que decide o que fazer. Os dois rodam no servidor e disparam sempre que um
          post é publicado — pelo Criar Post, pela Central de Scraping ou por uma IA conectada via MCP (Claude,
          ChatGPT, etc.) — sem precisar deixar nenhuma aba aberta.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : flows.length === 0 ? (
        <EmptyState
          title="Nenhuma automação ainda"
          description="Crie um fluxo de repost automático nativo, ou dispare um Webhook do n8n."
        />
      ) : (
        <div className="space-y-3">
          {flows.map((flow) => (
            <div
              key={flow.id}
              className="glass rounded-xl p-5 flex items-center justify-between hover:border-primary/20 transition-all"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${flow.is_active ? "bg-primary/10 text-primary" : "bg-accent text-muted-foreground"}`}>
                  {flow.action === "repost" ? <Repeat className="w-5 h-5" /> : <Webhook className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-foreground truncate">{flow.name}</h3>
                  <p className="text-sm text-muted-foreground truncate">{automationSummary(flow)}</p>
                </div>
              </div>

              <div className="flex items-center gap-6 shrink-0">
                <div className="text-right hidden sm:block">
                  <p className="text-sm font-medium text-foreground">{flow.runs} execuções</p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1 justify-end">
                    <Clock className="w-3 h-3" /> {timeAgo(flow.last_run)}
                  </p>
                </div>

                <button
                  onClick={() => toggleActive(flow)}
                  disabled={toggling === flow.id}
                  className={`relative w-11 h-6 rounded-full transition-colors ${flow.is_active ? "bg-primary" : "bg-accent"}`}
                >
                  {toggling === flow.id ? (
                    <Loader2 className="w-4 h-4 animate-spin absolute top-1 left-3.5 text-foreground" />
                  ) : (
                    <div
                      className={`absolute top-0.5 w-5 h-5 rounded-full bg-card shadow transition-transform ${
                        flow.is_active ? "translate-x-5" : "translate-x-0.5"
                      }`}
                    />
                  )}
                </button>

                <button
                  onClick={() => handleDelete(flow)}
                  className="text-muted-foreground hover:text-destructive transition-colors"
                  title="Excluir fluxo"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Criar Novo Fluxo */}
      <Dialog open={modalOpen} onOpenChange={(open) => { setModalOpen(open); if (!open) resetForm(); }}>
        <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Criar Novo Fluxo</DialogTitle>
            <DialogDescription>Escolha o que a automação deve fazer.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="flow-name">Nome do fluxo</Label>
              <Input
                id="flow-name"
                placeholder="Ex: Repostar Instagram no Facebook"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>Ação</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewAction("repost")}
                  className={`flex flex-col items-center gap-1.5 p-3 rounded-lg border text-sm transition-all ${
                    newAction === "repost" ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:border-primary/50"
                  }`}
                >
                  <Repeat className="w-4 h-4" />
                  Repost nativo
                </button>
                <button
                  type="button"
                  onClick={() => setNewAction("webhook")}
                  className={`flex flex-col items-center gap-1.5 p-3 rounded-lg border text-sm transition-all ${
                    newAction === "webhook" ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:border-primary/50"
                  }`}
                >
                  <Webhook className="w-4 h-4" />
                  Webhook n8n
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Gatilho</Label>
              <Select value={newTrigger} onValueChange={(v) => setNewTrigger(v as AutomationTrigger)}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o gatilho" />
                </SelectTrigger>
                <SelectContent>
                  {TRIGGERS.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {newTrigger === "instagram_post_detected" && (
                <p className="text-[11px] text-muted-foreground">
                  Verifica seu Instagram a cada poucos minutos e reposta o que você publicar por lá — inclusive
                  direto do app do Instagram. Publicações feitas por aqui são ignoradas, para não sair duplicado.
                  Exige a conta cadastrada em <strong>Meta Business Direto</strong>.
                </p>
              )}
            </div>

            {newAction === "webhook" ? (
              <div className="space-y-2">
                <Label htmlFor="flow-webhook">Webhook do n8n</Label>
                <Input
                  id="flow-webhook"
                  placeholder="https://seu-n8n.com/webhook/..."
                  value={newWebhookUrl}
                  onChange={(e) => setNewWebhookUrl(e.target.value)}
                />
                <p className="text-[11px] text-muted-foreground">
                  No n8n, adicione um nó "Webhook" ao seu fluxo e cole aqui a URL de produção dele.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <Label>Repostar automaticamente para</Label>
                <p className="text-[11px] text-muted-foreground -mt-1">
                  Sempre que você publicar um post, ele também será publicado nas contas marcadas abaixo (contas que
                  já receberam o post original são ignoradas automaticamente).
                </p>
                <AccountSelector selectedIds={newRepostAccountIds} onChange={setNewRepostAccountIds} />
              </div>
            )}

            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <Label htmlFor="activate-now" className="cursor-pointer">Ativar imediatamente</Label>
              <Switch
                id="activate-now"
                checked={activateNow}
                onCheckedChange={setActivateNow}
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <button
              onClick={() => { setModalOpen(false); resetForm(); }}
              className="px-4 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              Cancelar
            </button>
            <button
              onClick={handleCreate}
              disabled={creating}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Criar Fluxo
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
