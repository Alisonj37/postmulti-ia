import { cn } from "@/lib/utils";

const PLATFORMS: { key: string; label: string; icon: string }[] = [
  { key: "instagram", label: "Instagram", icon: "📸" },
  { key: "facebook", label: "Facebook", icon: "📘" },
  { key: "tiktok", label: "TikTok", icon: "🎵" },
  { key: "youtube", label: "YouTube", icon: "🎬" },
  { key: "linkedin", label: "LinkedIn", icon: "💼" },
];

interface PlatformPickerProps {
  selected: string[];
  onChange: (next: string[]) => void;
}

export default function PlatformPicker({ selected, onChange }: PlatformPickerProps) {
  const toggle = (key: string) => {
    onChange(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
  };
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {PLATFORMS.map((p) => {
        const active = selected.includes(p.key);
        return (
          <button
            key={p.key}
            type="button"
            onClick={() => toggle(p.key)}
            className={cn(
              "flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium transition-all text-left",
              active
                ? "bg-primary/10 border-primary/40 text-foreground"
                : "bg-accent/30 border-border text-muted-foreground hover:text-foreground hover:bg-accent/50"
            )}
          >
            <span>{p.icon}</span>
            <span className="truncate">{p.label}</span>
          </button>
        );
      })}
    </div>
  );
}
