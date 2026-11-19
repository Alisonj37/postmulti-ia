import { useState, useEffect, useMemo } from "react";
import { Key, Eye, EyeOff, Save, Trash2, CheckCircle, Loader2, XCircle, Copy, Plug, RefreshCw, Download, Search, Bot, Sliders, Activity, HelpCircle, ChevronDown, DollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { PRECOS } from "../../cf-shared/custoEmDinheiro";
import { TETO_KEY, salvarTetoGastoUsd } from "@/lib/custoControle";
import {
  validateApiKey,
  getAllApiKeys,
  setApiKeyLocal,
  removeApiKeyLocal,
  syncApiKeysFromServer,
} from "@/services/apiKeyService";
import {
  DEFAULT_MARKUPGO_TEMPLATE_IDS,
  MARKUPGO_TEMPLATE_KEY_NAMES,
} from "../../cf-shared/markupgoTemplates";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { ChaveDeTexto } from "@/lib/i18n";
import { apiFetch } from "@/lib/apiClient";
import MeuWhatsapp from "@/components/MeuWhatsapp";
import { ContentStudioControlPanel } from "@/components/ContentStudioControlPanel";
import { ActivityLogPanel } from "@/components/ActivityLogPanel";
import { HermesAgentPanel } from "@/components/HermesAgentPanel";
import { UniversalSkillStudioPanel } from "@/components/UniversalSkillStudioPanel";
import { logUserActivity } from "@/services/activityLogService";
import { podeTestar } from "../../cf-shared/testarChave";
import {
  getActiveGeminiSlot,
  setActiveGeminiSlot,
  subscribeGeminiSlotChange,
  type GeminiKeySlot,
} from "@/services/aiService";

// Rótulo e descrição são CHAVES de tradução. O `label` cru continua existindo
// para nome próprio — "OpenAI" e "Firecrawl" não se traduzem, e criar uma chave
// só para repetir a mesma palavra nos dois idiomas seria ruído.
//
// `descValores` existe para as descrições que citam um valor do código (o id do
// template padrão): a frase muda de idioma, o valor não.
const API_KEYS_CONFIG: {
  id: string;
  label: string;
  labelKey?: ChaveDeTexto;
  apiKeyName: string;
  icon: string;
  descKey: ChaveDeTexto;
  descValores?: Record<string, string>;
  placeholder: string;
  docsUrl: string;
}[] = [
  {
    id: "zernio",
    label: "Zernio API",
    apiKeyName: "zernio",
    icon: "🚀",
    descKey: "apis.desc.zernio",
    placeholder: "sk_...",
    docsUrl: "https://zernio.com",
  },
  {
    id: "openai",
    label: "OpenAI",
    apiKeyName: "openai",
    icon: "🤖",
    descKey: "apis.desc.openai",
    placeholder: "sk-...",
    docsUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "gemini",
    label: "Google Gemini 1 (Principal)",
    apiKeyName: "gemini",
    icon: "✨",
    descKey: "apis.desc.gemini",
    placeholder: "AIzaSy...",
    docsUrl: "https://aistudio.google.com/app/apikey",
  },
  {
    id: "gemini_2",
    label: "Google Gemini 2 (Reserva)",
    apiKeyName: "gemini_2",
    icon: "✨",
    descKey: "apis.desc.gemini",
    placeholder: "AIzaSy...",
    docsUrl: "https://aistudio.google.com/app/apikey",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    apiKeyName: "openrouter",
    icon: "🔀",
    descKey: "apis.desc.openrouter",
    placeholder: "sk-or-...",
    docsUrl: "https://openrouter.ai/keys",
  },
  {
    id: "markupgo",
    label: "MarkupGo",
    apiKeyName: "markupgo",
    icon: "🎨",
    descKey: "apis.desc.markupgo",
    placeholder: "mg_...",
    docsUrl: "https://markupgo.com",
  },
  {
    id: "markupgo_template",
    label: "MarkupGo Template ID",
    apiKeyName: "markupgo_template",
    icon: "🖼️",
    descKey: "apis.desc.markupgo_template",
    placeholder: "tpl_...",
    docsUrl: "https://markupgo.com",
  },
  // Os três templates do carrossel. Já vêm preenchidos por padrão no código —
  // estes campos existem para trocar de layout sem depender de um deploy.
  {
    id: "markupgo_template_cover",
    label: "Template do carrossel — Capa",
    labelKey: "apis.rotulo.markupgo_template_cover",
    apiKeyName: MARKUPGO_TEMPLATE_KEY_NAMES.cover,
    icon: "🎨",
    descKey: "apis.desc.markupgo_template_cover",
    descValores: { padrao: DEFAULT_MARKUPGO_TEMPLATE_IDS.cover },
    placeholder: DEFAULT_MARKUPGO_TEMPLATE_IDS.cover,
    docsUrl: "https://markupgo.com",
  },
  {
    id: "markupgo_template_content",
    label: "Template do carrossel — Conteúdo",
    labelKey: "apis.rotulo.markupgo_template_content",
    apiKeyName: MARKUPGO_TEMPLATE_KEY_NAMES.content,
    icon: "🎨",
    descKey: "apis.desc.markupgo_template_content",
    descValores: { padrao: DEFAULT_MARKUPGO_TEMPLATE_IDS.content },
    placeholder: DEFAULT_MARKUPGO_TEMPLATE_IDS.content,
    docsUrl: "https://markupgo.com",
  },
  {
    id: "markupgo_template_cta",
    label: "Template do carrossel — CTA",
    labelKey: "apis.rotulo.markupgo_template_cta",
    apiKeyName: MARKUPGO_TEMPLATE_KEY_NAMES.cta,
    icon: "🎨",
    descKey: "apis.desc.markupgo_template_cta",
    descValores: { padrao: DEFAULT_MARKUPGO_TEMPLATE_IDS.cta },
    placeholder: DEFAULT_MARKUPGO_TEMPLATE_IDS.cta,
    docsUrl: "https://markupgo.com",
  },
  {
    id: "meta_app_id",
    label: "Meta App ID",
    apiKeyName: "meta_app_id",
    icon: "📘",
    descKey: "apis.desc.meta_app_id",
    placeholder: "ID numérico do seu app em developers.facebook.com",
    docsUrl: "https://developers.facebook.com/apps",
  },
  {
    id: "meta_app_secret",
    label: "Meta App Secret",
    apiKeyName: "meta_app_secret",
    icon: "🔐",
    descKey: "apis.desc.meta_app_secret",
    placeholder: "chave secreta do app",
    docsUrl: "https://developers.facebook.com/apps",
  },
  {
    id: "rapidapi",
    label: "RapidAPI — busca de produto",
    labelKey: "apis.rotulo.rapidapi",
    apiKeyName: "rapidapi",
    icon: "🔎",
    descKey: "apis.desc.rapidapi",
    placeholder: "chave do RapidAPI",
    docsUrl: "https://rapidapi.com/",
  },
  {
    id: "rapidapi_host",
    label: "RapidAPI — host (opcional)",
    labelKey: "apis.rotulo.rapidapi_host",
    apiKeyName: "rapidapi_host",
    icon: "🔎",
    // Cada assinatura no RapidAPI tem um host próprio; sem este campo, trocar
    // de API exigiria um deploy.
    descKey: "apis.desc.rapidapi_host",
    placeholder: "real-time-amazon-data.p.rapidapi.com",
    docsUrl: "https://rapidapi.com/",
  },
  {
    id: "amazon_associate_tag",
    label: "Amazon — tag de associado",
    labelKey: "apis.rotulo.amazon_associate_tag",
    apiKeyName: "amazon_associate_tag",
    icon: "🛒",
    descKey: "apis.desc.amazon_associate_tag",
    placeholder: "seusite-20",
    docsUrl: "https://associados.amazon.com.br/",
  },
  {
    id: "ml_matt_word",
    label: "Mercado Livre — seu identificador (matt_word)",
    labelKey: "apis.rotulo.ml_matt_word",
    apiKeyName: "ml_matt_word",
    icon: "🛍️",
    // Não é para digitar de cabeça: os dois campos saem de um link que o
    // usuário gerou na Central, e a tela do catálogo extrai os dois de uma vez.
    descKey: "apis.desc.ml_matt_word",
    placeholder: "seunome",
    docsUrl: "https://www.mercadolivre.com.br/afiliados/linkbuilder",
  },
  {
    id: "ml_matt_tool",
    label: "Mercado Livre — id da ferramenta (matt_tool)",
    labelKey: "apis.rotulo.ml_matt_tool",
    apiKeyName: "ml_matt_tool",
    icon: "🛍️",
    descKey: "apis.desc.ml_matt_tool",
    placeholder: "78793736",
    docsUrl: "https://www.mercadolivre.com.br/afiliados/linkbuilder",
  },
  {
    id: "modelo_servidor",
    label: "Modelo da IA no servidor (MCP e automações)",
    labelKey: "apis.rotulo.modelo_servidor",
    apiKeyName: "modelo_servidor",
    icon: "🧠",
    descKey: "apis.desc.modelo_servidor",
    placeholder: "gpt-5.6-luna (padrão)",
    docsUrl: "https://platform.openai.com/docs/pricing",
  },
  {
    id: "amazon_scraped_images",
    label: "Amazon — publicar foto do produto vinda da busca",
    labelKey: "apis.rotulo.amazon_scraped_images",
    apiKeyName: "amazon_scraped_images",
    icon: "⚠️",
    descKey: "apis.desc.amazon_scraped_images",
    placeholder: "vazio = desligado (recomendado)",
    docsUrl: "https://associados.amazon.com.br/help/operating/agreement",
  },
  {
    id: "ml_auto_link",
    label: "Mercado Livre — montar link automaticamente",
    labelKey: "apis.rotulo.ml_auto_link",
    apiKeyName: "ml_auto_link",
    icon: "⚠️",
    descKey: "apis.desc.ml_auto_link",
    placeholder: "vazio = desligado",
    docsUrl: "https://www.mercadolivre.com.br/afiliados/linkbuilder",
  },
  {
    id: "kieai",
    label: "Kie.ai",
    apiKeyName: "kieai",
    icon: "🤖",
    descKey: "apis.desc.kieai",
    placeholder: "kie_...",
    docsUrl: "https://kie.ai",
  },
  {
    id: "byteplus",
    label: "BytePlus ModelArk",
    apiKeyName: "byteplus",
    icon: "✨",
    descKey: "apis.desc.byteplus",
    placeholder: "Sua API Key do BytePlus",
    docsUrl: "https://console.byteplus.com/ark/",
  },
  {
    id: "byteplus_image_model",
    label: "BytePlus — modelo de imagem (opcional)",
    labelKey: "apis.rotulo.byteplus_image_model",
    apiKeyName: "byteplus_image_model",
    icon: "🖼️",
    descKey: "apis.desc.byteplus_image_model",
    placeholder: "dola-seedream-5-0-pro-260628",
    docsUrl: "https://console.byteplus.com/ark/",
  },
  {
    id: "byteplus_video_model",
    label: "BytePlus — modelo de vídeo (opcional)",
    labelKey: "apis.rotulo.byteplus_video_model",
    apiKeyName: "byteplus_video_model",
    icon: "🎬",
    descKey: "apis.desc.byteplus_video_model",
    placeholder: "dreamina-seedance-2-5-260628",
    docsUrl: "https://console.byteplus.com/ark/",
  },
  {
    id: "cloudinary_cloud",
    label: "Cloudinary — Cloud name",
    labelKey: "apis.rotulo.cloudinary_cloud",
    apiKeyName: "cloudinary_cloud",
    icon: "🎞️",
    descKey: "apis.desc.cloudinary_cloud",
    placeholder: "meu-cloud",
    docsUrl: "https://cloudinary.com/console",
  },
  {
    id: "cloudinary_preset",
    label: "Cloudinary — Upload preset",
    labelKey: "apis.rotulo.cloudinary_preset",
    apiKeyName: "cloudinary_preset",
    icon: "⬆️",
    descKey: "apis.desc.cloudinary_preset",
    placeholder: "unsigned_preset",
    docsUrl: "https://cloudinary.com/documentation/upload_presets",
  },
  {
    id: "jina",
    label: "Jina AI",
    apiKeyName: "jina",
    icon: "🔍",
    descKey: "apis.desc.jina",
    placeholder: "jina_...",
    docsUrl: "https://jina.ai/reader",
  },
  {
    id: "firecrawl",
    label: "Firecrawl",
    apiKeyName: "firecrawl",
    icon: "🔥",
    descKey: "apis.desc.firecrawl",
    placeholder: "fc-...",
    docsUrl: "https://www.firecrawl.dev/app/api-keys",
  },
  {
    id: "tavily",
    label: "Tavily",
    apiKeyName: "tavily",
    icon: "🌐",
    descKey: "apis.desc.tavily",
    placeholder: "tvly-...",
    docsUrl: "https://app.tavily.com/home",
  },
  {
    id: "exa",
    label: "Exa",
    apiKeyName: "exa",
    icon: "🧭",
    descKey: "apis.desc.exa",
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
  const { t } = useIdioma();
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  const [savedKeys, setSavedKeys] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [validation, setValidation] = useState<Record<string, { valid: boolean; message: string } | null>>({});
  // O teste da chave JÁ SALVA. É diferente da validação que roda ao salvar:
  // aquela só acontece uma vez, no momento em que a pessoa cola a chave. Esta
  // responde à pergunta que aparece semanas depois — "continua funcionando?" —
  // quando a chave foi revogada, expirou ou o cartão do provedor recusou.
  const [testando, setTestando] = useState<Record<string, boolean>>({});
  const [teste, setTeste] = useState<Record<string, { ok: boolean; texto: string }>>({});
  const [tetoInput, setTetoInput] = useState("");
  const [savingTeto, setSavingTeto] = useState(false);

  useEffect(() => {
    (async () => {
      const cached = getAllApiKeys();
      setSavedKeys(cached); // show cached immediately
      setTetoInput(cached[TETO_KEY] || "");
      await syncApiKeysFromServer(); // then pull the synced keys
      const synced = getAllApiKeys();
      setSavedKeys(synced);
      setTetoInput(synced[TETO_KEY] || "");
      setLoading(false);
    })();
  }, []);

  const handleSaveTeto = async (valorOverride?: string) => {
    const raw = valorOverride !== undefined ? valorOverride : tetoInput;
    setSavingTeto(true);
    try {
      const saved = await salvarTetoGastoUsd(raw);
      if (saved === null) {
        setTetoInput("");
        setSavedKeys((prev) => {
          const next = { ...prev };
          delete next[TETO_KEY];
          return next;
        });
        toast.success("Teto de gasto removido (sem limite por geração).");
      } else {
        setTetoInput(String(saved));
        setSavedKeys((prev) => ({ ...prev, [TETO_KEY]: String(saved) }));
        toast.success(`Teto configurado para US$ ${saved.toFixed(2).replace(".", ",")} por geração.`);
      }
    } catch {
      toast.error("Não foi possível salvar o teto de gasto.");
    } finally {
      setSavingTeto(false);
    }
  };

  const toggleVisibility = (id: string) =>
    setVisible((prev) => ({ ...prev, [id]: !prev[id] }));

  const handleSave = async (id: string) => {
    let targetId = id;
    const rawValue = inputValues[id]?.trim();
    if (!rawValue) return;

    // Se a pessoa colar uma chave do Google/Gemini (AIza... ou AQ....) no campo da OpenAI,
    // redireciona automaticamente para o campo Google Gemini para evitar erro 401 na OpenAI.
    if (id === "openai" && (rawValue.startsWith("AIza") || rawValue.startsWith("AQ."))) {
      targetId = "gemini";
      toast.info("✨ Detectamos uma chave do Google Gemini! Salvando automaticamente em Google Gemini.");
    } else if (id === "gemini" && rawValue.startsWith("sk-or-")) {
      targetId = "openrouter";
      toast.info("🔀 Detectamos uma chave do OpenRouter! Salvando automaticamente em OpenRouter.");
    } else if (id === "gemini" && rawValue.startsWith("sk-")) {
      targetId = "openai";
      toast.info("🤖 Detectamos uma chave da OpenAI! Salvando automaticamente em OpenAI.");
    }

    const cfg = API_KEYS_CONFIG.find((c) => c.id === targetId)!;
    const value = rawValue;

    setSaving((prev) => ({ ...prev, [id]: true, [targetId]: true }));
    setValidation((prev) => ({ ...prev, [id]: null, [targetId]: null }));

    try {
      // Validate key first
      const result = await validateApiKey(cfg.apiKeyName, value);
      setValidation((prev) => ({ ...prev, [targetId]: result }));

      if (!result.valid) {
        logUserActivity({
          category: "account_connection",
          action: "api_key_validation_failed",
          title: `Validação recusada: ${cfg.label}`,
          detail: result.message,
          status: "error",
          actor: "user",
          platform: cfg.label,
        });
        toast.error(`❌ ${result.message}`);
        setSaving((prev) => ({ ...prev, [id]: false, [targetId]: false }));
        return;
      }

      const syncedToServer = await setApiKeyLocal(cfg.apiKeyName, value);
      if (syncedToServer) {
        await syncApiKeysFromServer();
        setSavedKeys(getAllApiKeys());
        setInputValues((prev) => ({ ...prev, [id]: "", [targetId]: "" }));
        logUserActivity({
          category: "account_connection",
          action: "api_key_saved",
          title: `Credencial configurada: ${cfg.label}`,
          detail: `${result.message} · Sincronizada no cofre do servidor`,
          status: "success",
          actor: "user",
          platform: cfg.label,
        });
        toast.success(`✅ ${cfg.label}: ${result.message} — Chave salva com sucesso`);
      } else {
        logUserActivity({
          category: "account_connection",
          action: "api_key_sync_failed",
          title: `Falha ao sincronizar chave: ${cfg.label}`,
          detail: "Não foi possível gravar a chave no servidor",
          status: "warning",
          actor: "user",
          platform: cfg.label,
        });
        toast.error(
          `⚠️ ${cfg.label} não foi salva no servidor. Verifique sua conexão e tente novamente.`,
          { duration: 14000 },
        );
      }
    } catch (err) {
      console.error("Error saving key:", err);
      toast.error(`Erro ao salvar chave ${cfg.label}`);
    } finally {
      setSaving((prev) => ({ ...prev, [id]: false, [targetId]: false }));
    }
  };

  const handleTestar = async (cfg: (typeof API_KEYS_CONFIG)[number]) => {
    setTestando((prev) => ({ ...prev, [cfg.id]: true }));
    setTeste((prev) => ({ ...prev, [cfg.id]: undefined }));
    try {
      // Só o NOME do campo vai no corpo: a chave é lida do KV no servidor. O
      // navegador só enxerga a versão mascarada de qualquer forma.
      const resposta = await apiFetch("/api/testar-chave", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nome: cfg.apiKeyName }),
      });
      const r = (await resposta.json()) as { ok?: boolean; motivo?: string; detalhe?: string };
      const ehMeta = cfg.apiKeyName.startsWith("meta_app_");
      const baseTexto =
        r.motivo === "ok"
          ? t("apis.testeOk")
          : r.motivo === "chave-recusada"
            ? t("apis.testeRecusada")
            : r.motivo === "demorou"
              ? t("apis.testeDemorou")
              : r.motivo === "sem-chave"
                ? t(ehMeta ? "apis.testeSemChaveMeta" : "apis.testeSemChave")
                : t("apis.testeForaDoAr");
      const dicaGoogleNaOpenai =
        cfg.apiKeyName === "openai" && r.detalhe && /AQ\.|AIza/i.test(r.detalhe)
          ? " (Você colou uma chave do Google no campo da OpenAI — remova daqui e cole em Google Gemini)"
          : "";
      const texto = `${baseTexto}${dicaGoogleNaOpenai}`;
      setTeste((prev) => ({ ...prev, [cfg.id]: { ok: r.motivo === "ok", texto } }));
      logUserActivity({
        category: "account_connection",
        action: "api_key_tested",
        title: `Teste de conexão: ${cfg.label}`,
        detail: texto,
        status: r.motivo === "ok" ? "success" : "warning",
        actor: "user",
        platform: cfg.label,
      });
    } catch {
      setTeste((prev) => ({ ...prev, [cfg.id]: { ok: false, texto: t("apis.testeFalhou") } }));
    } finally {
      setTestando((prev) => ({ ...prev, [cfg.id]: false }));
    }
  };

  const handleRemove = async (id: string) => {
    const cfg = API_KEYS_CONFIG.find((c) => c.id === id)!;
    try {
      const syncedToServer = await removeApiKeyLocal(cfg.apiKeyName);
      if (syncedToServer) {
        setSavedKeys((prev) => {
          const next = { ...prev };
          delete next[cfg.apiKeyName];
          return next;
        });
        setInputValues((prev) => ({ ...prev, [id]: "" }));
        setValidation((prev) => ({ ...prev, [id]: null }));
        logUserActivity({
          category: "account_connection",
          action: "api_key_removed",
          title: `Credencial removida: ${cfg.label}`,
          detail: `Chave ${cfg.apiKeyName} desconectada do cofre do servidor`,
          status: "warning",
          actor: "user",
          platform: cfg.label,
        });
        toast.success(`Chave ${cfg.label} removida`);
      } else {
        toast.error(`⚠️ ${cfg.label} não foi removida do servidor. Tente novamente.`, { duration: 14000 });
      }
    } catch (err) {
      console.error("Error removing key:", err);
      toast.error(`Erro ao remover chave ${cfg.label}`);
    }
  };


  // The MCP token is stored as a Cloudflare env var (MCP_ACCESS_TOKEN), not in
  // the app's database. This page only helps generate/copy a suggested token —
  // the user pastes it into Cloudflare and into their AI tools.
  const [mcpToken, setMcpToken] = useState("");
  const [mcpVisible, setMcpVisible] = useState(true);
  const [activeSection, setActiveSection] = useState<"chaves" | "hermes" | "automacoes" | "historico">("chaves");
  const [keyCategory, setKeyCategory] = useState<"todas" | "ia" | "midia" | "redes" | "afiliados" | "pesquisa">("todas");
  const [keySearch, setKeySearch] = useState("");
  const [onlySaved, setOnlySaved] = useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [quickSelectedId, setQuickSelectedId] = useState<string>("gemini");
  const [activeGeminiSlot, setActiveGeminiSlotState] = useState<GeminiKeySlot>(() => getActiveGeminiSlot());

  useEffect(() => {
    setActiveGeminiSlotState(getActiveGeminiSlot());
    return subscribeGeminiSlotChange((slot) => setActiveGeminiSlotState(slot));
  }, []);

  const handleSelectGeminiSlot = (slot: GeminiKeySlot) => {
    setActiveGeminiSlot(slot);
    setActiveGeminiSlotState(slot);
    setSavedKeys((prev) => ({ ...prev, gemini_active_slot: slot }));
    toast.success(`Chave ativa do Google Gemini alterada para Gemini ${slot}!`);
  };

  const getKeyCategory = (id: string): "ia" | "midia" | "redes" | "afiliados" | "pesquisa" => {
    if (["openai", "gemini", "gemini_2", "openrouter", "modelo_servidor"].includes(id)) return "ia";
    if (
      [
        "kieai",
        "byteplus",
        "byteplus_image_model",
        "byteplus_video_model",
        "cloudinary_cloud",
        "cloudinary_preset",
        "markupgo",
        "markupgo_template",
        "markupgo_template_cover",
        "markupgo_template_content",
        "markupgo_template_cta",
      ].includes(id)
    ) {
      return "midia";
    }
    if (["zernio", "meta_app_id", "meta_app_secret"].includes(id)) return "redes";
    if (
      [
        "rapidapi",
        "rapidapi_host",
        "amazon_associate_tag",
        "amazon_scraped_images",
        "ml_matt_word",
        "ml_matt_tool",
        "ml_auto_link",
      ].includes(id)
    ) {
      return "afiliados";
    }
    return "pesquisa";
  };

  const savedCount = useMemo(
    () => API_KEYS_CONFIG.filter((cfg) => !!savedKeys[cfg.apiKeyName]).length,
    [savedKeys],
  );

  const filteredKeys = useMemo(() => {
    const q = keySearch.trim().toLowerCase();
    return API_KEYS_CONFIG.filter((cfg) => {
      if (keyCategory !== "todas" && getKeyCategory(cfg.id) !== keyCategory) return false;
      if (onlySaved && !savedKeys[cfg.apiKeyName]) return false;
      if (!q) return true;
      const label = (cfg.labelKey ? t(cfg.labelKey) : cfg.label).toLowerCase();
      const desc = t(cfg.descKey, cfg.descValores).toLowerCase();
      return label.includes(q) || desc.includes(q) || cfg.id.toLowerCase().includes(q);
    });
  }, [keyCategory, onlySaved, keySearch, savedKeys, t]);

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
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto">
      {/* Cabeçalho + Resumo de Status */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-2xl border border-border/80 bg-card/70 p-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-foreground tracking-tight">{t("apis.titulo")}</h1>
          <p className="text-muted-foreground text-sm">
            {t("apis.subtitulo")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2 text-xs">
            <span className="text-muted-foreground block text-[10px] uppercase tracking-wider">Cofre do Servidor</span>
            <span className="font-semibold text-primary text-sm">
              {savedCount} de {API_KEYS_CONFIG.length} credenciais ativas
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setHowItWorksOpen((v) => !v)}
            className="gap-1.5 text-xs h-9"
          >
            <HelpCircle className="w-3.5 h-3.5 text-primary" />
            {t("apis.comoFunciona")}
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${howItWorksOpen ? "rotate-180" : ""}`} />
          </Button>
        </div>
      </div>

      {howItWorksOpen && (
        <div className="glass rounded-xl p-4 border border-primary/20">
          <h3 className="font-semibold text-foreground text-sm mb-2">ℹ️ {t("apis.comoFunciona")}</h3>
          <ul className="text-xs text-muted-foreground space-y-1.5 list-disc list-inside">
            <li>{t("apis.comoFunciona1")}</li>
            <li>{t("apis.comoFunciona2")}</li>
            <li>{t("apis.comoFunciona3")}</li>
            <li>{t("apis.comoFunciona4")}</li>
          </ul>
        </div>
      )}

      {/* Navegação Principal da Página de Configuração */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() => setActiveSection("chaves")}
          className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all ${
            activeSection === "chaves"
              ? "border-primary bg-primary/10 text-foreground shadow-sm"
              : "border-border bg-card/60 text-muted-foreground hover:border-border/90 hover:text-foreground"
          }`}
        >
          <Key className={`w-5 h-5 shrink-0 ${activeSection === "chaves" ? "text-primary" : "text-muted-foreground"}`} />
          <div className="min-w-0">
            <span className="block text-sm font-semibold leading-tight truncate">Chaves de API &amp; IA</span>
            <span className="block text-[11px] text-muted-foreground truncate">
              {savedCount} salvas · 5 categorias
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("hermes")}
          className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all ${
            activeSection === "hermes"
              ? "border-primary bg-primary/10 text-foreground shadow-sm"
              : "border-border bg-card/60 text-muted-foreground hover:border-border/90 hover:text-foreground"
          }`}
        >
          <Bot className={`w-5 h-5 shrink-0 ${activeSection === "hermes" ? "text-primary" : "text-muted-foreground"}`} />
          <div className="min-w-0">
            <span className="block text-sm font-semibold leading-tight truncate">Skill Universal &amp; MCP</span>
            <span className="block text-[11px] text-muted-foreground truncate">
              Claude, Codex, Gemini (Zero Crédito)
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("automacoes")}
          className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all ${
            activeSection === "automacoes"
              ? "border-primary bg-primary/10 text-foreground shadow-sm"
              : "border-border bg-card/60 text-muted-foreground hover:border-border/90 hover:text-foreground"
          }`}
        >
          <Sliders className={`w-5 h-5 shrink-0 ${activeSection === "automacoes" ? "text-primary" : "text-muted-foreground"}`} />
          <div className="min-w-0">
            <span className="block text-sm font-semibold leading-tight truncate">WhatsApp &amp; Economia IA</span>
            <span className="block text-[11px] text-muted-foreground truncate">
              Atendimento, cache e créditos
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection("historico")}
          className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all ${
            activeSection === "historico"
              ? "border-primary bg-primary/10 text-foreground shadow-sm"
              : "border-border bg-card/60 text-muted-foreground hover:border-border/90 hover:text-foreground"
          }`}
        >
          <Activity className={`w-5 h-5 shrink-0 ${activeSection === "historico" ? "text-primary" : "text-muted-foreground"}`} />
          <div className="min-w-0">
            <span className="block text-sm font-semibold leading-tight truncate">Registro de Atividades</span>
            <span className="block text-[11px] text-muted-foreground truncate">
              Auditoria de ações e agentes
            </span>
          </div>
        </button>
      </div>

      {/* ABA 1: CHAVES DE API & IA */}
      {activeSection === "chaves" && (
        <div className="space-y-4">
          {/* Painel Rápido: Colocar ou Trocar Qualquer API em 1 Clique */}
          {(() => {
            const quickCfg = API_KEYS_CONFIG.find((c) => c.id === quickSelectedId) || API_KEYS_CONFIG[2];
            const quickHasSaved = !!savedKeys[quickCfg.apiKeyName];
            const quickValue = inputValues[quickCfg.id] || "";
            const quickMainApis = ["gemini", "gemini_2", "openai", "openrouter", "kieai", "byteplus", "zernio"];

            return (
              <div className="rounded-2xl border border-primary/40 bg-gradient-to-br from-primary/10 via-card to-card p-4 sm:p-5 space-y-3.5 shadow-sm">
                {/* Seletor 1-Clique entre Chave Gemini 1 e Gemini 2 */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5">
                  <div className="space-y-0.5">
                    <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                      ✨ Alternador Rápido de Chave Google Gemini (Sem Esperar Renovação)
                    </span>
                    <p className="text-[11px] text-muted-foreground">
                      Cadastre duas chaves do Gemini (<strong className="text-foreground">Gemini 1</strong> e <strong className="text-foreground">Gemini 2</strong>) e escolha abaixo qual chave usar em todo o aplicativo (Posts, Vídeo Omni Flash 1.1, Áudio TTS e Max Agent).
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-background/80 p-1 shrink-0">
                    {(["1", "2"] as GeminiKeySlot[]).map((slot) => {
                      const active = activeGeminiSlot === slot;
                      const keySaved = !!savedKeys[slot === "2" ? "gemini_2" : "gemini"];
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => handleSelectGeminiSlot(slot)}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                            active
                              ? "bg-emerald-500 text-slate-950 shadow-sm"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <span>Usar Gemini {slot}</span>
                          <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                            keySaved
                              ? active ? "bg-slate-950/20 text-slate-950" : "bg-emerald-500/20 text-emerald-400"
                              : "bg-amber-500/20 text-amber-400"
                          }`}>
                            {keySaved ? "Salva" : "Vazia"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary">
                      <Key className="w-3.5 h-3.5" />
                      Central Rápida — Colocar ou Trocar Outra Chave de API
                    </span>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Escolha abaixo qual API você quer adicionar ou substituir (Google Gemini 1, Google Gemini 2, ChatGPT/OpenAI, OpenRouter, Kie.ai, BytePlus ou qualquer outra), cole a chave e clique em <strong className="text-foreground">Salvar Chave</strong>.
                    </p>
                  </div>
                  <a
                    href={quickCfg.docsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-primary hover:underline shrink-0"
                  >
                    {t("apis.obterChave")} ({quickCfg.label}) →
                  </a>
                </div>

                {/* Atalhos das principais APIs */}
                <div className="flex flex-wrap gap-1.5">
                  {quickMainApis.map((apiId) => {
                    const item = API_KEYS_CONFIG.find((c) => c.id === apiId);
                    if (!item) return null;
                    const isSel = quickSelectedId === item.id;
                    const isSaved = !!savedKeys[item.apiKeyName];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setQuickSelectedId(item.id)}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition inline-flex items-center gap-1.5 ${
                          isSel
                            ? "border-primary bg-primary text-primary-foreground shadow-sm"
                            : "border-border bg-background/60 text-foreground hover:border-primary/50"
                        }`}
                      >
                        <span>{item.icon}</span>
                        <span>{item.label}</span>
                        {isSaved && (
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                              isSel ? "bg-primary-foreground/20 text-primary-foreground" : "bg-emerald-500/15 text-emerald-400"
                            }`}
                          >
                            Ativa
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                      1. Escolha o serviço / API (todas as 29 opções):
                    </label>
                    <select
                      value={quickCfg.id}
                      onChange={(e) => setQuickSelectedId(e.target.value)}
                      className="w-full h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground font-medium"
                    >
                      {API_KEYS_CONFIG.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.icon} {c.labelKey ? t(c.labelKey) : c.label} {savedKeys[c.apiKeyName] ? " (✓ Salva)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-5">
                    <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                      2. {quickHasSaved ? `Cole a nova chave para substituir ${quickCfg.label}:` : `Cole sua chave de ${quickCfg.label}:`}
                    </label>
                    <Input
                      type="password"
                      value={quickValue}
                      onChange={(e) => {
                        const val = e.target.value;
                        const trimmed = val.trim();
                        if (quickCfg.id === "openai" && (trimmed.startsWith("AIza") || trimmed.startsWith("AQ."))) {
                          setQuickSelectedId("gemini");
                          setInputValues((prev) => ({ ...prev, gemini: val }));
                        } else {
                          setInputValues((prev) => ({ ...prev, [quickCfg.id]: val }));
                        }
                      }}
                      placeholder={quickHasSaved ? `Substituir chave atual (${quickCfg.placeholder})...` : `Cole aqui (${quickCfg.placeholder})...`}
                      className="h-9 text-xs bg-background border-border"
                    />
                  </div>

                  <div className="md:col-span-3 flex items-end gap-2 pt-4 md:pt-5">
                    <Button
                      type="button"
                      onClick={() => void handleSave(quickCfg.id)}
                      disabled={!quickValue.trim() || saving[quickCfg.id]}
                      className="h-9 flex-1 gap-1.5 text-xs font-semibold"
                    >
                      {saving[quickCfg.id] ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      {quickHasSaved ? "Trocar Chave" : "Salvar Chave"}
                    </Button>
                    {quickHasSaved && podeTestar(quickCfg.apiKeyName) && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void handleTestar(quickCfg)}
                        disabled={testando[quickCfg.id]}
                        className="h-9 px-3 text-xs gap-1 shrink-0"
                      >
                        {testando[quickCfg.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                        Testar
                      </Button>
                    )}
                    {quickHasSaved && (
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        onClick={() => void handleRemove(quickCfg.id)}
                        title="Remover chave atual"
                        className="h-9 w-9 text-destructive hover:bg-destructive/10 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {teste[quickCfg.id] && (
                  <div
                    className={`text-xs font-medium px-3 py-2 rounded-lg border ${
                      teste[quickCfg.id].ok
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                    }`}
                  >
                    {teste[quickCfg.id].ok ? "✅ " : "⚠️ "}
                    {teste[quickCfg.id].texto}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Controle de Custos e Teto por Geração */}
          <div className="rounded-xl border border-border bg-card/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-primary" /> Controle de Custos — Teto por Geração (USD)
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Defina um valor máximo estimado em dólar por geração de vídeo ou criativo. Acima desse teto, o app exige confirmação explícita antes de cobrar na sua chave.
                </p>
              </div>
              {savedKeys[TETO_KEY] && (
                <span className="text-xs px-2.5 py-1 rounded-md border border-primary/30 bg-primary/10 text-primary font-medium">
                  Teto ativo: US$ {Number(savedKeys[TETO_KEY]).toFixed(2).replace(".", ",")}
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
              <div className="relative flex-1 max-w-xs">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">US$</span>
                <Input
                  type="text"
                  inputMode="decimal"
                  value={tetoInput}
                  onChange={(e) => setTetoInput(e.target.value)}
                  placeholder="Ex.: 1.50 (vazio = sem teto)"
                  className="pl-10 h-9 text-xs bg-accent/20 border-border"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleSaveTeto()}
                  disabled={savingTeto}
                  className="h-9 gap-1.5 text-xs"
                >
                  {savingTeto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Salvar teto
                </Button>
                {(["0.50", "1.00", "2.50"] as const).map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingTeto}
                    onClick={() => void handleSaveTeto(preset)}
                    className="h-9 text-xs"
                  >
                    US$ {preset.replace(".", ",")}
                  </Button>
                ))}
                {savedKeys[TETO_KEY] && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={savingTeto}
                    onClick={() => void handleSaveTeto("")}
                    className="h-9 text-xs text-muted-foreground"
                  >
                    Remover teto
                  </Button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-[11px] text-muted-foreground">
              <span>Referências:</span>
              {Object.entries(PRECOS).map(([k, info]) => (
                <span key={k}>
                  <strong className="text-foreground/80">{k}</strong>: US$ {info.preco.usd.toFixed(3)}/
                  {info.unidade === "imagem" ? "img" : info.unidade === "segundoDeVideo" ? "s" : "1k chars"}
                </span>
              ))}
            </div>
          </div>

          {/* Barra de filtro por categoria e busca rápida */}
          <div className="rounded-xl border border-border bg-card/60 p-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  value={keySearch}
                  onChange={(e) => setKeySearch(e.target.value)}
                  placeholder="Filtrar serviço (ex.: Gemini, OpenAI, BytePlus, Meta, Amazon, Mercado Livre)..."
                  className="pl-9 h-9 text-xs bg-accent/20 border-border"
                />
              </div>
              <button
                type="button"
                onClick={() => setOnlySaved((v) => !v)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition shrink-0 ${
                  onlySaved
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-background/40 text-muted-foreground hover:text-foreground"
                }`}
              >
                {onlySaved ? "✓ Mostrando apenas salvas" : "Mostrar apenas salvas"}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["todas", "Todas as Chaves"],
                  ["ia", "🤖 IA & Texto"],
                  ["midia", "🎬 Vídeo, Imagem & Design"],
                  ["redes", "📱 Redes & Publicação"],
                  ["afiliados", "🛒 Afiliados & E-commerce"],
                  ["pesquisa", "🔍 Pesquisa & Web Scraping"],
                ] as const
              ).map(([catId, catLabel]) => (
                <button
                  key={catId}
                  type="button"
                  onClick={() => setKeyCategory(catId)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition ${
                    keyCategory === catId
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border/70 bg-background/30 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {catLabel}
                </button>
              ))}
            </div>
          </div>

          {filteredKeys.length === 0 ? (
            <div className="glass rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-medium text-foreground">Nenhuma credencial encontrada para este filtro.</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setKeyCategory("todas");
                  setKeySearch("");
                  setOnlySaved(false);
                }}
              >
                Limpar filtros
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredKeys.map((cfg) => {
                // Chave definida no build deixou de existir: ela ia colada no bundle
                // público. Agora só há uma origem, o cofre do servidor.
                const envActive = false;
                const hasSaved = !!savedKeys[cfg.apiKeyName];
                const isEditing = !!inputValues[cfg.id]?.trim();

                return (
                  <div key={cfg.id} className="glass rounded-xl p-4 space-y-3 flex flex-col justify-between border border-border/70">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="text-xl shrink-0 mt-0.5">{cfg.icon}</span>
                          <div className="min-w-0">
                            <h3 className="font-semibold text-sm text-foreground leading-snug">{cfg.labelKey ? t(cfg.labelKey) : cfg.label}</h3>
                            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{t(cfg.descKey, cfg.descValores)}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {envActive && (
                            <span className="flex items-center gap-1 text-[11px] text-green-400 bg-green-400/10 px-2 py-0.5 rounded-full">
                              <CheckCircle className="w-3 h-3" /> ENV
                            </span>
                          )}
                          {hasSaved && !envActive && (
                            <span className="flex items-center gap-1 text-[11px] text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                              <CheckCircle className="w-3 h-3" /> {t("apis.salva")}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Show masked saved key */}
                      {hasSaved && !envActive && (
                        <div className="text-xs text-muted-foreground font-mono bg-accent/20 rounded-lg px-3 py-1.5 flex items-center justify-between">
                          <span className="truncate">{visible[cfg.id] ? savedKeys[cfg.apiKeyName] : maskKey(savedKeys[cfg.apiKeyName])}</span>
                          <button
                            onClick={() => toggleVisibility(cfg.id)}
                            className="ml-2 text-muted-foreground hover:text-foreground inline-flex shrink-0"
                          >
                            {visible[cfg.id] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      )}

                      {/* Testar a chave JÁ SALVA.
                          Só aparece onde existe uma verificação gratuita e inequívoca —
                          ver testarChave.ts. Botão em serviço que não sabemos testar
                          daria um "funciona" falso, que é pior do que botão nenhum:
                          manda a pessoa procurar o defeito no lugar errado. */}
                      {hasSaved && podeTestar(cfg.apiKeyName) && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1.5 text-xs h-7"
                            disabled={testando[cfg.id]}
                            onClick={() => handleTestar(cfg)}
                          >
                            {testando[cfg.id] ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle className="w-3.5 h-3.5" />
                            )}
                            {testando[cfg.id] ? t("apis.testando") : t("apis.testar")}
                          </Button>
                          {teste[cfg.id] && (
                            <span
                              className={`text-xs ${teste[cfg.id].ok ? "text-emerald-400" : "text-amber-400"}`}
                              role="status"
                            >
                              {teste[cfg.id].ok ? "✅ " : "⚠️ "}
                              {teste[cfg.id].texto}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 pt-1">
                      <span className="block text-[11px] font-medium text-muted-foreground">
                        {hasSaved
                          ? "🔄 Colar outra chave para substituir a atual:"
                          : "➕ Colar chave de API:"}
                      </span>
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                          <Input
                            type="password"
                            placeholder={
                              envActive
                                ? t("apis.usandoAmbiente")
                                : hasSaved
                                ? t("apis.digiteNova")
                                : cfg.placeholder
                            }
                            value={inputValues[cfg.id] || ""}
                            onChange={(e) =>
                              setInputValues((prev) => ({ ...prev, [cfg.id]: e.target.value }))
                            }
                            disabled={envActive}
                            className="pl-8 h-9 text-xs bg-accent/30 border-border"
                          />
                        </div>
                        <Button
                          size="sm"
                          onClick={() => handleSave(cfg.id)}
                          disabled={envActive || !isEditing || saving[cfg.id]}
                          className="h-9 px-3 bg-primary text-primary-foreground hover:bg-primary/90 shrink-0 gap-1.5 text-xs font-semibold"
                        >
                          {saving[cfg.id] ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          {hasSaved ? "Trocar" : "Salvar"}
                        </Button>
                        {hasSaved && (
                          <Button
                            size="icon"
                            variant="outline"
                            onClick={() => handleRemove(cfg.id)}
                            className="h-9 w-9 text-destructive hover:bg-destructive/10 shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>

                      {validation[cfg.id] && (
                        <div className={`flex items-center gap-2 text-xs ${validation[cfg.id]!.valid ? "text-green-400" : "text-destructive"}`}>
                          {validation[cfg.id]!.valid ? <CheckCircle className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                          <span>{validation[cfg.id]!.message}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-0.5">
                        <a
                          href={cfg.docsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-primary hover:underline"
                        >
                          {t("apis.obterChave")}
                        </a>
                        <span className="text-[10px] font-mono text-muted-foreground/70">{cfg.apiKeyName}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ABA 2: SKILL UNIVERSAL (ZERO CRÉDITO), AGENTE HERMES, MCP & CONECTOR WORDPRESS */}
      {activeSection === "hermes" && (
        <div className="space-y-5">
          <UniversalSkillStudioPanel activeToken={mcpToken} />

          <HermesAgentPanel activeToken={mcpToken} />

          <div className="glass rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-3">
              <Plug className="w-6 h-6 text-primary" />
              <div>
                <h3 className="font-semibold text-foreground">Integração MCP &amp; Agente Hermes — conectar IAs</h3>
                <p className="text-xs text-muted-foreground">
                  Permita que o Agente Hermes, Claude Code, Claude.ai, ChatGPT/Codex e outras IAs criem, agendem e publiquem posts sem abrir o app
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
        </div>
      )}

      {/* ABA 3: WHATSAPP & PRIORIZAÇÃO FINOPS IA */}
      {activeSection === "automacoes" && (
        <div className="space-y-5">
          <MeuWhatsapp />
          <ContentStudioControlPanel />
        </div>
      )}

      {/* ABA 4: HISTÓRICO DE ATIVIDADES */}
      {activeSection === "historico" && (
        <div className="space-y-5">
          <ActivityLogPanel />
        </div>
      )}
    </div>
  );
}
