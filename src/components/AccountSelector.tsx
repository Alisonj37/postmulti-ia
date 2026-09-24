import { useEffect, useState } from "react";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { fetchAccounts, type ZernioAccount } from "@/services/lateService";

const PLATFORM_ICONS: Record<string, string> = {
  instagram: "📸",
  facebook: "📘",
  tiktok: "🎵",
  linkedin: "💼",
  youtube: "🎬",
  twitter: "✖",
  pinterest: "📌",
};

const PLATFORM_LABELS: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  twitter: "X",
  pinterest: "Pinterest",
};

interface AccountSelectorProps {
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}

export default function AccountSelector({ selectedIds, onChange }: AccountSelectorProps) {
  const { t } = useIdioma();
  const [accounts, setAccounts] = useState<ZernioAccount[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAccounts()
      .then(setAccounts)
      .catch(() => setAccounts([]))
      .finally(() => setLoading(false));
  }, []);

  const toggle = (id: string) => {
    onChange(
      selectedIds.includes(id)
        ? selectedIds.filter((x) => x !== id)
        : [...selectedIds, id]
    );
  };

  // Group accounts by platform
  const grouped = accounts.reduce<Record<string, ZernioAccount[]>>((acc, a) => {
    const key = a.platform || "other";
    if (!acc[key]) acc[key] = [];
    acc[key].push(a);
    return acc;
  }, {});

  if (loading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14 w-full rounded-lg" />
        ))}
      </div>
    );
  }

  if (accounts.length === 0) {
    return (
      <p className="text-sm text-muted-foreground py-4 text-center">
        {t("seletorContas.vazio")}
      </p>
    );
  }

  const platformOrder = ["instagram", "facebook", "tiktok", "linkedin", "youtube", "twitter", "pinterest"];
  const sortedPlatforms = Object.keys(grouped).sort(
    (a, b) => (platformOrder.indexOf(a) === -1 ? 99 : platformOrder.indexOf(a)) - (platformOrder.indexOf(b) === -1 ? 99 : platformOrder.indexOf(b))
  );

  return (
    <div className="space-y-4">
      {sortedPlatforms.map((platform) => (
        <div key={platform}>
          <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1.5">
            <span>{PLATFORM_ICONS[platform] || "🌐"}</span>
            {PLATFORM_LABELS[platform] || platform}
          </h3>
          <div className="space-y-2">
            {grouped[platform].map((account) => {
              const isSelected = selectedIds.includes(account._id);
              return (
                <label
                  key={account._id}
                  className={cn(
                    "flex items-center gap-3 px-3 py-2.5 rounded-lg border cursor-pointer transition-all",
                    isSelected
                      ? "bg-primary/10 border-primary/40"
                      : "bg-accent/30 border-border hover:border-border hover:bg-accent/50"
                  )}
                >
                  <Checkbox
                    checked={isSelected}
                    onCheckedChange={() => toggle(account._id)}
                  />
                  {account.picture ? (
                    <img
                      src={account.picture}
                      alt={account.name || account.username || ""}
                      className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-sm shrink-0">
                      {PLATFORM_ICONS[platform] || "🌐"}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">
                      {account.name || account.username || t("seletorContas.semNome")}
                    </p>
                    {account.username && account.name && (
                      <p className="text-xs text-muted-foreground truncate">@{account.username}</p>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Helper: get selected platforms from account IDs */
export function getSelectedPlatforms(selectedIds: string[], accounts: ZernioAccount[]): string[] {
  const platforms = new Set<string>();
  for (const id of selectedIds) {
    const acc = accounts.find((a) => a._id === id);
    if (acc) platforms.add(acc.platform);
  }
  return Array.from(platforms);
}
