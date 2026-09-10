import { useState, useEffect } from "react";
import { MessageSquareReply, Clock, Trash2, Loader2, Plus, Info } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { toast } from "sonner";
import { useIdioma, type Traduzir } from "@/contexts/IdiomaContext";
import { TextoRico } from "@/components/TextoRico";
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
import { CabecalhoDaPagina } from "@/components/CascaDaPagina";

function timeAgo(t: Traduzir, dateStr: string | null): string {
  if (!dateStr) return t("dm.nuncaDisparou");
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return t("dm.haMinutos", { quantos: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t("dm.haHoras", { quantas: hours });
  const days = Math.floor(hours / 24);
  return t("dm.haDias", { quantos: days });
}

function ruleSummary(t: Traduzir, rule: CommentRule): string {
  const kw = rule.keywords.slice(0, 3).join(", ") + (rule.keywords.length > 3 ? "…" : "");
  const delay = rule.delayMinutes > 0 ? t("dm.apos", { quantos: rule.delayMinutes }) : t("dm.naHora");
  return t("dm.resumo", { palavras: kw, quando: delay });
}

export default function CommentAutomations() {
  const { t } = useIdioma();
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
      .catch(() => toast.error(t("dm.erroCarregar")))
      .finally(() => setLoading(false));
  }, [t]);

  const toggleActive = async (rule: CommentRule) => {
    setToggling(rule.id);
    const newActive = !rule.is_active;
    try {
      setRules(await setCommentRuleActive(rule.id, newActive));
      toast.success(newActive ? t("dm.ativada", { nome: rule.name }) : t("dm.pausada", { nome: rule.name }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("dm.erroAtualizar"));
    } finally {
      setToggling(null);
    }
  };

  const handleDelete = async (rule: CommentRule) => {
    try {
      await deleteCommentRule(rule.id);
      setRules((prev) => prev.filter((r) => r.id !== rule.id));
      toast.success(t("dm.removida", { nome: rule.name }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("dm.erroExcluir"));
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
      toast.error(t("dm.dêNome"));
      return;
    }
    const account = metaAccounts.find((a) => a.id === newMetaAccountId);
    if (!account?.igUserId) {
      toast.error(t("dm.selecioneContaErro"));
      return;
    }
    const keywords = newKeywords.split(",").map((k) => k.trim()).filter(Boolean);
    if (keywords.length === 0) {
      toast.error(t("dm.informePalavras"));
      return;
    }
    if (!newDmMessage.trim()) {
      toast.error(t("dm.escrevaMensagem"));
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
      <CabecalhoDaPagina
        titulo={t("dm.titulo")}
        subtitulo={t("dm.subtitulo")}
        Icone={MessageSquareReply}
        acoes={
          <button
            onClick={() => setModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            <MessageSquareReply className="w-4 h-4" /> {t("dm.novaRegra")}
          </button>
        }
      />

      <div className="flex items-start gap-2 rounded-lg border border-border bg-accent/20 p-3 text-xs text-muted-foreground">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          <TextoRico texto={t("dm.comoFunciona")} />
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : rules.length === 0 ? (
        <EmptyState
          title={t("dm.semRegra")}
          description={t("dm.semRegraDescricao")}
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
                  <p className="text-sm text-muted-foreground truncate">{ruleSummary(t, rule)}</p>
                </div>
              </div>

              <div className="flex items-center gap-6 shrink-0">
                <div className="text-right hidden sm:block">
                  <p className="text-sm font-medium text-foreground">{t("dm.execucoes", { quantas: rule.runs })}</p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1 justify-end">
                    <Clock className="w-3 h-3" /> {timeAgo(t, rule.last_run)}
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
                  title={t("dm.excluirRegra")}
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
            <DialogTitle>{t("dm.novaRegra")}</DialogTitle>
            <DialogDescription>{t("dm.novaRegraDescricao")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="rule-name">{t("dm.nomeRegra")}</Label>
              <Input
                id="rule-name"
                placeholder={t("dm.exemploNome")}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>{t("dm.contaInstagram")}</Label>
              {metaAccounts.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {t("dm.semContaIg")}
                </p>
              ) : (
                <Select value={newMetaAccountId} onValueChange={setNewMetaAccountId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("dm.selecioneConta")} />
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
              <Label htmlFor="rule-keywords">{t("dm.palavrasChave")}</Label>
              <Input
                id="rule-keywords"
                placeholder={t("dm.exemploPalavras")}
                value={newKeywords}
                onChange={(e) => setNewKeywords(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>{t("dm.tipoCorrespondencia")}</Label>
                <Select value={newMatchType} onValueChange={(v) => setNewMatchType(v as CommentMatchType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="contains">{t("dm.contem")}</SelectItem>
                    <SelectItem value="exact">{t("dm.exato")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="rule-delay">{t("dm.atraso")}</Label>
                <Input
                  id="rule-delay"
                  type="number"
                  min={0}
                  placeholder={t("dm.atrasoPlaceholder")}
                  value={newDelayMinutes}
                  onChange={(e) => setNewDelayMinutes(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rule-dm">{t("dm.mensagemDm")}</Label>
              <Textarea
                id="rule-dm"
                placeholder={t("dm.exemploMensagem")}
                value={newDmMessage}
                onChange={(e) => setNewDmMessage(e.target.value)}
                rows={4}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <Label htmlFor="activate-now" className="cursor-pointer">{t("dm.ativarJa")}</Label>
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
              {t("comum.cancelar")}
            </button>
            <button
              onClick={handleCreate}
              disabled={creating}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {t("dm.criarRegra")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
