import { useEffect, useState } from "react";
import {
  AI_MODELS,
  getActiveGeminiSlot,
  setActiveGeminiSlot,
  subscribeGeminiSlotChange,
  type GeminiKeySlot,
  type Provider,
} from "@/services/aiService";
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
import { toast } from "sonner";

const STORAGE_KEY = "postmulti_preferred_model";

const PROVIDER_TABS: { id: Provider; label: string; badgeClass: string }[] = [
  {
    id: "gemini",
    label: "✨ Google Gemini",
    badgeClass: "bg-sky-500/15 text-sky-400 border-sky-500/30",
  },
  {
    id: "openai",
    label: "🧠 OpenAI",
    badgeClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  },
  {
    id: "openrouter",
    label: "🌐 OpenRouter",
    badgeClass: "bg-purple-500/15 text-purple-400 border-purple-500/30",
  },
];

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
  const currentDef = AI_MODELS.find((m) => m.id === value) ?? AI_MODELS[0];
  const [selectedProvider, setSelectedProvider] = useState<Provider>(currentDef.provider);
  const [geminiSlot, setGeminiSlot] = useState<GeminiKeySlot>(getActiveGeminiSlot);

  useEffect(() => {
    const found = AI_MODELS.find((m) => m.id === value);
    if (found && found.provider !== selectedProvider) {
      setSelectedProvider(found.provider);
    }
  }, [value, selectedProvider]);

  useEffect(() => {
    return subscribeGeminiSlotChange((slot) => setGeminiSlot(slot));
  }, []);

  const handleProviderSelect = (provider: Provider) => {
    setSelectedProvider(provider);
    const firstModelForProvider = AI_MODELS.find((m) => m.provider === provider);
    if (firstModelForProvider && firstModelForProvider.id !== value) {
      onChange(firstModelForProvider.id);
      setStoredModel(firstModelForProvider.id);
    }
  };

  const handleModelChange = (id: string) => {
    onChange(id);
    setStoredModel(id);
  };

  const handleGeminiSlotSwitch = async (slot: GeminiKeySlot) => {
    setGeminiSlot(slot);
    await setActiveGeminiSlot(slot);
    toast.success(`✨ Chave Google Gemini ${slot} selecionada como ativa!`);
  };

  const filteredModels = AI_MODELS.filter((m) => m.provider === selectedProvider);

  return (
    <div className="space-y-2">
      {/* Abas de Provedores 100% Separados (Zero mistura entre Gemini, OpenAI e OpenRouter) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="inline-flex rounded-lg border border-border bg-background/60 p-0.5">
          {PROVIDER_TABS.map((tab) => {
            const active = selectedProvider === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleProviderSelect(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Seletor rápido de Chave Gemini 1 vs Gemini 2 quando Google Gemini está selecionado */}
        {selectedProvider === "gemini" && (
          <div className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 py-0.5">
            <span className="text-[11px] font-medium text-sky-300">Chave:</span>
            {(["1", "2"] as const).map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => void handleGeminiSlotSwitch(slot)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                  geminiSlot === slot
                    ? "bg-sky-500 text-slate-950"
                    : "text-sky-300 hover:bg-sky-500/20"
                }`}
                title={`Usar a chave Google Gemini ${slot} cadastrada em Configurações`}
              >
                Gemini {slot}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Seletor restrito aos modelos do provedor escolhido */}
      <Select value={value} onValueChange={handleModelChange}>
        <SelectTrigger className="w-full bg-accent/30 border-border">
          <SelectValue placeholder={t("seletorModelo.placeholder")} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel className="text-xs text-muted-foreground">
              {selectedProvider === "gemini"
                ? `✨ Modelos Google Gemini (Chave Gemini ${geminiSlot} Ativa)`
                : selectedProvider === "openai"
                  ? "🧠 Modelos OpenAI (Isolado)"
                  : "🌐 Modelos OpenRouter (Isolado)"}
            </SelectLabel>
            {filteredModels.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                <span className="flex items-center gap-2">
                  {m.label}
                  {m.free ? (
                    <Badge
                      variant="secondary"
                      className="bg-green-500/15 text-green-400 border-green-500/30 text-[10px] px-1.5 py-0"
                    >
                      {t("seletorModelo.gratis")}
                    </Badge>
                  ) : (
                    <Badge
                      variant="secondary"
                      className={`text-[10px] px-1.5 py-0 ${
                        m.provider === "gemini"
                          ? "bg-sky-500/15 text-sky-400 border-sky-500/30"
                          : m.provider === "openai"
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                            : "bg-purple-500/15 text-purple-400 border-purple-500/30"
                      }`}
                    >
                      {m.provider === "gemini" ? `Gemini ${geminiSlot}` : m.provider === "openai" ? "OpenAI" : "OpenRouter"}
                    </Badge>
                  )}
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
