import { useState, useEffect, useCallback } from "react";
import { Users2, Plus, Trash2, Loader2, Info, Check, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import EmptyState from "@/components/EmptyState";
import PlatformIcon from "@/components/PlatformIcon";
import {
  fetchProfiles,
  createProfile,
  renameProfile,
  deleteProfile,
  assignAccounts,
  accountRef,
  ALL_PROFILES,
  type Profile,
  type Assignments,
} from "@/services/profilesService";
import { fetchAccounts, type ZernioAccount } from "@/services/lateService";

export default function Profiles() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [assignments, setAssignments] = useState<Assignments>({});
  const [accounts, setAccounts] = useState<ZernioAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<Profile | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const load = useCallback(async () => {
    try {
      // "all" so this page can assign accounts that belong to other profiles
      // — filtering here would hide exactly what needs organising.
      const [state, allAccounts] = await Promise.all([
        fetchProfiles(),
        fetchAccounts(ALL_PROFILES).catch(() => [] as ZernioAccount[]),
      ]);
      setProfiles(state.profiles);
      setAssignments(state.assignments);
      setAccounts(allAccounts);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao carregar perfis");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) return toast.error("Dê um nome ao perfil");
    setSaving(true);
    try {
      const profile = await createProfile(name);
      setProfiles((prev) => [...prev, profile]);
      setCreateOpen(false);
      setNewName("");
      toast.success(`Perfil "${profile.name}" criado`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar perfil");
    } finally {
      setSaving(false);
    }
  };

  const handleRename = async () => {
    if (!renaming) return;
    const name = renameValue.trim();
    if (!name) return toast.error("O nome não pode ficar vazio");
    setSaving(true);
    try {
      setProfiles(await renameProfile(renaming.id, name));
      setRenaming(null);
      toast.success("Perfil renomeado");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao renomear");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (profile: Profile) => {
    try {
      setProfiles(await deleteProfile(profile.id));
      setAssignments((prev) => {
        const next = { ...prev };
        for (const [ref, id] of Object.entries(next)) if (id === profile.id) delete next[ref];
        return next;
      });
      toast.success(`Perfil "${profile.name}" excluído — as contas ficaram sem perfil`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir");
    }
  };

  /** Moves an account into a profile, or out of it when it's already there. */
  const toggleAccount = async (account: ZernioAccount, profileId: string) => {
    const ref = accountRef("zernio", account._id);
    const target = assignments[ref] === profileId ? null : profileId;
    // Optimistic: the grid is the main interaction here and should feel instant.
    setAssignments((prev) => {
      const next = { ...prev };
      if (target) next[ref] = target;
      else delete next[ref];
      return next;
    });
    try {
      await assignAccounts([ref], target);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao mover a conta");
      load();
    }
  };

  const unassigned = accounts.filter((a) => !assignments[accountRef("zernio", a._id)]);

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground flex items-center gap-2">
            <Users2 className="w-7 h-7 text-primary" />
            Perfis
          </h1>
          <p className="text-muted-foreground text-sm">
            Separe as contas por cliente ou marca — e trabalhe em um perfil de cada vez
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} className="gap-2 shrink-0">
          <Plus className="w-4 h-4" /> Novo perfil
        </Button>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-border bg-accent/20 p-3 text-xs text-muted-foreground">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          O perfil escolhido no seletor do topo vale para <strong>todo o app</strong> — Criar Post, geração de
          imagem e vídeo, automações — e também para as IAs conectadas via <strong>MCP</strong>. Contas sem perfil
          continuam aparecendo apenas em "Todos os perfis".
        </p>
      </div>

      {profiles.length === 0 ? (
        <EmptyState
          title="Nenhum perfil ainda"
          description="Crie um perfil por cliente ou marca e arraste suas contas para dentro dele."
          ctaLabel="Criar primeiro perfil"
          onCta={() => setCreateOpen(true)}
        />
      ) : (
        <div className="space-y-4">
          {profiles.map((profile) => {
            const mine = accounts.filter((a) => assignments[accountRef("zernio", a._id)] === profile.id);
            return (
              <div key={profile.id} className="glass rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ background: profile.color }} />
                    <h2 className="font-bold text-foreground truncate">{profile.name}</h2>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {mine.length} conta{mine.length !== 1 ? "s" : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        setRenaming(profile);
                        setRenameValue(profile.name);
                      }}
                      className="p-1.5 text-muted-foreground hover:text-foreground transition"
                      title="Renomear"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(profile)}
                      className="p-1.5 text-muted-foreground hover:text-destructive transition"
                      title="Excluir perfil"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {accounts.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Nenhuma conta conectada ainda. Conecte suas redes em "Canais".
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {accounts.map((account) => {
                      const ref = accountRef("zernio", account._id);
                      const owner = assignments[ref];
                      const isMine = owner === profile.id;
                      const takenByOther = !!owner && !isMine;
                      return (
                        <button
                          key={account._id}
                          onClick={() => toggleAccount(account, profile.id)}
                          disabled={takenByOther}
                          title={
                            takenByOther
                              ? `Já está em ${profiles.find((p) => p.id === owner)?.name ?? "outro perfil"}`
                              : isMine
                                ? "Clique para tirar deste perfil"
                                : "Clique para adicionar a este perfil"
                          }
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition ${
                            isMine
                              ? "border-primary bg-primary/10 text-foreground"
                              : takenByOther
                                ? "border-border text-muted-foreground/40 cursor-not-allowed"
                                : "border-border text-muted-foreground hover:border-primary/50"
                          }`}
                        >
                          <PlatformIcon platform={account.platform || ""} size={14} />
                          <span className="max-w-[140px] truncate">
                            {account.name || account.username || account.platform}
                          </span>
                          {isMine && <Check className="w-3 h-3 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {accounts.length > 0 && (
        <div className="glass rounded-xl p-5">
          <h2 className="font-bold text-foreground mb-1">Sem perfil</h2>
          <p className="text-xs text-muted-foreground mb-3">
            {unassigned.length === 0
              ? "Todas as contas já estão em algum perfil."
              : "Estas contas só aparecem quando “Todos os perfis” está selecionado."}
          </p>
          <div className="flex flex-wrap gap-2">
            {unassigned.map((account) => (
              <span
                key={account._id}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border text-xs text-muted-foreground"
              >
                <PlatformIcon platform={account.platform || ""} size={14} />
                <span className="max-w-[140px] truncate">
                  {account.name || account.username || account.platform}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Novo perfil</DialogTitle>
            <DialogDescription>Um perfil por cliente ou marca que você gerencia.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="profile-name">Nome</Label>
            <Input
              id="profile-name"
              autoFocus
              placeholder="Ex: Notícia Digital Tec"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            />
          </div>
          <DialogFooter>
            <Button onClick={handleCreate} disabled={saving} className="gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Criar perfil
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Renomear perfil</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="rename">Nome</Label>
            <Input
              id="rename"
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleRename()}
            />
          </div>
          <DialogFooter>
            <Button onClick={handleRename} disabled={saving} className="gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
