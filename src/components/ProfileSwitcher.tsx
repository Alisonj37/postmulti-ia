import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Check, ChevronDown, Loader2, Users2, Settings2 } from "lucide-react";
import { toast } from "sonner";
import {
  fetchProfiles,
  setActiveProfile,
  ALL_PROFILES,
  type Profile,
} from "@/services/profilesService";

/**
 * Global profile selector, in the header so it's reachable from every page.
 *
 * Switching does a full reload rather than a React state update: the selected
 * profile changes what the *server* returns for every account list, and the
 * pages hold that data in their own local state. A reload is the honest way
 * to guarantee nothing is left showing another profile's accounts.
 */
export default function ProfileSwitcher() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState<string>(ALL_PROFILES);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const state = await fetchProfiles();
      setProfiles(state.profiles);
      setActiveId(state.activeProfileId);
    } catch {
      /* the switcher is not worth an error toast on every page load */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSelect = async (id: string) => {
    if (id === activeId) return setOpen(false);
    setSwitching(id);
    try {
      await setActiveProfile(id);
      window.location.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao trocar de perfil");
      setSwitching(null);
    }
  };

  // Nothing to switch between until the first profile exists.
  if (loading || profiles.length === 0) return null;

  const active = profiles.find((p) => p.id === activeId);

  return (
    <div className="relative shrink-0">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] transition text-sm whitespace-nowrap"
        title="Perfil ativo"
      >
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ background: active?.color ?? "var(--text-muted)" }}
        />
        <span className="max-w-[90px] sm:max-w-[110px] truncate text-[var(--text-primary)] font-medium">
          {active?.name ?? "Todos os perfis"}
        </span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-[110]" onClick={() => setOpen(false)} />
          <div
            className="absolute right-0 mt-2 w-60 rounded-xl border border-[var(--border-subtle)] shadow-xl z-[120] overflow-hidden"
            style={{ background: "var(--bg-elevated)" }}
          >
            <p className="px-3 pt-3 pb-1.5 text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
              Perfil ativo
            </p>

            <button
              onClick={() => handleSelect(ALL_PROFILES)}
              className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-[var(--bg-hover)] transition text-left"
            >
              <Users2 className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
              <span className="flex-1 text-[var(--text-primary)]">Todos os perfis</span>
              {switching === ALL_PROFILES ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                activeId === ALL_PROFILES && <Check className="w-4 h-4 text-[var(--accent-primary)]" />
              )}
            </button>

            {profiles.map((p) => (
              <button
                key={p.id}
                onClick={() => handleSelect(p.id)}
                className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-[var(--bg-hover)] transition text-left"
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: p.color }} />
                <span className="flex-1 truncate text-[var(--text-primary)]">{p.name}</span>
                {switching === p.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  activeId === p.id && <Check className="w-4 h-4 text-[var(--accent-primary)]" />
                )}
              </button>
            ))}

            <div className="border-t border-[var(--border-subtle)]">
              <button
                onClick={() => {
                  setOpen(false);
                  navigate("/perfis");
                }}
                className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition text-left"
              >
                <Settings2 className="w-4 h-4" />
                Gerenciar perfis
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
