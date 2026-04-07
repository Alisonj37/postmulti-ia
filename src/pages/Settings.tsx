import { useState } from "react";
import { Key, Eye, EyeOff, Save, Trash2, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

const API_KEYS_CONFIG = [
  {
    id: "zernio",
    label: "Zernio API",
    storageKey: "multipost_zernio_key",
    envKey: "VITE_ZERNIO_API_KEY",
    icon: "🚀",
    description: "Publicação e agendamento em redes sociais",
    placeholder: "sk_...",
    docsUrl: "https://zernio.com",
  },
  {
    id: "groq",
    label: "Groq",
    storageKey: "multipost_groq_key",
    envKey: "VITE_GROQ_API_KEY",
    icon: "⚡",
    description: "Modelos Llama 4 gratuitos e ultra-rápidos",
    placeholder: "gsk_...",
    docsUrl: "https://console.groq.com/keys",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    storageKey: "multipost_gemini_key",
    envKey: "VITE_GEMINI_API_KEY",
    icon: "✨",
    description: "Gemini 2.5 Flash (grátis) e Pro",
    placeholder: "AIza...",
    docsUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "openai",
    label: "OpenAI",
    storageKey: "multipost_openai_key",
    envKey: "VITE_OPENAI_API_KEY",
    icon: "🤖",
    description: "GPT-4.1 e modelos de raciocínio o3/o4",
    placeholder: "sk-...",
    docsUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "markupgo",
    label: "MarkupGo",
    storageKey: "multipost_markupgo_key",
    envKey: "VITE_MARKUPGO_API_KEY",
    icon: "🎨",
    description: "Geração automática de capas e imagens",
    placeholder: "mg_...",
    docsUrl: "https://markupgo.com",
  },
  {
    id: "markupgo_template",
    label: "MarkupGo Template ID",
    storageKey: "multipost_markupgo_template_feed",
    envKey: "VITE_MARKUPGO_TEMPLATE_FEED",
    icon: "🖼️",
    description: "ID do template para geração de capas ao publicar",
    placeholder: "tpl_...",
    docsUrl: "https://markupgo.com",
  },
  {
    id: "did",
    label: "D-ID",
    storageKey: "multipost_did_key",
    envKey: "VITE_DID_API_KEY",
    icon: "🗣️",
    description: "Animação de Talking Objects com lip sync",
    placeholder: "Basic ...",
    docsUrl: "https://studio.d-id.com/account-settings",
  },
  {
    id: "invideo",
    label: "InVideo AI",
    storageKey: "multipost_invideo_key",
    envKey: "VITE_INVIDEO_API_KEY",
    icon: "🎬",
    description: "Geração de vídeos completos com IA",
    placeholder: "iv_...",
    docsUrl: "https://invideo.io",
  },
];

export default function Settings() {
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [values, setValues] = useState<Record<string, string>>(() => {
    const stored: Record<string, string> = {};
    API_KEYS_CONFIG.forEach((cfg) => {
      stored[cfg.id] = localStorage.getItem(cfg.storageKey) ?? "";
    });
    return stored;
  });

  const toggleVisibility = (id: string) =>
    setVisible((prev) => ({ ...prev, [id]: !prev[id] }));

  const handleSave = (id: string) => {
    const cfg = API_KEYS_CONFIG.find((c) => c.id === id)!;
    const value = values[id]?.trim();
    if (value) {
      localStorage.setItem(cfg.storageKey, value);
      toast.success(`Chave ${cfg.label} salva com sucesso`);
    }
  };

  const handleRemove = (id: string) => {
    const cfg = API_KEYS_CONFIG.find((c) => c.id === id)!;
    localStorage.removeItem(cfg.storageKey);
    setValues((prev) => ({ ...prev, [id]: "" }));
    toast.success(`Chave ${cfg.label} removida`);
  };

  const hasEnvKey = (envKey: string) => !!import.meta.env[envKey];

  return (
    <div className="p-6 space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Configurações</h1>
        <p className="text-muted-foreground text-sm">
          Gerencie suas chaves de API para os provedores de IA
        </p>
      </div>

      <div className="space-y-4">
        {API_KEYS_CONFIG.map((cfg) => {
          const envActive = hasEnvKey(cfg.envKey);
          const saved = !!values[cfg.id];

          return (
            <div key={cfg.id} className="glass rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{cfg.icon}</span>
                  <div>
                    <h3 className="font-semibold text-foreground">{cfg.label}</h3>
                    <p className="text-xs text-muted-foreground">{cfg.description}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {envActive && (
                    <span className="flex items-center gap-1 text-xs text-green-400 bg-green-400/10 px-2 py-1 rounded-full">
                      <CheckCircle className="w-3 h-3" /> ENV
                    </span>
                  )}
                  {saved && !envActive && (
                    <span className="flex items-center gap-1 text-xs text-primary bg-primary/10 px-2 py-1 rounded-full">
                      <CheckCircle className="w-3 h-3" /> Salva
                    </span>
                  )}
                </div>
              </div>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    type={visible[cfg.id] ? "text" : "password"}
                    placeholder={envActive ? "Usando variável de ambiente" : cfg.placeholder}
                    value={values[cfg.id]}
                    onChange={(e) =>
                      setValues((prev) => ({ ...prev, [cfg.id]: e.target.value }))
                    }
                    disabled={envActive}
                    className="pl-9 pr-10 bg-accent/30 border-border"
                  />
                  <button
                    onClick={() => toggleVisibility(cfg.id)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {visible[cfg.id] ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                <Button
                  size="icon"
                  onClick={() => handleSave(cfg.id)}
                  disabled={envActive || !values[cfg.id]?.trim()}
                  className="bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  <Save className="w-4 h-4" />
                </Button>
                {saved && (
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={() => handleRemove(cfg.id)}
                    className="text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
              </div>

              <a
                href={cfg.docsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-primary hover:underline"
              >
                Obter chave de API →
              </a>
            </div>
          );
        })}
      </div>

      <div className="glass rounded-xl p-5">
        <h3 className="font-semibold text-foreground mb-2">ℹ️ Como funciona</h3>
        <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
          <li>Chaves são salvas localmente no seu navegador (localStorage)</li>
          <li>Variáveis de ambiente (VITE_*) têm prioridade sobre chaves salvas</li>
          <li>Modelos Groq e Gemini Flash são gratuitos — basta criar a chave</li>
          <li>Se um modelo falhar, o sistema tenta automaticamente outro gratuito</li>
        </ul>
      </div>
    </div>
  );
}
