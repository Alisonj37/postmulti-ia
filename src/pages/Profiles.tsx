import { useState, useEffect, useCallback } from "react";
import { Users2, Plus, Trash2, Loader2, Info, Check, Pencil, X, UserPlus } from "lucide-react";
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
  type AccountSource,
} from "@/services/profilesService";
import { fetchAccounts } from "@/services/lateService";
import { fetchMetaAccounts } from "@/services/metaService";
import { fetchYouTubeAccounts } from "@/services/youtubeService";
import { fetchLinkedInAccounts } from "@/services/linkedinService";
import { fetchSites } from "@/services/wordpressService";
import { fetchTikTokAccounts } from "@/services/tiktokService";
import { CabecalhoDaPagina } from "@/components/CascaDaPagina";

/**
 * One flat shape for accounts coming from all five backends, so the grid
 * below doesn't need a branch per source. `ref` is what the assignment map is
 * keyed by, and it already carries the source.
 */
interface AssignableAccount {
  ref: string;
  id: string;
  source: AccountSource;
  sourceLabel: string;
  name: string;
  platform: string;
}

const SOURCE_LABEL: Record<AccountSource, string> = {
  zernio: "Redes conectadas",
  meta: "Meta Business Direto",
  youtube: "YouTube Direto",
  linkedin: "LinkedIn Direto",
  wordpress: "Sites WordPress",
  tiktok: "TikTok Direto",
  affiliate: "Links de afiliado",
};

function build(source: AccountSource, id: string, name: string, platform: string): AssignableAccount {
  return { ref: accountRef(source, id), id, source, sourceLabel: SOURCE_LABEL[source], name, platform };
}

const SOURCE_ORDER: AccountSource[] = ["zernio", "meta", "youtube", "linkedin", "tiktok", "wordpress"];

/**
 * Groups accounts under their backend. Two accounts can share a name across
 * backends (the same Instagram reachable via Zernio and via Meta Direto), so
 * the source has to be visible or the user can't tell the chips apart.
 */
function groupBySource(list: AssignableAccount[]): [AccountSource, AssignableAccount[]][] {
  return SOURCE_ORDER.map((source) => [source, list.filter((a) => a.source === source)] as const)
    .filter(([, items]) => items.length > 0)
    .map(([source, items]) => [source, [...items]]);
}

/** Loads every account from every backend, unfiltered — this page is where they get organised. */
async function loadAllAccounts(): Promise<AssignableAccount[]> {
  const [zernio, meta, youtube, linkedin, tiktok, sites] = await Promise.all([
    fetchAccounts(ALL_PROFILES).catch(() => []),
    fetchMetaAccounts(ALL_PROFILES).then((r) => r.accounts).catch(() => []),
    fetchYouTubeAccounts(ALL_PROFILES).then((r) => r.accounts).catch(() => []),
    fetchLinkedInAccounts(ALL_PROFILES).then((r) => r.accounts).catch(() => []),
    fetchTikTokAccounts(ALL_PROFILES).then((r) => r.accounts).catch(() => []),
    fetchSites(ALL_PROFILES).then((r) => r.sites).catch(() => []),
  ]);
  return [
    ...zernio.map((a) => build("zernio", a._id, a.name || a.username || a.platform || "Conta", a.platform || "")),
    ...meta.map((a) => build("meta", a.id, a.label, a.igUserId ? "instagram" : "facebook")),
    ...youtube.map((a) => build("youtube", a.id, a.label, "youtube")),
    ...linkedin.map((a) => build("linkedin", a.id, a.label, "linkedin")),
    ...tiktok.map((a) => build("tiktok", a.id, a.displayName || a.label, "tiktok")),
    ...sites.map((s) => build("wordpress", s.id, s.label, "wordpress")),
  ];
}

export default function Profiles() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [assignments, setAssignments] = useState<Assignments>({});
  const [accounts, setAccounts] = useState<AssignableAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<Profile | null>(null);
  const [renameValue, setRenameValue] = useState("");
  // O perfil que está recebendo contas. Atribuir virou uma ação explícita em
  // vez de estar espalhada pelo cartão.
  const [adicionandoEm, setAdicionandoEm] = useState<Profile | null>(null);

  const load = useCallback(async () => {
    try {
      // "all" so this page can assign accounts that belong to other profiles
      // — filtering here would hide exactly what needs organising.
      const [state, allAccounts] = await Promise.all([fetchProfiles(), loadAllAccounts()]);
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
  const toggleAccount = async (account: AssignableAccount, profileId: string) => {
    const ref = account.ref;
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

  const unassigned = accounts.filter((a) => !assignments[a.ref]);

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <CabecalhoDaPagina
        titulo="Perfis"
        subtitulo="Separe as contas por cliente ou marca — e trabalhe em um perfil de cada vez"
        Icone={Users2}
        acoes={
          <Button onClick={() => setCreateOpen(true)} className="gap-2 shrink-0">
            <Plus className="w-4 h-4" /> Novo perfil
          </Button>
        }
      />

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
            const mine = accounts.filter((a) => assignments[a.ref] === profile.id);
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
                      onClick={() => setAdicionandoEm(profile)}
                      className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground hover:border-primary/50 hover:text-foreground transition"
                      title="Escolher contas para este perfil"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Adicionar contas</span>
                    </button>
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

                {/* SÓ AS CONTAS DESTE PERFIL.
                    Antes o cartão listava TODAS as contas da instalação, com
                    as do perfil marcadas e o resto apagado — era um editor de
                    atribuição disfarçado de perfil. Quem abria "Digital Tec"
                    com quatro contas via as trinta, e o perfil deixava de
                    parecer um espaço separado. Atribuir agora tem porta
                    própria: o botão "Adicionar contas". */}
                {mine.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {accounts.length === 0
                      ? 'Nenhuma conta conectada ainda. Conecte suas redes em "Canais".'
                      : 'Nenhuma conta neste perfil ainda — use "Adicionar contas".'}
                  </p>
                ) : (
                  groupBySource(mine).map(([source, items]) => (
                    <div key={source} className="space-y-1.5">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                        {SOURCE_LABEL[source]}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {items.map((account) => (
                          <span
                            key={account.ref}
                            className="group flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-primary bg-primary/10 text-xs text-foreground"
                          >
                            <PlatformIcon platform={account.platform} size={14} />
                            <span className="max-w-[140px] truncate">{account.name}</span>
                            <button
                              onClick={() => toggleAccount(account, profile.id)}
                              title={`Tirar de ${profile.name}`}
                              aria-label={`Tirar ${account.name} de ${profile.name}`}
                              className="text-muted-foreground hover:text-destructive transition"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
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
          <div className="space-y-3">
            {groupBySource(unassigned).map(([source, items]) => (
              <div key={source} className="space-y-1.5">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  {SOURCE_LABEL[source]}
                </p>
                <div className="flex flex-wrap gap-2">
                  {items.map((account) => (
                    <span
                      key={account.ref}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border text-xs text-muted-foreground"
                    >
                      <PlatformIcon platform={account.platform} size={14} />
                      <span className="max-w-[140px] truncate">{account.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* A PORTA DE ATRIBUIR.
          Ela existe porque o cartão deixou de mostrar as contas dos outros
          perfis: sem um lugar próprio, não haveria como pôr conta nenhuma
          para dentro. Aqui a lista completa faz sentido — é o que a tela está
          pedindo neste momento. */}
      <Dialog open={!!adicionandoEm} onOpenChange={(o) => !o && setAdicionandoEm(null)}>
        <DialogContent className="sm:max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Adicionar contas a {adicionandoEm?.name}</DialogTitle>
            <DialogDescription>
              Uma conta pertence a um perfil de cada vez. As que já estão em outro aparecem com o nome dele.
            </DialogDescription>
          </DialogHeader>

          {adicionandoEm && (
            accounts.length === 0 ? (
              <p className="py-2 text-xs text-muted-foreground">
                Nenhuma conta conectada ainda. Conecte suas redes em "Canais".
              </p>
            ) : (
              <div className="space-y-3 py-1">
                {groupBySource(accounts).map(([source, items]) => (
                  <div key={source} className="space-y-1.5">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      {SOURCE_LABEL[source]}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {items.map((account) => {
                        const dono = assignments[account.ref];
                        const jaEMinha = dono === adicionandoEm.id;
                        const deOutro = !!dono && !jaEMinha;
                        return (
                          <button
                            key={account.ref}
                            onClick={() => toggleAccount(account, adicionandoEm.id)}
                            disabled={deOutro}
                            title={
                              deOutro
                                ? `Já está em ${profiles.find((p) => p.id === dono)?.name ?? "outro perfil"}`
                                : jaEMinha
                                  ? "Clique para tirar deste perfil"
                                  : "Clique para adicionar a este perfil"
                            }
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition ${
                              jaEMinha
                                ? "border-primary bg-primary/10 text-foreground"
                                : deOutro
                                  ? "border-border text-muted-foreground/40 cursor-not-allowed"
                                  : "border-border text-muted-foreground hover:border-primary/50"
                            }`}
                          >
                            <PlatformIcon platform={account.platform} size={14} />
                            <span className="max-w-[140px] truncate">{account.name}</span>
                            {jaEMinha && <Check className="w-3 h-3 text-primary" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setAdicionandoEm(null)}>
              Pronto
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
