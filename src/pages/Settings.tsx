import { useState, useEffect } from "react";
import { Key, Eye, EyeOff, Save, Trash2, CheckCircle, Loader2, XCircle, Copy, Plug, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { supabase, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "@/integrations/supabase/client";
import { validateApiKey, invalidateApiKeyCache } from "@/services/apiKeyService";
import { useAuthContext } from "@/contexts/AuthContext";

const API_KEYS_CONFIG = [
  {
    id: "zernio",
    label: "Zernio API",
    apiKeyName: "zernio",
    envKey: "VITE_ZERNIO_API_KEY",
    icon: "🚀",
    description: "Publicação e agendamento em redes sociais",
    placeholder: "sk_...",
    docsUrl: "https://zernio.com",
  },
  {
    id: "groq",
    label: "Groq",
    apiKeyName: "groq",
    envKey: "VITE_GROQ_API_KEY",
    icon: "⚡",
    description: "Modelos Llama 4 gratuitos e ultra-rápidos",
    placeholder: "gsk_...",
    docsUrl: "https://console.groq.com/keys",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    apiKeyName: "gemini",
    envKey: "VITE_GEMINI_API_KEY",
    icon: "✨",
    description: "Gemini 2.5 Flash (grátis) e Pro",
    placeholder: "AIza...",
    docsUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "openai",
    label: "OpenAI",
    apiKeyName: "openai",
    envKey: "VITE_OPENAI_API_KEY",
    icon: "🤖",
    description: "GPT-4.1 e modelos de raciocínio o3/o4",
    placeholder: "sk-...",
    docsUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "markupgo",
    label: "MarkupGo",
    apiKeyName: "markupgo",
    envKey: "VITE_MARKUPGO_API_KEY",
    icon: "🎨",
    description: "Geração automática de capas e imagens",
    placeholder: "mg_...",
    docsUrl: "https://markupgo.com",
  },
  {
    id: "markupgo_template",
    label: "MarkupGo Template ID",
    apiKeyName: "markupgo_template",
    envKey: "VITE_MARKUPGO_TEMPLATE_FEED",
    icon: "🖼️",
    description: "ID do template para geração de capas ao publicar",
    placeholder: "tpl_...",
    docsUrl: "https://markupgo.com",
  },
  {
    id: "did",
    label: "D-ID",
    apiKeyName: "did",
    envKey: "VITE_DID_API_KEY",
    icon: "🗣️",
    description: "Animação de Talking Objects com lip sync",
    placeholder: "Basic ...",
    docsUrl: "https://studio.d-id.com/account-settings",
  },
  {
    id: "invideo",
    label: "InVideo AI",
    apiKeyName: "invideo",
    envKey: "VITE_INVIDEO_API_KEY",
    icon: "🎬",
    description: "Geração de vídeos completos com IA",
    placeholder: "iv_...",
    docsUrl: "https://invideo.io",
  },
  {
    id: "kieai",
    label: "Kie.ai",
    apiKeyName: "kieai",
    envKey: "VITE_KIE_API_KEY",
    icon: "🤖",
    description: "Modelos de vídeo e imagem com IA (Veo 3, Runway)",
    placeholder: "kie_...",
    docsUrl: "https://kie.ai",
  },
];

const USER_KEY_FALLBACK = "default";
const MCP_ENDPOINT = `${SUPABASE_URL}/functions/v1/mcp-server`;

function maskKey(value: string): string {
  if (!value || value.length <= 4) return "••••";
  return "••••••••" + value.slice(-4);
}

async function mcpTokenRequest(action: "get" | "generate" | "revoke"): Promise<{ token?: string | null; error?: string }> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/mcp-token`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY ?? "",
      Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY ?? ""}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Erro ${res.status}`);
  }
  return data;
}

export default function Settings() {
  const { user } = useAuthContext();
  const userId = user?.id ?? USER_KEY_FALLBACK;
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [savedKeys, setSavedKeys] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [validation, setValidation] = useState<Record<string, { valid: boolean; message: string } | null>>({});

  useEffect(() => {
    loadKeys();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const loadKeys = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("user_api_keys")
        .select("api_key_name, api_key_value")
        .eq("user_key", userId);

      if (error) throw error;

      const keys: Record<string, string> = {};
      data?.forEach((row) => {
        keys[row.api_key_name] = row.api_key_value;
      });
      setSavedKeys(keys);
    } catch (err) {
      console.error("Error loading keys:", err);
    } finally {
      setLoading(false);
    }
  };

  const toggleVisibility = (id: string) =>
    setVisible((prev) => ({ ...prev, [id]: !prev[id] }));

  const handleSave = async (id: string) => {
    const cfg = API_KEYS_CONFIG.find((c) => c.id === id)!;
    const value = inputValues[id]?.trim();
    if (!value) return;

    setSaving((prev) => ({ ...prev, [id]: true }));
    setValidation((prev) => ({ ...prev, [id]: null }));

    try {
      // Validate key first
      const result = await validateApiKey(cfg.apiKeyName, value);
      setValidation((prev) => ({ ...prev, [id]: result }));

      if (!result.valid) {
        toast.error(`❌ ${result.message}`);
        setSaving((prev) => ({ ...prev, [id]: false }));
        return;
      }

      const { error } = await supabase
        .from("user_api_keys")
        .upsert(
          {
            user_key: userId,
            api_key_name: cfg.apiKeyName,
            api_key_value: value,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_key,api_key_name" }
        );

      if (error) throw error;

      invalidateApiKeyCache(cfg.apiKeyName);
      setSavedKeys((prev) => ({ ...prev, [cfg.apiKeyName]: value }));
      setInputValues((prev) => ({ ...prev, [id]: "" }));
      toast.success(`✅ ${result.message} — Chave salva com sucesso`);
    } catch (err) {
      console.error("Error saving key:", err);
      toast.error(`Erro ao salvar chave ${cfg.label}`);
    } finally {
      setSaving((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleRemove = async (id: string) => {
    const cfg = API_KEYS_CONFIG.find((c) => c.id === id)!;
    try {
      const { error } = await supabase
        .from("user_api_keys")
        .delete()
        .eq("user_key", userId)
        .eq("api_key_name", cfg.apiKeyName);

      if (error) throw error;

      setSavedKeys((prev) => {
        const next = { ...prev };
        delete next[cfg.apiKeyName];
        return next;
      });
      setInputValues((prev) => ({ ...prev, [id]: "" }));
      setValidation((prev) => ({ ...prev, [id]: null }));
      invalidateApiKeyCache(cfg.apiKeyName);
      toast.success(`Chave ${cfg.label} removida`);
    } catch (err) {
      console.error("Error removing key:", err);
      toast.error(`Erro ao remover chave ${cfg.label}`);
    }
  };

  const hasEnvKey = (envKey: string) => !!import.meta.env[envKey];

  const [mcpToken, setMcpToken] = useState("");
  const [mcpVisible, setMcpVisible] = useState(false);
  const [mcpSaving, setMcpSaving] = useState(false);

  useEffect(() => {
    mcpTokenRequest("get")
      .then((data) => setMcpToken(data.token || ""))
      .catch((err) => console.error("Error loading MCP token:", err));
  }, []);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copiado!`);
    } catch {
      toast.error("Não foi possível copiar");
    }
  };

  const handleGenerateMcpToken = async () => {
    if (mcpToken && !confirm("Gerar um novo token invalida o anterior. As IAs conectadas com o token antigo perderão acesso. Continuar?")) {
      return;
    }
    setMcpSaving(true);
    try {
      const data = await mcpTokenRequest("generate");
      setMcpToken(data.token || "");
      setMcpVisible(true);
      toast.success("Token MCP gerado! Copie e cole na sua ferramenta de IA.");
    } catch (err) {
      console.error("Error generating MCP token:", err);
      const msg = err instanceof Error ? err.message : "";
      toast.error(`Erro ao gerar token MCP${msg ? `: ${msg}` : ""}`, { duration: 8000 });
    } finally {
      setMcpSaving(false);
    }
  };

  const handleRemoveMcpToken = async () => {
    if (!confirm("Remover o token desconecta todas as IAs que usam o MCP. Continuar?")) return;
    try {
      await mcpTokenRequest("revoke");
      setMcpToken("");
      toast.success("Token MCP removido — acesso das IAs revogado");
    } catch (err) {
      console.error("Error removing MCP token:", err);
      const msg = err instanceof Error ? err.message : "";
      toast.error(`Erro ao remover token MCP${msg ? `: ${msg}` : ""}`, { duration: 8000 });
    }
  };

  const claudeCodeCommand = `claude mcp add --transport http postmulti ${MCP_ENDPOINT} --header "Authorization: Bearer ${mcpToken || "SEU_TOKEN"}"`;

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[300px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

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
          const hasSaved = !!savedKeys[cfg.apiKeyName];
          const isEditing = !!inputValues[cfg.id]?.trim();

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
                  {hasSaved && !envActive && (
                    <span className="flex items-center gap-1 text-xs text-primary bg-primary/10 px-2 py-1 rounded-full">
                      <CheckCircle className="w-3 h-3" /> Salva
                    </span>
                  )}
                </div>
              </div>

              {/* Show masked saved key */}
              {hasSaved && !envActive && (
                <div className="text-sm text-muted-foreground font-mono bg-accent/20 rounded-lg px-3 py-2">
                  {visible[cfg.id] ? savedKeys[cfg.apiKeyName] : maskKey(savedKeys[cfg.apiKeyName])}
                  <button
                    onClick={() => toggleVisibility(cfg.id)}
                    className="ml-2 text-muted-foreground hover:text-foreground inline-flex"
                  >
                    {visible[cfg.id] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              )}

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    type="password"
                    placeholder={
                      envActive
                        ? "Usando variável de ambiente"
                        : hasSaved
                        ? "Digite nova chave para substituir..."
                        : cfg.placeholder
                    }
                    value={inputValues[cfg.id] || ""}
                    onChange={(e) =>
                      setInputValues((prev) => ({ ...prev, [cfg.id]: e.target.value }))
                    }
                    disabled={envActive}
                    className="pl-9 bg-accent/30 border-border"
                  />
                </div>
                <Button
                  size="icon"
                  onClick={() => handleSave(cfg.id)}
                  disabled={envActive || !isEditing || saving[cfg.id]}
                  className="bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  {saving[cfg.id] ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                </Button>
                {hasSaved && (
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

              {validation[cfg.id] && (
                <div className={`flex items-center gap-2 text-sm ${validation[cfg.id]!.valid ? "text-green-400" : "text-destructive"}`}>
                  {validation[cfg.id]!.valid ? <CheckCircle className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                  <span>{validation[cfg.id]!.message}</span>
                </div>
              )}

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

      <div className="glass rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-3">
          <Plug className="w-6 h-6 text-primary" />
          <div>
            <h3 className="font-semibold text-foreground">Integração MCP — conectar IAs</h3>
            <p className="text-xs text-muted-foreground">
              Permita que Claude Code, Claude.ai, ChatGPT/Codex e outras IAs criem, agendem e publiquem posts sem abrir o app
            </p>
          </div>
        </div>

        {mcpToken ? (
          <div className="space-y-3">
            <div className="text-sm text-muted-foreground font-mono bg-accent/20 rounded-lg px-3 py-2 break-all">
              {mcpVisible ? mcpToken : maskKey(mcpToken)}
              <button
                onClick={() => setMcpVisible((v) => !v)}
                className="ml-2 text-muted-foreground hover:text-foreground inline-flex align-middle"
              >
                {mcpVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
              <button
                onClick={() => copyText(mcpToken, "Token")}
                className="ml-2 text-muted-foreground hover:text-foreground inline-flex align-middle"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">URL do servidor MCP:</p>
              <div className="flex items-center gap-2 text-xs font-mono bg-accent/20 rounded-lg px-3 py-2 break-all">
                <span className="flex-1">{MCP_ENDPOINT}</span>
                <button onClick={() => copyText(MCP_ENDPOINT, "URL")} className="text-muted-foreground hover:text-foreground shrink-0">
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>

              <p className="text-xs font-medium text-muted-foreground">Comando para Claude Code:</p>
              <div className="flex items-center gap-2 text-xs font-mono bg-accent/20 rounded-lg px-3 py-2 break-all">
                <span className="flex-1">{claudeCodeCommand}</span>
                <button onClick={() => copyText(claudeCodeCommand, "Comando")} className="text-muted-foreground hover:text-foreground shrink-0">
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>

              <p className="text-xs text-muted-foreground">
                Em outras ferramentas (ChatGPT, Codex, Cursor…), adicione um servidor MCP do tipo
                “HTTP” com a URL acima e o header <span className="font-mono">Authorization: Bearer &lt;token&gt;</span>.
                Ferramentas do servidor: criar/agendar post, listar contas, pesquisar posts e analytics.
              </p>
            </div>

            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleGenerateMcpToken}
                disabled={mcpSaving}
                className="gap-2"
              >
                {mcpSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                Gerar novo token
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRemoveMcpToken}
                className="text-destructive hover:bg-destructive/10 gap-2"
              >
                <Trash2 className="w-4 h-4" />
                Revogar acesso
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Gere um token de acesso e cole na sua ferramenta de IA favorita. Qualquer IA com o token
              poderá publicar nas suas redes conectadas — trate-o como uma senha.
            </p>
            <Button onClick={handleGenerateMcpToken} disabled={mcpSaving} className="gap-2">
              {mcpSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plug className="w-4 h-4" />}
              Gerar token de acesso MCP
            </Button>
          </div>
        )}
      </div>

      <div className="glass rounded-xl p-5">
        <h3 className="font-semibold text-foreground mb-2">ℹ️ Como funciona</h3>
        <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
          <li>Chaves são salvas de forma segura no banco de dados</li>
          <li>Variáveis de ambiente (VITE_*) têm prioridade sobre chaves salvas</li>
          <li>Chaves são exibidas mascaradas — apenas os últimos 4 caracteres são visíveis</li>
          <li>Modelos Groq e Gemini Flash são gratuitos — basta criar a chave</li>
        </ul>
      </div>
    </div>
  );
}
