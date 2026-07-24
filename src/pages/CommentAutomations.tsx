import { useState, useEffect } from "react";
import { MessageSquareReply, Clock, Trash2, Loader2, Plus, Info } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { toast } from "sonner";
import {
  loadCommentRules,
  setCommentRuleActive,
  addCommentRule,
  deleteCommentRule,
  type CommentRule,
  type CommentMatchType,
} from "@/services/commentAutomationsStore";
import { fetchMetaAccounts, type MetaAccount } from "@/services/metaService";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";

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

function ruleSummary(rule: CommentRule): string {
  const kw = rule.keywords.slice(0, 3).join(", ") + (rule.keywords.length > 3 ? "…" : "");
  const delay = rule.delayMinutes > 0 ? `após ${rule.delayMinutes}min` : "na hora";
  return `Comentário com "${kw}" → DM ${delay}`;
}

export default function CommentAutomations() {
  const [rules, setRules] = useState<CommentRule[]>([]);
  const [metaAccounts, setMetaAccounts] = useState<MetaAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  // Form state
  const [newName, setNewName] = useState("");
  const [newMetaAccountId, setNewMetaAccountId] = useState("");
  const [newKeywords, setNewKeywords] = useState("");
  const [newMatchType, setNewMatchType] = useState<CommentMatchType>("contains");
  const [newDelayMinutes, setNewDelayMinutes] = useState("0");
  const [newDmMessage, setNewDmMessage] = useState("");
  const [activateNow, setActivateNow] = useState(true);

  useEffect(() => {
    Promise.all([loadCommentRules(), fetchMetaAccounts().catch(() => ({ accounts: [] as MetaAccount[] }))])
      .then(([r, m]) => {
        setRules(r);
        setMetaAccounts(m.accounts.filter((a) => a.igUserId));
      })
      .catch(() => toast.error("Erro ao carregar regras"))
      .finally(() => setLoading(false));
  }, []);

  const toggleActive = async (rule: CommentRule) => {
    setToggling(rule.id);
    const newActive = !rule.is_active;
    try {
      setRules(await setCommentRuleActive(rule.id, newActive));
      toast.success(newActive ? `${rule.name} ativada` : `${rule.name} pausada`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar regra");
    } finally {
      setToggling(null);
    }
  };

  const handleDelete = async (rule: CommentRule) => {
    try {
      await deleteCommentRule(rule.id);
      setRules((prev) => prev.filter((r) => r.id !== rule.id));
      toast.success(`Regra "${rule.name}" removida`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir regra");
    }
  };

  const resetForm = () => {
    setNewName("");
    setNewMetaAccountId("");
    setNewKeywords("");
    setNewMatchType("contains");
    setNewDelayMinutes("0");
    setNewDmMessage("");
    setActivateNow(true);
  };

  const handleCreate = async () => {
    if (!newName.trim()) {
      toast.error("Dê um nome à regra");
      return;
    }
    const account = metaAccounts.find((a) => a.id === newMetaAccountId);
    if (!account?.igUserId) {
      toast.error("Selecione a conta do Instagram");
      return;
    }
    const keywords = newKeywords.split(",").map((k) => k.trim()).filter(Boolean);
    if (keywords.length === 0) {
      toast.error("Informe ao menos uma palavra-chave (separadas por vírgula)");
      return;
    }
    if (!newDmMessage.trim()) {
      toast.error("Escreva a mensagem que será enviada por DM");
      return;
    }

    setCreating(true);
    try {
      const item = await addCommentRule({
        name: newName.trim(),
        metaAccountId: account.id,
        igUserId: account.igUserId,
        keywords,
        matchType: newMatchType,
        delayMinutes: Math.max(0, Number(newDelayMinutes) || 0),
        dmMessage: newDmMessage.trim(),
        is_active: activateNow,
      });
      setRules((prev) => [...prev, item]);
      toast.success(`Regra "${newName.trim()}" criada!`);
      setModalOpen(false);
      resetForm();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar regra");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Comentário vira DM</h1>
          <p className="text-muted-foreground text-sm">
            Automação nativa: quando alguém comenta uma palavra-chave, o robô responde por DM no Instagram
          </p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
        >
          <MessageSquareReply className="w-4 h-4" /> Nova Regra
        </button>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-border bg-accent/20 p-3 text-xs text-muted-foreground">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          100% nativo, sem ManyChat/n8n/VPS. Requer duas coisas configuradas fora do app: (1) conectar a conta em{" "}
          <strong>Meta Business Direto</strong> com o Instagram Business Account ID e o Page Access Token; (2) no
          painel de apps da Meta, assinar o webhook de <strong>comments</strong> do Instagram apontando para{" "}
          <code>/api/instagram-webhook</code> deste app. Respostas imediatas (delay = 0) saem na hora; respostas com
          atraso ficam na fila e são enviadas por um job agendado (a cada ~5min), sem precisar de nenhuma aba aberta.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : rules.length === 0 ? (
        <EmptyState
          title="Nenhuma regra ainda"
          description="Crie uma regra: comentário com uma palavra-chave dispara uma DM automática."
        />
      ) : (
        <div className="space-y-3">
          {rules.map((rule) => (
            <div
              key={rule.id}
              className="glass rounded-xl p-5 flex items-center justify-between hover:border-primary/20 transition-all"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${rule.is_active ? "bg-primary/10 text-primary" : "bg-accent text-muted-foreground"}`}>
                  <MessageSquareReply className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-foreground truncate">{rule.name}</h3>
                  <p className="text-sm text-muted-foreground truncate">{ruleSummary(rule)}</p>
                </div>
              </div>

              <div className="flex items-center gap-6 shrink-0">
                <div className="text-right hidden sm:block">
                  <p className="text-sm font-medium text-foreground">{rule.runs} execuções</p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1 justify-end">
                    <Clock className="w-3 h-3" /> {timeAgo(rule.last_run)}
                  </p>
                </div>

                <button
                  onClick={() => toggleActive(rule)}
                  disabled={toggling === rule.id}
                  className={`relative w-11 h-6 rounded-full transition-colors ${rule.is_active ? "bg-primary" : "bg-accent"}`}
                >
                  {toggling === rule.id ? (
                    <Loader2 className="w-4 h-4 animate-spin absolute top-1 left-3.5 text-foreground" />
                  ) : (
                    <div
                      className={`absolute top-0.5 w-5 h-5 rounded-full bg-card shadow transition-transform ${
                        rule.is_active ? "translate-x-5" : "translate-x-0.5"
                      }`}
                    />
                  )}
                </button>

                <button
                  onClick={() => handleDelete(rule)}
                  className="text-muted-foreground hover:text-destructive transition-colors"
                  title="Excluir regra"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={modalOpen} onOpenChange={(open) => { setModalOpen(open); if (!open) resetForm(); }}>
        <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nova Regra</DialogTitle>
            <DialogDescription>Comentário com a palavra-chave → resposta automática por DM.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="rule-name">Nome da regra</Label>
              <Input
                id="rule-name"
                placeholder="Ex: Enviar link do produto"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>Conta do Instagram</Label>
              {metaAccounts.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Nenhuma conta com Instagram Business Account ID encontrada. Conecte uma em "Meta Business Direto"
                  primeiro.
                </p>
              ) : (
                <Select value={newMetaAccountId} onValueChange={setNewMetaAccountId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a conta" />
                  </SelectTrigger>
                  <SelectContent>
                    {metaAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>{a.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="rule-keywords">Palavras-chave (separadas por vírgula)</Label>
              <Input
                id="rule-keywords"
                placeholder="Ex: quero, preço, link"
                value={newKeywords}
                onChange={(e) => setNewKeywords(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Tipo de correspondência</Label>
                <Select value={newMatchType} onValueChange={(v) => setNewMatchType(v as CommentMatchType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="contains">Contém a palavra</SelectItem>
                    <SelectItem value="exact">Comentário exato</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="rule-delay">Atraso (minutos)</Label>
                <Input
                  id="rule-delay"
                  type="number"
                  min={0}
                  placeholder="0 = na hora"
                  value={newDelayMinutes}
                  onChange={(e) => setNewDelayMinutes(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rule-dm">Mensagem da DM</Label>
              <Textarea
                id="rule-dm"
                placeholder="Ex: Oi! Aqui está o link que você pediu: ..."
                value={newDmMessage}
                onChange={(e) => setNewDmMessage(e.target.value)}
                rows={4}
              />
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
              Criar Regra
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
