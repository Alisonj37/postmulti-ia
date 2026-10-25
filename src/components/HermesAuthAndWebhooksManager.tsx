import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  Webhook,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import { notifyActivityRecorded } from "@/services/activityLogService";

export type HermesScope = "hermes:read" | "hermes:write" | "hermes:delete";

export interface HermesScopedKeyPublic {
  id: string;
  name: string;
  prefixo: string;
  scopes: HermesScope[];
  allowedCategories?: string[];
  createdAt: string;
  lastUsedAt?: string | null;
}

export interface HermesWebhookSubscription {
  id: string;
  name: string;
  url: string;
  secret?: string;
  events: string[];
  is_active: boolean;
  createdAt: string;
  lastTriggeredAt?: string | null;
  lastStatus?: "ok" | "error" | null;
  lastHttpCode?: number | null;
}

export interface HermesWebhookDelivery {
  id: string;
  webhookId: string;
  webhookName: string;
  event: string;
  statusCode: number | null;
  ok: boolean;
  latencyMs: number;
  timestamp: string;
  error?: string;
  payloadSummary?: string;
}

interface HermesEventOption {
  id: string;
  label: string;
  description: string;
}

interface HermesCategoryOption {
  id: string;
  label: string;
  description: string;
}

interface MeuHermesResponse {
  ok: boolean;
  contaId: string;
  endpoints: {
    hermesGateway: string;
    hermesTools: string;
    hermesCall: string;
    mcpServer: string;
  };
  keys: HermesScopedKeyPublic[];
  webhooks: HermesWebhookSubscription[];
  deliveries: HermesWebhookDelivery[];
  eventOptions: HermesEventOption[];
  categories: HermesCategoryOption[];
  error?: string;
}

const SCOPE_DESCRIPTIONS: { id: HermesScope; label: string; desc: string }[] = [
  {
    id: "hermes:read",
    label: "Leitura (hermes:read)",
    desc: "Listar contas, posts, analytics, biblioteca de mídia, sites WordPress e automações",
  },
  {
    id: "hermes:write",
    label: "Escrita & Criação (hermes:write)",
    desc: "Criar e agendar posts, gerar artigos SEO/AEO, gerar vídeos/imagens e disparar automações",
  },
  {
    id: "hermes:delete",
    label: "Exclusão (hermes:delete)",
    desc: "Despublicar ou remover posts, páginas, vídeos do YouTube e regras de automação",
  },
];

export function HermesAuthAndWebhooksManager({
  onTokenCreated,
}: {
  onTokenCreated?: (token: string) => void;
}) {
  const [data, setData] = useState<MeuHermesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Estado de criação de Chave Restrita
  const [keyLabel, setKeyLabel] = useState("Agente Hermes Principal");
  const [selectedScopes, setSelectedScopes] = useState<HermesScope[]>(["hermes:read", "hermes:write"]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [creatingKey, setCreatingKey] = useState(false);
  const [newPlainToken, setNewPlainToken] = useState("");
  const [copiedId, setCopiedId] = useState("");

  // Estado de criação de Webhook
  const [webhookName, setWebhookName] = useState("Receptor Agente Hermes");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>([
    "post.created",
    "post.scheduled",
    "post.failed",
    "automation.triggered",
    "hermes.command_executed",
  ]);
  const [creatingWebhook, setCreatingWebhook] = useState(false);
  const [testingWebhookId, setTestingWebhookId] = useState<string | null>(null);
  const [exportingVps, setExportingVps] = useState(false);
  const [importingVps, setImportingVps] = useState(false);

  const loadHermesState = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const res = await apiFetch("/api/meu-hermes");
      const json = (await res.json()) as MeuHermesResponse;
      if (!res.ok) throw new Error(json.error || "Falha ao carregar configurações do Agente Hermes");
      setData(json);
    } catch (e) {
      if (!silent) {
        toast.error(e instanceof Error ? e.message : "Erro ao carregar dados do Agente Hermes");
      }
    } finally {
      setLoading(false);
      if (!silent) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadHermesState(true);
  }, [loadHermesState]);

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success("Copiado para a área de transferência");
      window.setTimeout(() => setCopiedId(""), 2000);
    } catch {
      toast.error("Não foi possível copiar automaticamente");
    }
  };

  const toggleScope = (scope: HermesScope) => {
    setSelectedScopes((prev) => {
      if (prev.includes(scope)) {
        if (prev.length === 1) return prev;
        return prev.filter((s) => s !== scope);
      }
      return [...prev, scope];
    });
  };

  const toggleCategory = (catId: string) => {
    setSelectedCategories((prev) =>
      prev.includes(catId) ? prev.filter((c) => c !== catId) : [...prev, catId],
    );
  };

  const toggleEvent = (evId: string) => {
    setSelectedEvents((prev) => {
      if (prev.includes(evId)) {
        if (prev.length === 1) return prev;
        return prev.filter((e) => e !== evId);
      }
      return [...prev, evId];
    });
  };

  const handleCreateScopedKey = async () => {
    if (!keyLabel.trim()) {
      toast.error("Informe um rótulo para identificar esta chave do Agente Hermes");
      return;
    }
    setCreatingKey(true);
    try {
      const res = await apiFetch("/api/meu-hermes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_key",
          label: keyLabel.trim(),
          scopes: selectedScopes,
          allowedCategories: selectedCategories.length > 0 ? selectedCategories : undefined,
        }),
      });
      const out = (await res.json()) as { ok?: boolean; token?: string; error?: string };
      if (!res.ok || !out.token) throw new Error(out.error || "Erro ao criar chave restrita");
      setNewPlainToken(out.token);
      if (onTokenCreated) onTokenCreated(out.token);
      notifyActivityRecorded();
      await loadHermesState(true);
      toast.success("Chave restrita do Agente Hermes gerada com sucesso");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao gerar chave do Agente Hermes");
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeKey = async (keyId: string, label: string) => {
    try {
      const res = await apiFetch("/api/meu-hermes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke_key", keyId }),
      });
      const out = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(out.error || "Erro ao revogar chave");
      notifyActivityRecorded();
      await loadHermesState(true);
      toast.success(`Chave "${label}" revogada imediatamente`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao revogar chave");
    }
  };

  const handleCreateWebhook = async () => {
    if (!webhookUrl.trim()) {
      toast.error("Informe a URL HTTPS do endpoint de Webhook do Agente Hermes");
      return;
    }
    setCreatingWebhook(true);
    try {
      const res = await apiFetch("/api/meu-hermes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_webhook",
          name: webhookName.trim() || "Webhook Agente Hermes",
          url: webhookUrl.trim(),
          secret: webhookSecret.trim() || undefined,
          events: selectedEvents,
        }),
      });
      const out = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(out.error || "Erro ao registrar webhook");
      setWebhookUrl("");
      setWebhookSecret("");
      notifyActivityRecorded();
      await loadHermesState(true);
      toast.success("Webhook de eventos em tempo real registrado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao criar webhook");
    } finally {
      setCreatingWebhook(false);
    }
  };

  const handleToggleWebhook = async (webhookId: string, active: boolean) => {
    try {
      const res = await apiFetch("/api/meu-hermes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_webhook", webhookId, active }),
      });
      if (!res.ok) throw new Error("Erro ao alterar status do webhook");
      await loadHermesState(true);
      toast.success(active ? "Webhook ativado" : "Webhook pausado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao atualizar webhook");
    }
  };

  const handleDeleteWebhook = async (webhookId: string) => {
    try {
      const res = await apiFetch("/api/meu-hermes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_webhook", webhookId }),
      });
      if (!res.ok) throw new Error("Erro ao remover webhook");
      await loadHermesState(true);
      toast.success("Webhook removido");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao remover webhook");
    }
  };

  const handleTestWebhook = async (webhookId?: string) => {
    setTestingWebhookId(webhookId || "all");
    try {
      const res = await apiFetch("/api/meu-hermes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_webhook", webhookId }),
      });
      const out = (await res.json()) as { ok?: boolean; dispatched?: number; error?: string };
      if (!res.ok) throw new Error(out.error || "Falha no disparo de teste");
      await loadHermesState(true);
      toast.success(`Evento de teste enviado (${out.dispatched ?? 0} disparo(s))`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao testar webhook");
    } finally {
      setTestingWebhookId(null);
    }
  };

  const downloadTextBlob = (filename: string, content: string, mime = "text/plain;charset=utf-8") => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadVpsAsset = async (kind: "backup" | "install_sh" | "docker_compose") => {
    setExportingVps(true);
    try {
      const qs = newPlainToken ? `?hermesToken=${encodeURIComponent(newPlainToken)}` : "";
      const res = await apiFetch(`/api/vps-migration${qs}`);
      const out = (await res.json()) as {
        ok?: boolean;
        snapshot?: { totalKeys: number; entries: Record<string, string> };
        dockerComposeYaml?: string;
        installScriptSh?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(out.error || "Erro ao gerar pacote de migração VPS");

      if (kind === "backup" && out.snapshot) {
        const stamp = new Date().toISOString().slice(0, 10);
        downloadTextBlob(
          `postmulti-backup-${stamp}.json`,
          JSON.stringify(out.snapshot, null, 2),
          "application/json;charset=utf-8",
        );
        toast.success(`Backup exportado com ${out.snapshot.totalKeys} chave(s) do aplicativo`);
      } else if (kind === "install_sh" && out.installScriptSh) {
        downloadTextBlob("install-vps-postmulti-hermes.sh", out.installScriptSh, "text/x-shellscript;charset=utf-8");
        toast.success("Script install-vps-postmulti-hermes.sh baixado");
      } else if (kind === "docker_compose" && out.dockerComposeYaml) {
        downloadTextBlob("docker-compose.vps.yml", out.dockerComposeYaml, "text/yaml;charset=utf-8");
        toast.success("Arquivo docker-compose.vps.yml baixado");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao exportar arquivo para VPS");
    } finally {
      setExportingVps(false);
    }
  };

  const handleImportVpsBackup = async (file: File | null) => {
    if (!file) return;
    setImportingVps(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const res = await apiFetch("/api/vps-migration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const out = (await res.json()) as { ok?: boolean; restoredKeys?: number; error?: string };
      if (!res.ok) throw new Error(out.error || "Falha ao restaurar backup");
      notifyActivityRecorded();
      await loadHermesState(true);
      toast.success(`Backup restaurado com sucesso (${out.restoredKeys ?? 0} chaves importadas)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Arquivo de backup inválido");
    } finally {
      setImportingVps(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-border bg-accent/10 p-5 flex items-center gap-3">
        <Loader2 className="w-5 h-5 animate-spin text-primary" />
        <span className="text-xs text-muted-foreground">
          Carregando autenticação restrita e Webhooks em tempo real do Agente Hermes...
        </span>
      </div>
    );
  }

  const keys = data?.keys ?? [];
  const webhooks = data?.webhooks ?? [];
  const deliveries = data?.deliveries ?? [];
  const eventOptions = data?.eventOptions ?? [];
  const categories = data?.categories ?? [];

  return (
    <div className="space-y-5">
      {/* 1. Gerenciador de Chaves de API Restritas do Agente Hermes */}
      <div className="rounded-xl border border-border bg-accent/10 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/60 pb-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
              <h3 className="text-sm font-bold text-foreground">
                Autenticação &amp; Chaves de API Restritas do Agente Hermes
              </h3>
              <span className="text-[11px] font-mono text-muted-foreground">
                · {keys.length} {keys.length === 1 ? "chave ativa" : "chaves ativas"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Registre chaves dedicadas (<code className="font-mono">pmia_hermes_...</code>) com escopos granulares de leitura, escrita ou exclusão e restrição opcional por categoria de ferramenta.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void loadHermesState(false)}
            disabled={refreshing}
            className="gap-1.5 text-xs h-8 self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Sincronizar
          </Button>
        </div>

        {/* Alerta de exibição única da chave recém-criada */}
        {newPlainToken && (
          <div className="rounded-lg border border-primary/50 bg-primary/10 p-3.5 space-y-2.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-foreground">
                  Copie sua chave restrita do Agente Hermes agora (exibida apenas uma vez)
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Por segurança, apenas o hash SHA-256 desta chave fica salvo no servidor. Use no header <code className="font-mono">Authorization: Bearer</code> ou <code className="font-mono">X-Hermes-Token</code>.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono px-3 py-2 rounded bg-background/80 border border-border break-all text-foreground">
                {newPlainToken}
              </code>
              <Button
                size="sm"
                onClick={() => void handleCopy(newPlainToken, "new_hermes_token")}
                className="gap-1.5 text-xs h-8 shrink-0"
              >
                {copiedId === "new_hermes_token" ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copiada
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copiar Chave
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* Formulário para registrar nova chave restrita */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div className="space-y-2">
            <label className="text-xs font-medium text-foreground block">
              Nome / Identificação do Agente Hermes
            </label>
            <Input
              value={keyLabel}
              onChange={(e) => setKeyLabel(e.target.value)}
              placeholder="Ex.: Hermes Produção (Leitura + Publicação)"
              className="h-8 text-xs bg-background/60"
            />
            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-medium text-muted-foreground block">
                Escopos de Permissão Obrigatórios:
              </span>
              {SCOPE_DESCRIPTIONS.map((sc) => {
                const active = selectedScopes.includes(sc.id);
                return (
                  <label
                    key={sc.id}
                    className={`flex items-start gap-2 p-2 rounded border text-xs cursor-pointer transition ${
                      active
                        ? "border-primary/50 bg-primary/10 text-foreground"
                        : "border-border bg-background/40 text-muted-foreground"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleScope(sc.id)}
                      className="mt-0.5"
                    />
                    <span>
                      <strong className="font-mono text-[11px] block">{sc.label}</strong>
                      <span className="text-[11px] text-muted-foreground">{sc.desc}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 flex flex-col justify-between">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-foreground block">
                Restringir por Categoria (opcional — vazio libera todas as categorias do escopo)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => {
                  const selected = selectedCategories.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => toggleCategory(cat.id)}
                      className={`px-2 py-1 rounded text-[11px] font-mono transition border ${
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background/50 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground pt-1">
                {selectedCategories.length === 0
                  ? "Todas as categorias habilitadas para os escopos marcados."
                  : `${selectedCategories.length} categoria(s) selecionada(s).`}
              </p>
            </div>

            <div className="pt-2">
              <Button
                size="sm"
                onClick={() => void handleCreateScopedKey()}
                disabled={creatingKey}
                className="w-full gap-1.5 text-xs h-9"
              >
                {creatingKey ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                Registrar Chave Restrita do Agente Hermes
              </Button>
            </div>
          </div>
        </div>

        {/* Lista de chaves ativas */}
        {keys.length > 0 && (
          <div className="rounded-lg border border-border overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-accent/20 text-[11px] text-muted-foreground uppercase">
                  <th className="py-2 px-3 font-medium">Identificação &amp; Prefixo</th>
                  <th className="py-2 px-3 font-medium">Escopos Autorizados</th>
                  <th className="py-2 px-3 font-medium">Categorias</th>
                  <th className="py-2 px-3 font-medium">Criada / Último Uso</th>
                  <th className="py-2 px-3 font-medium text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {keys.map((k) => (
                  <tr key={k.id} className="hover:bg-accent/10">
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-1.5 font-medium text-foreground">
                        <KeyRound className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span>{k.name}</span>
                      </div>
                      <code className="text-[11px] font-mono text-muted-foreground">{k.prefixo}</code>
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex flex-wrap gap-1">
                        {k.scopes.map((sc) => (
                          <span
                            key={sc}
                            className="px-1.5 py-0.5 rounded bg-primary/15 text-primary font-mono text-[10px]"
                          >
                            {sc}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-[11px] text-muted-foreground">
                      {k.allowedCategories && k.allowedCategories.length > 0
                        ? k.allowedCategories.join(", ")
                        : "Todas"}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                      <div>{new Date(k.createdAt).toLocaleDateString("pt-BR")}</div>
                      <div>
                        {k.lastUsedAt
                          ? `Uso: ${new Date(k.lastUsedAt).toLocaleTimeString("pt-BR")}`
                          : "Pronta para uso"}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleRevokeKey(k.id, k.name)}
                        className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1" />
                        Revogar
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. Sistema de Webhooks de Eventos em Tempo Real para o Agente Hermes */}
      <div className="rounded-xl border border-border bg-accent/10 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/60 pb-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Webhook className="w-4 h-4 text-primary shrink-0" />
              <h3 className="text-sm font-bold text-foreground">
                Webhooks de Eventos em Tempo Real (Notificações Reativas para o Agente Hermes)
              </h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Notifica o Agente Hermes instantaneamente via HTTP POST assinado (<code className="font-mono">X-Hermes-Signature-256</code>) quando posts são criados, agendados ou falham.
            </p>
          </div>
          {webhooks.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleTestWebhook()}
              disabled={testingWebhookId !== null}
              className="gap-1.5 text-xs h-8 self-start"
            >
              {testingWebhookId === "all" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              Disparar Ping de Teste
            </Button>
          )}
        </div>

        {/* Formulário de novo Webhook */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground block">Nome do Webhook</label>
            <Input
              value={webhookName}
              onChange={(e) => setWebhookName(e.target.value)}
              placeholder="Ex.: Hermes Event Listener"
              className="h-8 text-xs bg-background/60"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground block">
              URL de Destino (HTTPS)
            </label>
            <Input
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://seu-hermes.dominio.com/webhooks/postmulti"
              className="h-8 text-xs bg-background/60 font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground block">
              Segredo HMAC-SHA256 (opcional, mín. 12 caracteres)
            </label>
            <Input
              type="password"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder="Gerado automaticamente se vazio"
              className="h-8 text-xs bg-background/60 font-mono"
            />
          </div>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-medium text-foreground block">
            Eventos que Disparam Notificação Imediata ao Agente Hermes:
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {eventOptions.map((ev) => {
              const checked = selectedEvents.includes(ev.id);
              return (
                <label
                  key={ev.id}
                  className={`flex items-start gap-2 p-2 rounded border text-xs cursor-pointer transition ${
                    checked
                      ? "border-primary/50 bg-primary/10 text-foreground"
                      : "border-border bg-background/40 text-muted-foreground"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleEvent(ev.id)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="font-mono text-[11px] block">{ev.label}</strong>
                    <span className="text-[10px] text-muted-foreground leading-tight block">
                      {ev.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            size="sm"
            onClick={() => void handleCreateWebhook()}
            disabled={creatingWebhook}
            className="gap-1.5 text-xs h-8"
          >
            {creatingWebhook ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Bell className="w-3.5 h-3.5" />
            )}
            Salvar Webhook de Eventos
          </Button>
        </div>

        {/* Lista de Webhooks Cadastrados */}
        {webhooks.length > 0 && (
          <div className="space-y-2 pt-2">
            <h4 className="text-xs font-semibold text-foreground">
              Endpoints de Webhook Registrados ({webhooks.length})
            </h4>
            <div className="space-y-2">
              {webhooks.map((wh) => (
                <div
                  key={wh.id}
                  className="rounded-lg border border-border bg-background/50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-foreground">{wh.name}</span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          wh.is_active
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {wh.is_active ? "ATIVO" : "PAUSADO"}
                      </span>
                      {wh.secret && (
                        <span className="text-[10px] font-mono text-muted-foreground">
                          HMAC: {wh.secret}
                        </span>
                      )}
                      {typeof wh.lastHttpCode === "number" && (
                        <span
                          className={`text-[10px] font-mono ${
                            wh.lastHttpCode >= 200 && wh.lastHttpCode < 300
                              ? "text-emerald-400"
                              : "text-destructive"
                          }`}
                        >
                          Último HTTP: {wh.lastHttpCode}
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-muted-foreground truncate">{wh.url}</p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {wh.events.map((ev) => (
                        <span
                          key={ev}
                          className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-accent/40 text-muted-foreground"
                        >
                          {ev}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleTestWebhook(wh.id)}
                      disabled={testingWebhookId === wh.id}
                      className="h-7 px-2.5 text-xs"
                    >
                      {testingWebhookId === wh.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        "Testar"
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleToggleWebhook(wh.id, !wh.is_active)}
                      className="h-7 px-2.5 text-xs"
                    >
                      {wh.is_active ? "Pausar" : "Ativar"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleDeleteWebhook(wh.id)}
                      className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Histórico de entregas de Webhook */}
        {deliveries.length > 0 && (
          <div className="space-y-2 pt-2">
            <h4 className="text-xs font-semibold text-foreground">
              Últimas Notificações Enviadas ao Agente Hermes ({deliveries.length})
            </h4>
            <div className="rounded-lg border border-border overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-accent/20 text-[11px] text-muted-foreground uppercase">
                    <th className="py-2 px-3 font-medium">Horário</th>
                    <th className="py-2 px-3 font-medium">Evento</th>
                    <th className="py-2 px-3 font-medium">Webhook</th>
                    <th className="py-2 px-3 font-medium">Latência</th>
                    <th className="py-2 px-3 font-medium text-right">Status HTTP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {deliveries.slice(0, 8).map((d) => (
                    <tr key={d.id} className="hover:bg-accent/10">
                      <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                        {new Date(d.timestamp).toLocaleTimeString("pt-BR")}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-foreground">{d.event}</td>
                      <td className="py-2 px-3 text-muted-foreground truncate max-w-[200px]">
                        {d.webhookName}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground">
                        {d.latencyMs} ms
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {d.ok ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-mono text-[11px]">
                            <CheckCircle2 className="w-3 h-3" />
                            {d.statusCode || 200} OK
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 text-destructive font-mono text-[11px]"
                            title={d.error}
                          >
                            <XCircle className="w-3 h-3" />
                            {d.statusCode || "ERRO"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* 3. Kit de Migração para VPS (Zero Cloudflare) & Agente Hermes 24/7 */}
      <div className="rounded-xl border border-border bg-accent/10 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/60 pb-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-400 shrink-0" />
              <h3 className="text-sm font-bold text-foreground">
                Migração Completa para VPS (Zero Cloudflare) &amp; Agente Hermes 24/7
              </h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Transfira todo o PostMulti IA para uma VPS própria sem depender de Cloudflare KV, R2 ou Workers pagos — mantendo todas as suas contas, sites WordPress, chaves de API e o Agente Hermes rodando 24h/7.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-lg border border-border bg-background/50 p-3.5 space-y-2.5">
            <p className="text-xs font-semibold text-foreground">
              Passo 1: Exportar / Restaurar Seus Dados (Sem Perder Nada)
            </p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Exporte todas as chaves de API, sites WordPress, contas conectadas, perfis, automações e chaves do Hermes num único arquivo JSON e restaure na sua VPS com 1 clique.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                size="sm"
                onClick={() => void handleDownloadVpsAsset("backup")}
                disabled={exportingVps}
                className="gap-1.5 text-xs h-8"
              >
                {exportingVps ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Exportar Backup Completo (.json)
              </Button>

              <label className="inline-flex items-center gap-1.5 px-3 h-8 rounded-md border border-border bg-card hover:bg-accent/30 text-xs font-medium text-foreground cursor-pointer transition">
                {importingVps ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>Restaurar Backup (.json)</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    void handleImportVpsBackup(file);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-background/50 p-3.5 space-y-2.5">
            <p className="text-xs font-semibold text-foreground">
              Passo 2: Baixar Instaladores Prontos 24/7 para a VPS
            </p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              O servidor nativo <code className="font-mono">scripts/vps-server.mjs</code> já está incluído no projeto e substitui o Cloudflare KV e R2 por armazenamento em disco local na sua VPS.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleDownloadVpsAsset("install_sh")}
                disabled={exportingVps}
                className="gap-1.5 text-xs h-8"
              >
                <Download className="w-3.5 h-3.5" />
                Baixar Script VPS 24/7 (`install-vps.sh`)
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleDownloadVpsAsset("docker_compose")}
                disabled={exportingVps}
                className="gap-1.5 text-xs h-8"
              >
                <Download className="w-3.5 h-3.5" />
                Baixar `docker-compose.vps.yml`
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
