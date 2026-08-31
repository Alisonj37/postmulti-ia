import { useState, useEffect } from "react";
import { Key, Eye, EyeOff, Save, Trash2, CheckCircle, Loader2, XCircle, Copy, Plug, RefreshCw, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  validateApiKey,
  invalidateApiKeyCache,
  getAllApiKeys,
  setApiKeyLocal,
  removeApiKeyLocal,
  syncApiKeysFromServer,
} from "@/services/apiKeyService";
import {
  DEFAULT_MARKUPGO_TEMPLATE_IDS,
  MARKUPGO_TEMPLATE_KEY_NAMES,
} from "../../cf-shared/markupgoTemplates";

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
    id: "openai",
    label: "OpenAI",
    apiKeyName: "openai",
    envKey: "VITE_OPENAI_API_KEY",
    icon: "🤖",
    description: "GPT-4.1, modelos de raciocínio o3/o4 e narração (Talking Objects)",
    placeholder: "sk-...",
    docsUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    apiKeyName: "openrouter",
    envKey: "VITE_OPENROUTER_API_KEY",
    icon: "🔀",
    description: "Acesso a Claude, Llama, DeepSeek, Gemini e +300 modelos com uma única chave",
    placeholder: "sk-or-...",
    docsUrl: "https://openrouter.ai/keys",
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
  // Os três templates do carrossel. Já vêm preenchidos por padrão no código —
  // estes campos existem para trocar de layout sem depender de um deploy.
  {
    id: "markupgo_template_cover",
    label: "Template do carrossel — Capa",
    apiKeyName: MARKUPGO_TEMPLATE_KEY_NAMES.cover,
    envKey: undefined,
    icon: "🎨",
    description: `Slide de capa. Em branco usa o padrão (${DEFAULT_MARKUPGO_TEMPLATE_IDS.cover})`,
    placeholder: DEFAULT_MARKUPGO_TEMPLATE_IDS.cover,
    docsUrl: "https://markupgo.com",
  },
  {
    id: "markupgo_template_content",
    label: "Template do carrossel — Conteúdo",
    apiKeyName: MARKUPGO_TEMPLATE_KEY_NAMES.content,
    envKey: undefined,
    icon: "🎨",
    description: `Slides do meio. Em branco usa o padrão (${DEFAULT_MARKUPGO_TEMPLATE_IDS.content})`,
    placeholder: DEFAULT_MARKUPGO_TEMPLATE_IDS.content,
    docsUrl: "https://markupgo.com",
  },
  {
    id: "markupgo_template_cta",
    label: "Template do carrossel — CTA",
    apiKeyName: MARKUPGO_TEMPLATE_KEY_NAMES.cta,
    envKey: undefined,
    icon: "🎨",
    description: `Slide final de chamada. Em branco usa o padrão (${DEFAULT_MARKUPGO_TEMPLATE_IDS.cta})`,
    placeholder: DEFAULT_MARKUPGO_TEMPLATE_IDS.cta,
    docsUrl: "https://markupgo.com",
  },
  {
    id: "meta_app_id",
    label: "Meta App ID",
    apiKeyName: "meta_app_id",
    envKey: undefined,
    icon: "📘",
    description: "Cadastre uma vez para o botão 'Conectar conta' do Meta Business Direto abrir o login do Facebook e ligar Páginas/Instagram sem colar token na mão",
    placeholder: "ID numérico do seu app em developers.facebook.com",
    docsUrl: "https://developers.facebook.com/apps",
  },
  {
    id: "meta_app_secret",
    label: "Meta App Secret",
    apiKeyName: "meta_app_secret",
    envKey: undefined,
    icon: "🔐",
    description: "Fica só no servidor — nunca é enviado ao navegador. Configurações do app → Básico → Chave Secreta do App",
    placeholder: "chave secreta do app",
    docsUrl: "https://developers.facebook.com/apps",
  },
  {
    id: "rapidapi",
    label: "RapidAPI — busca de produto",
    apiKeyName: "rapidapi",
    envKey: undefined,
    icon: "🔎",
    description: "Pesquisa produtos da Amazon por palavra no Content Studio. Sem ela, o review ainda funciona colando o link do produto",
    placeholder: "chave do RapidAPI",
    docsUrl: "https://rapidapi.com/",
  },
  {
    id: "rapidapi_host",
    label: "RapidAPI — host (opcional)",
    apiKeyName: "rapidapi_host",
    envKey: undefined,
    icon: "🔎",
    // Cada assinatura no RapidAPI tem um host próprio; sem este campo, trocar
    // de API exigiria um deploy.
    description: "Só se a sua assinatura não for a Real-Time Amazon Data. Em branco usa real-time-amazon-data.p.rapidapi.com",
    placeholder: "real-time-amazon-data.p.rapidapi.com",
    docsUrl: "https://rapidapi.com/",
  },
  {
    id: "amazon_associate_tag",
    label: "Amazon — tag de associado",
    apiKeyName: "amazon_associate_tag",
    envKey: undefined,
    icon: "🛒",
    description: "Sua tag do programa de Associados, ex.: seusite-20. É ela que faz o link de review pagar comissão",
    placeholder: "seusite-20",
    docsUrl: "https://associados.amazon.com.br/",
  },
  {
    id: "ml_matt_word",
    label: "Mercado Livre — seu identificador (matt_word)",
    apiKeyName: "ml_matt_word",
    envKey: undefined,
    icon: "🛍️",
    // Não é para digitar de cabeça: os dois campos saem de um link que o
    // usuário gerou na Central, e a tela do catálogo extrai os dois de uma vez.
    description: "Sai de um link que você gerou na Central de Afiliados. Só é usado quando a montagem automática estiver ligada",
    placeholder: "seunome",
    docsUrl: "https://www.mercadolivre.com.br/afiliados/linkbuilder",
  },
  {
    id: "ml_matt_tool",
    label: "Mercado Livre — id da ferramenta (matt_tool)",
    apiKeyName: "ml_matt_tool",
    envKey: undefined,
    icon: "🛍️",
    description: "O número que acompanha o matt_word no mesmo link da Central",
    placeholder: "78793736",
    docsUrl: "https://www.mercadolivre.com.br/afiliados/linkbuilder",
  },
  {
    id: "modelo_servidor",
    label: "Modelo da IA no servidor (MCP e automações)",
    apiKeyName: "modelo_servidor",
    envKey: undefined,
    icon: "🧠",
    description:
      "Em branco usa gpt-5.6-luna ($0,20 entrada / $1,20 saída por 1M de tokens) — o mais barato. Só preencha para usar outro: gpt-5.6-terra custa 10x ($2 / $12) e gpt-5.6-sol mais ainda. O MCP NUNCA troca de modelo sozinho, nem quando o barato falha",
    placeholder: "gpt-5.6-luna (padrão)",
    docsUrl: "https://platform.openai.com/docs/pricing",
  },
  {
    id: "amazon_scraped_images",
    label: "Amazon — publicar foto do produto vinda da busca",
    apiKeyName: "amazon_scraped_images",
    envKey: undefined,
    icon: "⚠️",
    description:
      "Escreva 1 para ligar. ATENÇÃO: a foto vinda da busca (RapidAPI) NÃO é canal oficial, e o contrato de Associados exige canal oficial para imagem de produto — publicar assim é motivo de encerramento da conta. O caminho seguro é copiar a imagem pelo SiteStripe e colar no campo Foto do catálogo de links",
    placeholder: "vazio = desligado (recomendado)",
    docsUrl: "https://associados.amazon.com.br/help/operating/agreement",
  },
  {
    id: "ml_auto_link",
    label: "Mercado Livre — montar link automaticamente",
    apiKeyName: "ml_auto_link",
    envKey: undefined,
    icon: "⚠️",
    description:
      "Escreva 1 para ligar. Com isso, produto do ML fora do catálogo ganha link montado com os seus parâmetros — o que NÃO é o caminho documentado pelo programa. Antes de publicar em série, confirme no relatório do painel que o clique aparece",
    placeholder: "vazio = desligado",
    docsUrl: "https://www.mercadolivre.com.br/afiliados/linkbuilder",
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
    description: "Geração de vídeo (Veo 3.1) e imagem com IA, e Talking Objects (InfiniteTalk)",
    placeholder: "kie_...",
    docsUrl: "https://kie.ai",
  },
  {
    id: "byteplus",
    label: "BytePlus ModelArk",
    apiKeyName: "byteplus",
    envKey: undefined,
    icon: "✨",
    description: "Seedream para imagens realistas e Seedance para vídeos no HyperFrames Studio",
    placeholder: "Sua API Key do BytePlus",
    docsUrl: "https://console.byteplus.com/ark/",
  },
  {
    id: "byteplus_image_model",
    label: "BytePlus — modelo de imagem (opcional)",
    apiKeyName: "byteplus_image_model",
    envKey: undefined,
    icon: "🖼️",
    description: "Em branco usa o modelo Dola-Seedream 5.0 Pro padrão da integração. Preencha somente se sua conta mostrar outro ID.",
    placeholder: "dola-seedream-5-0-pro-260628",
    docsUrl: "https://console.byteplus.com/ark/",
  },
  {
    id: "byteplus_video_model",
    label: "BytePlus — modelo de vídeo (opcional)",
    apiKeyName: "byteplus_video_model",
    envKey: undefined,
    icon: "🎬",
    description: "Em branco usa o modelo Dreamina-Seedance 2.5 padrão da integração. Preencha somente se sua conta mostrar outro ID.",
    placeholder: "dreamina-seedance-2-5-260628",
    docsUrl: "https://console.byteplus.com/ark/",
  },
  {
    id: "cloudinary_cloud",
    label: "Cloudinary — Cloud name",
    apiKeyName: "cloudinary_cloud",
    envKey: "VITE_CLOUDINARY_CLOUD",
    icon: "🎞️",
    description: "Nome da sua conta Cloudinary (para remixar/republicar vídeos)",
    placeholder: "meu-cloud",
    docsUrl: "https://cloudinary.com/console",
  },
  {
    id: "cloudinary_preset",
    label: "Cloudinary — Upload preset",
    apiKeyName: "cloudinary_preset",
    envKey: "VITE_CLOUDINARY_PRESET",
    icon: "⬆️",
    description: "Nome do upload preset UNSIGNED do Cloudinary",
    placeholder: "unsigned_preset",
    docsUrl: "https://cloudinary.com/documentation/upload_presets",
  },
  {
    id: "jina",
    label: "Jina AI",
    apiKeyName: "jina",
    envKey: "VITE_JINA_API_KEY",
    icon: "🔍",
    description: "Central de Scraping — extrair uma URL funciona sem chave (limite baixo); pesquisar na web exige chave",
    placeholder: "jina_...",
    docsUrl: "https://jina.ai/reader",
  },
  {
    id: "firecrawl",
    label: "Firecrawl",
    apiKeyName: "firecrawl",
    envKey: "VITE_FIRECRAWL_API_KEY",
    icon: "🔥",
    description: "Central de Scraping — extração e busca na web",
    placeholder: "fc-...",
    docsUrl: "https://www.firecrawl.dev/app/api-keys",
  },
  {
    id: "tavily",
    label: "Tavily",
    apiKeyName: "tavily",
    envKey: "VITE_TAVILY_API_KEY",
    icon: "🌐",
    description: "Central de Scraping — pesquisa e extração em tempo real",
    placeholder: "tvly-...",
    docsUrl: "https://app.tavily.com/home",
  },
  {
    id: "exa",
    label: "Exa",
    apiKeyName: "exa",
    envKey: "VITE_EXA_API_KEY",
    icon: "🧭",
    description: "Central de Scraping — busca semântica com renderização avançada",
    placeholder: "exa_...",
    docsUrl: "https://dashboard.exa.ai/api-keys",
  },
];

// The MCP server runs as a Cloudflare Pages Function on this same site.
const MCP_ENDPOINT =
  typeof window !== "undefined"
    ? `${window.location.origin}/mcp-server`
    : "/mcp-server";

function maskKey(value: string): string {
  if (!value || value.length <= 4) return "••••";
  return "••••••••" + value.slice(-4);
}

function generateMcpToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `pmia_${hex}`;
}

export default function Settings() {
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [savedKeys, setSavedKeys] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [validation, setValidation] = useState<Record<string, { valid: boolean; message: string } | null>>({});

  useEffect(() => {
    (async () => {
      setSavedKeys(getAllApiKeys()); // show cached immediately
      await syncApiKeysFromServer(); // then pull the synced keys
      setSavedKeys(getAllApiKeys());
      setLoading(false);
    })();
  }, []);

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

      const syncedToServer = await setApiKeyLocal(cfg.apiKeyName, value);
      invalidateApiKeyCache(cfg.apiKeyName);
      setSavedKeys((prev) => ({ ...prev, [cfg.apiKeyName]: value }));
      setInputValues((prev) => ({ ...prev, [id]: "" }));
      if (syncedToServer) {
        toast.success(`✅ ${result.message} — Chave salva com sucesso`);
      } else {
        // Salvou só neste navegador — funções do servidor (create_article, o
        // MCP, publicação automática) ainda não enxergam esta chave. Silenciar
        // isso foi o que fez a tag de afiliado da Amazon "sumir" sem aviso.
        toast.error(
          `⚠️ ${cfg.label} salva só neste navegador — não sincronizou com o servidor. Funções automáticas (Content Studio, MCP) ainda não vão usar esta chave. Verifique sua conexão e salve de novo.`,
          { duration: 14000 },
        );
      }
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
      const syncedToServer = await removeApiKeyLocal(cfg.apiKeyName);
      setSavedKeys((prev) => {
        const next = { ...prev };
        delete next[cfg.apiKeyName];
        return next;
      });
      setInputValues((prev) => ({ ...prev, [id]: "" }));
      setValidation((prev) => ({ ...prev, [id]: null }));
      invalidateApiKeyCache(cfg.apiKeyName);
      if (syncedToServer) {
        toast.success(`Chave ${cfg.label} removida`);
      } else {
        toast.error(`⚠️ ${cfg.label} removida só neste navegador — não sincronizou com o servidor. O servidor ainda pode continuar usando o valor antigo.`, { duration: 14000 });
      }
    } catch (err) {
      console.error("Error removing key:", err);
      toast.error(`Erro ao remover chave ${cfg.label}`);
    }
  };

  const hasEnvKey = (envKey?: string) => !!(envKey && import.meta.env[envKey]);

  // The MCP token is stored as a Cloudflare env var (MCP_ACCESS_TOKEN), not in
  // the app's database. This page only helps generate/copy a suggested token —
  // the user pastes it into Cloudflare and into their AI tools.
  const [mcpToken, setMcpToken] = useState("");
  const [mcpVisible, setMcpVisible] = useState(true);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copiado!`);
    } catch {
      toast.error("Não foi possível copiar");
    }
  };

  const handleGenerateMcpToken = () => {
    setMcpToken(generateMcpToken());
    setMcpVisible(true);
    toast.success("Token gerado! Cole nas variáveis do Cloudflare e nas suas IAs.");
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

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">URL do servidor MCP:</p>
          <div className="flex items-center gap-2 text-xs font-mono bg-accent/20 rounded-lg px-3 py-2 break-all">
            <span className="flex-1">{MCP_ENDPOINT}</span>
            <button onClick={() => copyText(MCP_ENDPOINT, "URL")} className="text-muted-foreground hover:text-foreground shrink-0">
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            1. Gere um token abaixo. 2. Cole ele nas variáveis de ambiente do Cloudflare
            (chave <span className="font-mono">MCP_ACCESS_TOKEN</span>). 3. Use o mesmo token nas suas IAs.
            Qualquer IA com o token poderá publicar nas suas redes — trate-o como uma senha.
          </p>

          {mcpToken ? (
            <>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Seu token:</p>
                <div className="flex items-center gap-2 text-sm font-mono bg-accent/20 rounded-lg px-3 py-2 break-all">
                  <span className="flex-1">{mcpVisible ? mcpToken : maskKey(mcpToken)}</span>
                  <button onClick={() => setMcpVisible((v) => !v)} className="text-muted-foreground hover:text-foreground shrink-0">
                    {mcpVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button onClick={() => copyText(mcpToken, "Token")} className="text-muted-foreground hover:text-foreground shrink-0">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-2 border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
                <p className="text-xs font-semibold text-foreground">📱 Claude.ai e ChatGPT (login/OAuth)</p>
                <p className="text-xs text-muted-foreground">
                  Adicione um conector/servidor MCP do tipo “HTTP” usando apenas a <strong>URL do servidor</strong> acima
                  (sem token na URL). Na primeira conexão vai abrir uma tela pedindo seu token —
                  cole o token acima ali para autorizar.
                </p>
              </div>

              <div className="space-y-1 border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
                <p className="text-xs font-semibold text-foreground">💻 Claude Code e Codex (terminal)</p>
                <p className="text-xs text-muted-foreground">Cole este comando (já com seu token):</p>
                <div className="flex items-center gap-2 text-xs font-mono bg-accent/20 rounded-lg px-3 py-2 break-all">
                  <span className="flex-1">{claudeCodeCommand}</span>
                  <button onClick={() => copyText(claudeCodeCommand, "Comando")} className="text-muted-foreground hover:text-foreground shrink-0">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">
                  No Codex/Cursor, adicione um servidor MCP “HTTP” com a URL acima e o header
                  <span className="font-mono"> Authorization: Bearer &lt;token&gt;</span>.
                </p>
              </div>

              <Button variant="outline" size="sm" onClick={handleGenerateMcpToken} className="gap-2">
                <RefreshCw className="w-4 h-4" />
                Gerar outro token
              </Button>
            </>
          ) : (
            <Button onClick={handleGenerateMcpToken} className="gap-2">
              <Plug className="w-4 h-4" />
              Gerar token de acesso MCP
            </Button>
          )}
        </div>

        <div className="text-xs text-muted-foreground bg-accent/10 rounded-lg p-3 space-y-1">
          <p className="font-medium text-foreground">Onde colar o token no Cloudflare:</p>
          <p>Cloudflare → Workers &amp; Pages → seu projeto → Settings → Variables and Secrets → adicione <span className="font-mono">MCP_ACCESS_TOKEN</span> com o valor do token e faça um novo deploy.</p>
        </div>

        <div className="space-y-2 border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
          <p className="text-xs font-semibold text-foreground">🔌 Conector para sites WordPress</p>
          <p className="text-xs text-muted-foreground">
            Libera pela API do WordPress o que a REST nativa não cobre: robots.txt, opções do Rank Math,
            configurações de plugin, IndexNow e arquivos do tema (list_theme_files/update_theme_file).
            Sem ele instalado, esses recursos falham dizendo que o conector não foi encontrado.
          </p>
          <a
            href="/postmulti-connector.php"
            download="postmulti-connector.php"
            className="inline-flex items-center gap-2 text-xs font-medium text-primary hover:underline"
          >
            <Download className="w-3.5 h-3.5" />
            Baixar postmulti-connector.php
          </a>
          <p className="text-xs text-muted-foreground">
            Instale copiando o arquivo para <span className="font-mono">wp-content/mu-plugins/postmulti-connector.php</span> no
            seu site (crie a pasta "mu-plugins" se ela não existir — sem FTP, dá pra usar o Gerenciador de Arquivos da
            hospedagem). mu-plugins carregam sozinhos, não precisa "ativar" em Plugins. Se você já tinha instalado antes,
            baixe de novo e substitua o arquivo para pegar os recursos mais recentes.
          </p>
        </div>
      </div>

      <div className="glass rounded-xl p-5">
        <h3 className="font-semibold text-foreground mb-2">ℹ️ Como funciona</h3>
        <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
          <li>Chaves são salvas de forma segura no banco de dados</li>
          <li>Variáveis de ambiente (VITE_*) têm prioridade sobre chaves salvas</li>
          <li>Chaves são exibidas mascaradas — apenas os últimos 4 caracteres são visíveis</li>
          <li>OpenRouter cobra por uso (créditos pré-pagos), mas dá acesso a Claude, Llama, DeepSeek, Gemini e outros com uma única chave</li>
        </ul>
      </div>
    </div>
  );
}
