import { History, Trash2, X as XIcon } from "lucide-react";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { HistoryEntry } from "@/hooks/useAiHistory";
import { formatDistanceToNow } from "date-fns";
import { enUS, ptBR } from "date-fns/locale";

interface Props {
  history: HistoryEntry[];
  onSelect: (content: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}

export default function AiHistoryPanel({ history, onSelect, onRemove, onClear }: Props) {
  const { t, idioma } = useIdioma();
  if (history.length === 0) {
    return (
      <div className="glass rounded-xl p-5 h-fit">
        <div className="flex items-center gap-2 mb-3">
          <History className="w-5 h-5 text-muted-foreground" />
          <h2 className="font-semibold text-foreground">{t("historicoIa.titulo")}</h2>
        </div>
        <p className="text-sm text-muted-foreground">{t("historicoIa.vazio")}</p>
      </div>
    );
  }

  return (
    <div className="glass rounded-xl p-5 h-fit">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <History className="w-5 h-5 text-secondary" />
          <h2 className="font-semibold text-foreground">{t("historicoIa.titulo")}</h2>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onClear}
          className="text-xs text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="w-3 h-3 mr-1" /> {t("historicoIa.limpar")}
        </Button>
      </div>
      <ScrollArea className="max-h-[400px]">
        <div className="space-y-2 pr-2">
          {history.map((entry) => (
            <div
              key={entry.id}
              className="group relative p-3 rounded-lg bg-accent/30 hover:bg-accent/50 border border-transparent hover:border-primary/20 transition-colors cursor-pointer"
              onClick={() => onSelect(entry.content)}
            >
              <p className="text-sm text-foreground line-clamp-3 pr-6">{entry.content}</p>
              <div className="flex items-center gap-2 mt-2">
                <span className="text-[10px] text-primary font-medium">{entry.model}</span>
                <span className="text-[10px] text-muted-foreground">·</span>
                <span className="text-[10px] text-muted-foreground">{entry.platform}</span>
                <span className="text-[10px] text-muted-foreground">·</span>
                <span className="text-[10px] text-muted-foreground">
                  {formatDistanceToNow(new Date(entry.createdAt), { addSuffix: true, locale: idioma === "en" ? enUS : ptBR })}
                </span>
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); onRemove(entry.id); }}
                className="absolute top-2 right-2 p-1 rounded-full opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-all"
              >
                <XIcon className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      </ScrollArea>
    </div>
  );
}
