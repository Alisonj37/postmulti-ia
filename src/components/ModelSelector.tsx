import { AI_MODELS } from "@/services/aiService";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const STORAGE_KEY = "postmulti_preferred_model";

const FREE_MODELS = AI_MODELS.filter((m) => m.free);
const GEMINI_MODELS = AI_MODELS.filter((m) => !m.free && m.provider === "gemini");
const OPENAI_MODELS = AI_MODELS.filter((m) => !m.free && m.provider === "openai");
const OPENROUTER_MODELS = AI_MODELS.filter((m) => !m.free && m.provider === "openrouter");

export function getStoredModel(): string {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved && AI_MODELS.some((m) => m.id === saved)) return saved;
  return AI_MODELS[0].id;
}

export function setStoredModel(id: string) {
  localStorage.setItem(STORAGE_KEY, id);
}

interface Props {
  value: string;
  onChange: (id: string) => void;
}

export default function ModelSelector({ value, onChange }: Props) {
  const { t } = useIdioma();
  const handleChange = (id: string) => {
    onChange(id);
    setStoredModel(id);
  };

  return (
    <Select value={value} onValueChange={handleChange}>
      <SelectTrigger className="w-full bg-accent/30 border-border">
        <SelectValue placeholder={t("seletorModelo.placeholder")} />
      </SelectTrigger>
      <SelectContent>
        {GEMINI_MODELS.length > 0 && (
          <SelectGroup>
            <SelectLabel className="text-xs text-muted-foreground">✨ Google Gemini (Direto)</SelectLabel>
            {GEMINI_MODELS.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                <span className="flex items-center gap-2">
                  {m.label}
                  <Badge
                    variant="secondary"
                    className="bg-sky-500/15 text-sky-400 border-sky-500/30 text-[10px] px-1.5 py-0"
                  >
                    Gemini
                  </Badge>
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        {OPENAI_MODELS.length > 0 && (
          <SelectGroup>
            <SelectLabel className="text-xs text-muted-foreground">🧠 OpenAI (Direto)</SelectLabel>
            {OPENAI_MODELS.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                <span className="flex items-center gap-2">
                  {m.label}
                  <Badge
                    variant="secondary"
                    className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30 text-[10px] px-1.5 py-0"
                  >
                    OpenAI
                  </Badge>
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        {FREE_MODELS.length > 0 && (
          <SelectGroup>
            <SelectLabel className="text-xs text-muted-foreground">🟢 {t("seletorModelo.gratis")}</SelectLabel>
            {FREE_MODELS.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                <span className="flex items-center gap-2">
                  {m.label}
                  <Badge
                    variant="secondary"
                    className="bg-green-500/15 text-green-400 border-green-500/30 text-[10px] px-1.5 py-0"
                  >
                    {t("seletorModelo.gratis")}
                  </Badge>
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        {OPENROUTER_MODELS.length > 0 && (
          <SelectGroup>
            <SelectLabel className="text-xs text-muted-foreground">🌐 OpenRouter (Multi-Modelos)</SelectLabel>
            {OPENROUTER_MODELS.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.label}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  );
}
