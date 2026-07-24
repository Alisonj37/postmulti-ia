import { useState, useEffect } from "react";
import { Zap, Clock, Trash2, Loader2, Plus, Info } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { toast } from "sonner";
import {
  loadAutomations,
  setAutomationActive,
  addAutomation,
  deleteAutomation,
  type Automation,
  type AutomationTrigger,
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

const TRIGGERS: { value: AutomationTrigger; label: string }[] = [
  { value: "post_published", label: "Post publicado agora" },
  { value: "post_scheduled", label: "Post agendado" },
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
  const [newWebhookUrl, setNewWebhookUrl] = useState("");
  const [activateNow, setActivateNow] = useState(true);

  useEffect(() => {
    setFlows(loadAutomations());
    setLoading(false);
  }, []);

  const toggleActive = async (automation: Automation) => {
    setToggling(automation.id);
    const newActive = !automation.is_active;
    setFlows(setAutomationActive(automation.id, newActive));
    toast.success(newActive ? `${automation.name} ativada` : `${automation.name} pausada`);
    setToggling(null);
  };

  const handleDelete = (automation: Automation) => {
    setFlows(deleteAutomation(automation.id));
    toast.success(`Fluxo "${automation.name}" removido`);
  };

  const resetForm = () => {
    setNewName("");
    setNewTrigger("");
    setNewWebhookUrl("");
    setActivateNow(true);
  };

  const handleCreate = async () => {
    const url = newWebhookUrl.trim();
    if (!newName.trim() || !newTrigger || !url) {
      toast.error("Preencha todos os campos");
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      toast.error("A URL do Webhook precisa começar com http:// ou https://");
      return;
    }

    setCreating(true);
    const item = addAutomation({
      name: newName.trim(),
      trigger: newTrigger,
      webhookUrl: url,
      is_active: activateNow,
    });
    setFlows((prev) => [...prev, item]);
    toast.success(`Fluxo "${newName.trim()}" criado!`);
    setModalOpen(false);
    resetForm();
    setCreating(false);
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Automações</h1>
          <p className="text-muted-foreground text-sm">Dispare fluxos do n8n quando você publicar ou agendar um post</p>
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
          Cada fluxo dispara um <strong>Webhook do n8n</strong> quando o evento escolhido acontece — o próprio fluxo
          do n8n decide o que fazer (repostar, mandar email, gerar hashtags, salvar no Drive, etc.). Como não há um
          servidor rodando isso em segundo plano, o disparo só acontece enquanto a aba do PostMulti IA que publicou
          o post está aberta.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : flows.length === 0 ? (
        <EmptyState
          title="Nenhuma automação ainda"
          description="Crie um fluxo, cole a URL do Webhook do n8n e escolha quando ele deve disparar."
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
                  <Zap className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-foreground truncate">{flow.name}</h3>
                  <p className="text-sm text-muted-foreground truncate">
                    {triggerLabel(flow.trigger)} → webhook em {webhookHost(flow.webhookUrl)}
                  </p>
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
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Criar Novo Fluxo</DialogTitle>
            <DialogDescription>Escolha o gatilho e cole a URL do Webhook do n8n que deve ser chamada.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="flow-name">Nome do fluxo</Label>
              <Input
                id="flow-name"
                placeholder="Ex: Repostar automaticamente"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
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
            </div>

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
