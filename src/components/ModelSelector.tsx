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
const PREMIUM_MODELS = AI_MODELS.filter((m) => !m.free);

export function getStoredModel(): string {
  return localStorage.getItem(STORAGE_KEY) || AI_MODELS[0].id;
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
        <SelectGroup>
          <SelectLabel className="text-xs text-muted-foreground">💎 PREMIUM</SelectLabel>
          {PREMIUM_MODELS.map((m) => (
            <SelectItem key={m.id} value={m.id}>
              {m.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
