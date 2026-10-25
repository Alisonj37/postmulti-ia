// Conectar o Google Search Console e ler o desempenho sem sair do Content Studio.
//
// O retorno do consentimento cai na PRÓPRIA URL desta página (?code=...), como
// no Login com Facebook da tela Meta Business. O `state` vai e volta pelo
// sessionStorage: conferi-lo é o que impede alguém de forjar esse retorno.

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Link2, Loader2, LineChart, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiFetch } from "@/lib/apiClient";

const STATE_KEY = "search_console_oauth_state";

/** O Google consolida com atraso; a janela já vem recuada, e o usuário escolhe o tamanho. */
const WINDOWS = [
  { value: "7", label: "7 dias" },
  { value: "28", label: "28 dias" },
  { value: "90", label: "90 dias" },
];

const GROUPS = [
  { value: "none", label: "Total do período", dimensions: [] as string[] },
  { value: "date", label: "Por data", dimensions: ["date"] },
  { value: "query", label: "Por busca", dimensions: ["query"] },
  { value: "page", label: "Por página", dimensions: ["page"] },
  { value: "device", label: "Por dispositivo", dimensions: ["device"] },
  { value: "country", label: "Por país", dimensions: ["country"] },
];

interface ConnectedProperty {
  id: string;
  siteUrl: string;
  label: string;
  connectedAt: string;
}

interface AnalyticsRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

interface Performance {
  siteUrl: string;
  startDate: string;
  endDate: string;
  totals: { clicks: number; impressions: number; ctr: number };
  rows: AnalyticsRow[];
}

async function call<T>(path: string, payload: Record<string, unknown>): Promise<T> {
  const response = await apiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `Erro ${response.status}`);
  return data as T;
}

const percent = (value: number) => `${(value * 100).toFixed(2)}%`;

export function SearchConsolePanel() {
  const [properties, setProperties] = useState<ConnectedProperty[]>([]);
  const [siteUrl, setSiteUrl] = useState("");
  const [windowDays, setWindowDays] = useState("28");
  const [group, setGroup] = useState("none");
  const [performance, setPerformance] = useState<Performance | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Escolha das propriedades, entre o consentimento e o salvamento.
  const [picker, setPicker] = useState<{ siteUrl: string; permissionLevel: string }[] | null>(null);
  const [pickerSession, setPickerSession] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const redirectUri = `${window.location.origin}/estudio`;

  const loadProperties = useCallback(async () => {
    try {
      const data = await call<{ accounts: ConnectedProperty[] }>("/api/search-console", { action: "list" });
      setProperties(data.accounts);
      setSiteUrl((current) =>
        data.accounts.some((account) => account.siteUrl === current)
          ? current
          : data.accounts[0]?.siteUrl || "",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao listar propriedades.");
    }
  }, []);

  useEffect(() => { void loadProperties(); }, [loadProperties]);

  // Volta do consentimento do Google: ?code=...&state=... nesta mesma página.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const erro = params.get("error");
    if (!code && !erro) return;

    const esperado = sessionStorage.getItem(STATE_KEY);
    sessionStorage.removeItem(STATE_KEY);
    window.history.replaceState({}, "", redirectUri);

    if (erro) {
      toast.error(`O Google recusou a autorização: ${params.get("error_description") || erro}`, { duration: 12000 });
      return;
    }
    // Sem esse `state` guardado o retorno não veio de um "Conectar" desta aba.
    if (!esperado || state !== esperado) {
      toast.error("O retorno do Google não confere com esta sessão — clique em Conectar de novo.", { duration: 12000 });
      return;
    }

    setBusy("exchange");
    call<{ sessionKey: string; properties: { siteUrl: string; permissionLevel: string }[] }>(
      "/api/searchconsole-oauth",
      { action: "exchange", code, redirectUri },
    )
      .then((data) => {
        setPicker(data.properties);
        setPickerSession(data.sessionKey);
        setPicked(new Set(data.properties.map((item) => item.siteUrl)));
      })
      .catch((error) => toast.error(error instanceof Error ? error.message : "Falha ao conectar.", { duration: 12000 }))
      .finally(() => setBusy(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async () => {
    setBusy("connect");
    try {
      const { url, state } = await call<{ url: string; state: string }>("/api/searchconsole-oauth", {
        action: "start",
        redirectUri,
      });
      sessionStorage.setItem(STATE_KEY, state);
      window.location.href = url;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao iniciar a conexão.", { duration: 12000 });
      setBusy(null);
    }
  };

  const savePicked = async () => {
    if (picked.size === 0) return toast.error("Escolha ao menos uma propriedade.");
    setBusy("save");
    try {
      const data = await call<{ saved: number }>("/api/searchconsole-oauth", {
        action: "save",
        sessionKey: pickerSession,
        selections: [...picked].map((value) => ({ siteUrl: value })),
      });
      toast.success(`${data.saved} propriedade(s) conectada(s).`);
      setPicker(null);
      setPickerSession("");
      setPicked(new Set());
      await loadProperties();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao salvar.");
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async (id: string) => {
    setBusy(id);
    try {
      await call("/api/search-console", { action: "disconnect", id });
      toast.success("Propriedade desconectada.");
      setPerformance(null);
      await loadProperties();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao desconectar.");
    } finally {
      setBusy(null);
    }
  };

  const loadPerformance = async () => {
    if (!siteUrl) return toast.error("Escolha a propriedade.");
    setBusy("performance");
    try {
      const dimensions = GROUPS.find((item) => item.value === group)?.dimensions || [];
      setPerformance(
        await call<Performance>("/api/search-console", {
          action: "performance",
          siteUrl,
          days: Number(windowDays),
          dimensions,
        }),
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao consultar o Search Console.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Search className="w-4 h-4 text-primary" /> Google Search Console
        </h3>
        <p className="text-xs text-muted-foreground mt-1">
          O dado do próprio Google: se a página está indexada, se aparece e se recebe clique. O IndexNow avisa Bing e
          Yandex, mas o Google não participa daquele protocolo — é aqui que ele responde.
        </p>
      </div>

      {picker ? (
        <div className="rounded-lg border border-primary/40 p-3 space-y-2">
          <p className="text-xs font-medium">Escolha o que conectar ({picker.length} disponíveis)</p>
          <p className="text-[11px] text-muted-foreground">
            As de domínio (<code>sc-domain:</code>) cobrem todos os subdomínios de uma vez.
          </p>
          <div className="max-h-60 overflow-y-auto space-y-1">
            {picker.map((item) => (
              <label key={item.siteUrl} className="flex items-center gap-2 text-xs rounded border border-border p-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={picked.has(item.siteUrl)}
                  onChange={() => setPicked((prev) => {
                    const next = new Set(prev);
                    if (next.has(item.siteUrl)) next.delete(item.siteUrl); else next.add(item.siteUrl);
                    return next;
                  })}
                />
                <span className="flex-1 break-all">{item.siteUrl}</span>
                <span className="text-muted-foreground">{item.permissionLevel}</span>
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void savePicked()} disabled={busy !== null}>
              {busy === "save" ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Link2 className="w-4 h-4 mr-1.5" />}
              Conectar selecionadas
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPicker(null)} disabled={busy !== null}>Cancelar</Button>
          </div>
        </div>
      ) : (
        <Button size="sm" onClick={() => void connect()} disabled={busy !== null}>
          {busy === "connect" || busy === "exchange"
            ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
            : <Link2 className="w-4 h-4 mr-1.5" />}
          Conectar conta Google
        </Button>
      )}

      {properties.length > 0 && (
        <div className="space-y-1">
          {properties.map((property) => (
            <div key={property.id} className="flex items-center gap-2 text-xs rounded border border-border p-2">
              <span className="flex-1 break-all">{property.siteUrl}</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void disconnect(property.id)}
                disabled={busy !== null}
                aria-label={`Desconectar ${property.siteUrl}`}
              >
                {busy === property.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              </Button>
            </div>
          ))}
        </div>
      )}

      {properties.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto_auto] gap-2 items-end border-t border-border pt-3">
          <div>
            <Label className="text-xs">Propriedade</Label>
            <Select value={siteUrl} onValueChange={(value) => { setSiteUrl(value); setPerformance(null); }}>
              <SelectTrigger><SelectValue placeholder="Escolha" /></SelectTrigger>
              <SelectContent>
                {properties.map((property) => (
                  <SelectItem key={property.id} value={property.siteUrl}>{property.siteUrl}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Período</Label>
            <Select value={windowDays} onValueChange={setWindowDays}>
              <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
              <SelectContent>
                {WINDOWS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Agrupar</Label>
            <Select value={group} onValueChange={setGroup}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                {GROUPS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button size="sm" onClick={() => void loadPerformance()} disabled={busy !== null || !siteUrl}>
            {busy === "performance"
              ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
              : <BarChart3 className="w-4 h-4 mr-1.5" />}
            Consultar
          </Button>
        </div>
      )}

      {performance && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Cliques", value: performance.totals.clicks.toLocaleString("pt-BR") },
              { label: "Impressões", value: performance.totals.impressions.toLocaleString("pt-BR") },
              { label: "CTR", value: percent(performance.totals.ctr) },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-border p-3">
                <p className="text-[11px] text-muted-foreground">{item.label}</p>
                <p className="text-lg font-semibold">{item.value}</p>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
            <LineChart className="w-3 h-3" />
            {performance.startDate} a {performance.endDate} — o Google consolida com alguns dias de atraso, então a
            janela termina antes de hoje.
          </p>

          {performance.rows.length > 0 && (
            <div className="max-h-96 overflow-auto rounded-lg border border-border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 sticky top-0">
                  <tr>
                    <th className="text-left p-2 font-medium">{GROUPS.find((item) => item.value === group)?.label}</th>
                    <th className="text-right p-2 font-medium">Cliques</th>
                    <th className="text-right p-2 font-medium">Impressões</th>
                    <th className="text-right p-2 font-medium">CTR</th>
                    <th className="text-right p-2 font-medium">Posição</th>
                  </tr>
                </thead>
                <tbody>
                  {performance.rows.map((row, index) => (
                    <tr key={row.keys.join("|") || index} className="border-t border-border">
                      <td className="p-2 break-all">{row.keys.join(" · ") || "Total"}</td>
                      <td className="p-2 text-right">{row.clicks.toLocaleString("pt-BR")}</td>
                      <td className="p-2 text-right">{row.impressions.toLocaleString("pt-BR")}</td>
                      <td className="p-2 text-right">{percent(row.ctr)}</td>
                      <td className="p-2 text-right">{row.position.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
