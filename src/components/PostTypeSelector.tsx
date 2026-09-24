import { Image, Film, CircleDot, LayoutGrid, Video, FileText, BookOpen, File, MessageSquare, Clapperboard, Smartphone } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { ChaveDeTexto } from "@/lib/i18n";

export interface PostTypeOption {
  id: string;
  /** O nome na tela, no idioma de quem lê. */
  chave: ChaveDeTexto;
  /** O nome em português, para os testes e o servidor. */
  label: string;
  icon: LucideIcon;
  requiresVideo?: boolean;
  isStory?: boolean;
  maxChars?: number;
}

const POST_TYPES: Record<string, PostTypeOption[]> = {
  instagram: [
    { id: "ig-feed", chave: "formatoPost.ig-feed", label: "Post no feed", icon: Image },
    { id: "ig-reels", chave: "formatoPost.ig-reels", label: "Reels", icon: Film, requiresVideo: true },
    { id: "ig-story", chave: "formatoPost.ig-story", label: "Story", icon: CircleDot, isStory: true, maxChars: 2200 },
    { id: "ig-carousel", chave: "formatoPost.ig-carousel", label: "Carrossel", icon: LayoutGrid },
  ],
  facebook: [
    { id: "fb-feed", chave: "formatoPost.fb-feed", label: "Post no feed", icon: Image },
    { id: "fb-reels", chave: "formatoPost.fb-reels", label: "Reels", icon: Film, requiresVideo: true },
    { id: "fb-story", chave: "formatoPost.fb-story", label: "Story", icon: CircleDot, isStory: true, maxChars: 2200 },
    { id: "fb-carousel", chave: "formatoPost.fb-carousel", label: "Carrossel", icon: LayoutGrid },
    { id: "fb-video", chave: "formatoPost.fb-video", label: "Vídeo", icon: Video, requiresVideo: true },
  ],
  tiktok: [
    { id: "tt-video", chave: "formatoPost.tt-video", label: "Vídeo normal", icon: Clapperboard, requiresVideo: true },
    { id: "tt-story", chave: "formatoPost.tt-story", label: "Story", icon: CircleDot, isStory: true, maxChars: 2200 },
  ],
  youtube: [
    { id: "yt-video", chave: "formatoPost.yt-video", label: "Vídeo longo", icon: Video, requiresVideo: true },
    { id: "yt-shorts", chave: "formatoPost.yt-shorts", label: "Shorts", icon: Smartphone, requiresVideo: true },
    { id: "yt-community", chave: "formatoPost.yt-community", label: "Community post", icon: MessageSquare },
  ],
  linkedin: [
    { id: "li-text", chave: "formatoPost.li-text", label: "Post de texto", icon: FileText },
    { id: "li-article", chave: "formatoPost.li-article", label: "Artigo", icon: BookOpen },
    { id: "li-video", chave: "formatoPost.li-video", label: "Vídeo", icon: Video, requiresVideo: true },
    { id: "li-document", chave: "formatoPost.li-document", label: "Documento", icon: File },
  ],
};

const PLATFORM_ICONS: Record<string, string> = {
  instagram: "📸",
  facebook: "📘",
  tiktok: "🎵",
  linkedin: "💼",
  youtube: "🎬",
};

const PLATFORM_LABELS: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  youtube: "YouTube",
};

interface PostTypeSelectorProps {
  /** List of active platform keys (e.g. ["instagram", "facebook"]) */
  activePlatforms: string[];
  /** Map of platform -> selected post type id */
  selectedTypes: Record<string, string>;
  onChange: (platform: string, typeId: string) => void;
}

/** A chave do nome de um formato no dicionário. */
export function postTypeKey(platform: string, typeId: string | undefined): ChaveDeTexto | null {
  const types = POST_TYPES[platform];
  if (!types) return null;
  return (types.find((t) => t.id === typeId) || types[0])?.chave ?? null;
}

export default function PostTypeSelector({ activePlatforms, selectedTypes, onChange }: PostTypeSelectorProps) {
  const { t } = useIdioma();
  const relevantPlatforms = activePlatforms.filter((p) => POST_TYPES[p]);

  if (relevantPlatforms.length === 0) return null;

  return (
    <div className="space-y-4">
      {relevantPlatforms.map((platform) => {
        const types = POST_TYPES[platform];
        const selected = selectedTypes[platform] || types[0]?.id;

        return (
          <div key={platform}>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <span>{PLATFORM_ICONS[platform] || "🌐"}</span>
              {PLATFORM_LABELS[platform] || platform}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {types.map((type) => {
                const Icon = type.icon;
                const isActive = selected === type.id;
                return (
                  <button
                    key={type.id}
                    type="button"
                    onClick={() => onChange(platform, type.id)}
                    className={cn(
                      "flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium transition-all text-left",
                      isActive
                        ? "bg-primary/10 border-primary/40 text-foreground"
                        : "bg-accent/30 border-border text-muted-foreground hover:text-foreground hover:bg-accent/50"
                    )}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t(type.chave)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Nome legível de um formato, para o resumo de uma linha na tela. */
export function postTypeLabel(platform: string, typeId: string | undefined): string | null {
  const types = POST_TYPES[platform];
  if (!types) return null;
  const found = types.find((t) => t.id === typeId) || types[0];
  return found ? found.label : null;
}

export function platformLabel(platform: string): string {
  return PLATFORM_LABELS[platform] || platform;
}

/** Plataformas para as quais existe uma lista de formatos. */
export function hasPostTypes(platform: string): boolean {
  return !!POST_TYPES[platform];
}

/** Get all post type configs for currently selected types */
export function getSelectedPostTypes(
  activePlatforms: string[],
  selectedTypes: Record<string, string>
): PostTypeOption[] {
  return activePlatforms
    .filter((p) => POST_TYPES[p])
    .map((p) => {
      const types = POST_TYPES[p];
      const selectedId = selectedTypes[p] || types[0]?.id;
      return types.find((t) => t.id === selectedId) || types[0];
    })
    .filter(Boolean) as PostTypeOption[];
}

/** Check if any selected type requires video */
export function hasVideoRequirement(
  activePlatforms: string[],
  selectedTypes: Record<string, string>
): boolean {
  return getSelectedPostTypes(activePlatforms, selectedTypes).some((t) => t.requiresVideo);
}

/** Check if any selected type is a Story */
export function hasStoryType(
  activePlatforms: string[],
  selectedTypes: Record<string, string>
): boolean {
  return getSelectedPostTypes(activePlatforms, selectedTypes).some((t) => t.isStory);
}

/** Get the minimum maxChars across selected types (for Story limit) */
export function getCharLimit(
  activePlatforms: string[],
  selectedTypes: Record<string, string>
): number | null {
  const limits = getSelectedPostTypes(activePlatforms, selectedTypes)
    .map((t) => t.maxChars)
    .filter(Boolean) as number[];
  return limits.length > 0 ? Math.min(...limits) : null;
}
