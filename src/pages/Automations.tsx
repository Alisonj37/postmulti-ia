import { useState, useEffect } from "react";
import { Zap, Clock, MoreVertical, Loader2, Plus } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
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

interface Automation {
  id: string;
  name: string;
  description: string | null;
  type: string;
  is_active: boolean;
  runs: number;
  last_run: string | null;
}

const TRIGGERS = [
  { value: "new_post", label: "Novo post publicado" },
  { value: "schedule", label: "Agendamento (escolher dia/hora)" },
  { value: "new_follower", label: "Novo seguidor" },
  { value: "mention", label: "Menção recebida" },
];

const ACTIONS = [
  { value: "repost", label: "Repostar em outra rede" },
  { value: "email_report", label: "Enviar relatório por email" },
  { value: "hashtags", label: "Gerar hashtags com IA" },
  { value: "backup_drive", label: "Fazer backup no Google Drive" },
  { value: "dm_ai", label: "Responder DM com IA" },
];

function timeAgo(dateStr: string | null): string {
  if (!dateStr) return "Nunca";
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
  const [newTrigger, setNewTrigger] = useState("");
  const [newAction, setNewAction] = useState("");
  const [activateNow, setActivateNow] = useState(false);

  useEffect(() => {
    async function load() {
      const { data, error } = await supabase
        .from("automations")
        .select("id, name, description, type, is_active, runs, last_run")
        .order("created_at", { ascending: true });

      if (error) {
        console.error("Failed to load automations:", error);
        toast.error("Erro ao carregar automações");
      } else {
        setFlows((data as Automation[]) ?? []);
      }
      setLoading(false);
    }
    load();
  }, []);

  const toggleActive = async (automation: Automation) => {
    setToggling(automation.id);
    const newActive = !automation.is_active;

    const { error } = await supabase
      .from("automations")
      .update({ is_active: newActive, updated_at: new Date().toISOString() })
      .eq("id", automation.id);

    if (error) {
      toast.error("Erro ao atualizar automação");
      console.error(error);
    } else {
      setFlows((prev) =>
        prev.map((f) => (f.id === automation.id ? { ...f, is_active: newActive } : f))
      );
      toast.success(newActive ? `${automation.name} ativada` : `${automation.name} pausada`);
    }
    setToggling(null);
  };

  const resetForm = () => {
    setNewName("");
    setNewTrigger("");
    setNewAction("");
    setActivateNow(false);
  };

  const handleCreate = async () => {
    if (!newName.trim() || !newTrigger || !newAction) {
      toast.error("Preencha todos os campos");
      return;
    }

    setCreating(true);
    const triggerLabel = TRIGGERS.find((t) => t.value === newTrigger)?.label ?? newTrigger;
    const actionLabel = ACTIONS.find((a) => a.value === newAction)?.label ?? newAction;

    const { data, error } = await supabase
      .from("automations")
      .insert({
        name: newName.trim(),
        description: `${triggerLabel} → ${actionLabel}`,
        type: newAction,
        is_active: activateNow,
        config: { trigger: newTrigger, action: newAction },
      })
      .select("id, name, description, type, is_active, runs, last_run")
      .single();

    if (error) {
      toast.error("Erro ao criar fluxo");
      console.error(error);
    } else if (data) {
      setFlows((prev) => [...prev, data as Automation]);
      toast.success(`Fluxo "${newName.trim()}" criado!`);
      setModalOpen(false);
      resetForm();
    }
    setCreating(false);
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Automações</h1>
          <p className="text-muted-foreground text-sm">Fluxos de automação com n8n</p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
        >
          <Zap className="w-4 h-4" /> Novo Fluxo
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : flows.length === 0 ? (
        <EmptyState
          title="Nenhuma automação ainda"
          description="Crie fluxos de automação para turbinar suas redes sociais com o poder do n8n."
        />
      ) : (
        <div className="space-y-3">
          {flows.map((flow) => (
            <div
              key={flow.id}
              className="glass rounded-xl p-5 flex items-center justify-between hover:border-primary/20 transition-all"
            >
              <div className="flex items-center gap-4">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${flow.is_active ? "bg-primary/10 text-primary" : "bg-accent text-muted-foreground"}`}>
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-foreground">{flow.name}</h3>
                  <p className="text-sm text-muted-foreground">{flow.description}</p>
                </div>
              </div>

              <div className="flex items-center gap-6">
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

                <button className="text-muted-foreground hover:text-foreground transition-colors">
                  <MoreVertical className="w-4 h-4" />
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
            <DialogDescription>Configure o gatilho e a ação da automação.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="flow-name">Nome do fluxo</Label>
              <Input
                id="flow-name"
                placeholder="Ex: Repost automático no X"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>Gatilho</Label>
              <Select value={newTrigger} onValueChange={setNewTrigger}>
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
              <Label>Ação</Label>
              <Select value={newAction} onValueChange={setNewAction}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a ação" />
                </SelectTrigger>
                <SelectContent>
                  {ACTIONS.map((a) => (
                    <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
