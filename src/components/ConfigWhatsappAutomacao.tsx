// Painel do dono: automação de WhatsApp pela API oficial (Meta) — avisos para
// o dono, mensagens aos clientes e atendente com IA.
//
// As credenciais NÃO passam por aqui: são variáveis de ambiente do Cloudflare.
// A tela só mostra quais estão faltando (os nomes, nunca os valores).

import { useEffect, useState } from "react";
import { Bot, Copy, Loader2, Send, Webhook } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import { WHATSAPP_AUTOMACAO_PADRAO, type WhatsappAutomacao } from "../../cf-shared/whatsappConfig";

interface Estado {
  config: WhatsappAutomacao;
  credenciais: { faltaParaEnviar: string[]; faltaParaReceber: string[] };
  webhookUrl: string;
  base?: string;
}

const caixa = { background: "var(--bg-card)", border: "1px solid var(--border-subtle)", color: "var(--text-primary)" };
const campo = "w-full rounded-[var(--radius-md)] px-3 py-2 text-sm";

function Linha({ children }: { children: React.ReactNode }) {
  return <label className="block text-xs space-y-1" style={{ color: "var(--text-secondary)" }}>{children}</label>;
}

function Marcar({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-sm" style={{ color: "var(--text-secondary)" }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

export default function ConfigWhatsappAutomacao() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [config, setConfig] = useState<WhatsappAutomacao>(WHATSAPP_AUTOMACAO_PADRAO);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);

  useEffect(() => {
    apiFetch("/api/whatsapp-automacao")
      .then((r) => r.json())
      .then((dados: Estado & { error?: string }) => {
        if (dados.error) throw new Error(dados.error);
        setEstado(dados);
        setConfig(dados.config);
      })
      .catch(() => toast.error("Não foi possível ler a automação do WhatsApp"));
  }, []);

  const salvar = async () => {
    setSalvando(true);
    try {
      const r = await apiFetch("/api/whatsapp-automacao", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ config }),
      });
      const dados = await r.json();
      if (!r.ok) throw new Error(dados.error || "Não foi possível salvar");
      setConfig(dados.config);
      toast.success("Automação do WhatsApp salva");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar");
    } finally {
      setSalvando(false);
    }
  };

  const testar = async () => {
    setTestando(true);
    try {
      const r = await apiFetch("/api/whatsapp-automacao", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "teste" }),
      });
      const dados = await r.json();
      if (!r.ok) throw new Error(dados.error || "O teste falhou");
      toast.success("Aviso de teste enviado. Confira o seu WhatsApp.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "O teste falhou");
    } finally {
      setTestando(false);
    }
  };

  if (!estado) {
    return (
      <div className="rounded-[var(--radius-md)] px-4 py-3 flex items-center gap-2 text-sm" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", color: "var(--text-muted)" }}>
        <Loader2 className="w-4 h-4 animate-spin" /> Automação do WhatsApp…
      </div>
    );
  }

  const { faltaParaEnviar, faltaParaReceber } = estado.credenciais;
  const setAvisos = (patch: Partial<WhatsappAutomacao["avisosDono"]>) => setConfig({ ...config, avisosDono: { ...config.avisosDono, ...patch } });
  const setClientes = (patch: Partial<WhatsappAutomacao["clientes"]>) => setConfig({ ...config, clientes: { ...config.clientes, ...patch } });
  const setAtendente = (patch: Partial<WhatsappAutomacao["atendente"]>) => setConfig({ ...config, atendente: { ...config.atendente, ...patch } });

  return (
    <details className="rounded-[var(--radius-md)] px-4 py-3 space-y-4" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)" }}>
      <summary className="cursor-pointer flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
        <Bot className="w-4 h-4" style={{ color: "#25D366" }} /> Automação do WhatsApp (API oficial da Meta)
      </summary>

      {/* Credenciais */}
      <div className="rounded-[var(--radius-md)] px-3 py-2 text-xs space-y-1" style={caixa}>
        {faltaParaEnviar.length === 0
          ? <p style={{ color: "#16a34a" }}>✓ Envio configurado no Cloudflare.</p>
          : <p style={{ color: "#b45309" }}>Para enviar, defina no Cloudflare (Settings → Variables and Secrets): <strong>{faltaParaEnviar.join(", ")}</strong>.</p>}
        {faltaParaReceber.length === 0
          ? <p style={{ color: "#16a34a" }}>✓ Webhook configurado (atendente pode receber mensagens).</p>
          : <p style={{ color: "#b45309" }}>Para o atendente receber mensagens, defina também: <strong>{faltaParaReceber.join(", ")}</strong>.</p>}
        <div className="flex items-center gap-2 pt-1" style={{ color: "var(--text-secondary)" }}>
          <Webhook className="w-3 h-3" /> URL do webhook na Meta: <code className="break-all">{estado.webhookUrl}</code>
          <button title="Copiar" onClick={() => { void navigator.clipboard?.writeText(estado.webhookUrl); toast.success("URL copiada"); }}><Copy className="w-3 h-3" /></button>
        </div>
      </div>

      {/* Fase 2 */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Avisos para você</h3>
        <Marcar checked={config.avisosDono.ativo} onChange={(ativo) => setAvisos({ ativo })}>Receber avisos no meu WhatsApp</Marcar>
        <div className="grid gap-2 sm:grid-cols-3">
          <Linha><span>Meu número (DDI + DDD)</span>
            <input className={campo} style={caixa} inputMode="tel" placeholder="55 11 99999-8888" value={config.donoNumero} onChange={(e) => setConfig({ ...config, donoNumero: e.target.value })} /></Linha>
          <Linha><span>Modelo de aviso — {"{{1}}"} = texto</span>
            <input className={campo} style={caixa} placeholder="aviso_dono" value={config.avisosDono.template} onChange={(e) => setAvisos({ template: e.target.value })} /></Linha>
          <Linha><span>Idioma dos modelos</span>
            <input className={campo} style={caixa} placeholder="pt_BR" value={config.idioma} onChange={(e) => setConfig({ ...config, idioma: e.target.value })} /></Linha>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <Marcar checked={config.avisosDono.cadastro} onChange={(cadastro) => setAvisos({ cadastro })}>Novo cadastro</Marcar>
          <Marcar checked={config.avisosDono.pagamento} onChange={(pagamento) => setAvisos({ pagamento })}>Pagamento confirmado</Marcar>
          <Marcar checked={config.avisosDono.vencimento} onChange={(vencimento) => setAvisos({ vencimento })}>Plano vencendo</Marcar>
          <Marcar checked={config.avisosDono.atendimentoHumano} onChange={(atendimentoHumano) => setAvisos({ atendimentoHumano })}>Cliente pediu atendente</Marcar>
        </div>
      </section>

      {/* Fase 3 */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Mensagens para os clientes</h3>
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>Só para quem informou o WhatsApp e aceitou receber. Deixe um modelo em branco para desligar aquela mensagem.</p>
        <Marcar checked={config.clientes.ativo} onChange={(ativo) => setClientes({ ativo })}>Enviar mensagens aos clientes</Marcar>
        <div className="grid gap-2 sm:grid-cols-3">
          <Linha><span>Boas-vindas — {"{{1}}"} nome</span>
            <input className={campo} style={caixa} placeholder="boas_vindas" value={config.clientes.boasVindas} onChange={(e) => setClientes({ boasVindas: e.target.value })} /></Linha>
          <Linha><span>Pagamento — {"{{1}}"} nome, {"{{2}}"} plano, {"{{3}}"} válido até</span>
            <input className={campo} style={caixa} placeholder="pagamento_confirmado" value={config.clientes.pagamento} onChange={(e) => setClientes({ pagamento: e.target.value })} /></Linha>
          <Linha><span>Vencimento — {"{{1}}"} nome, {"{{2}}"} dias, {"{{3}}"} data</span>
            <input className={campo} style={caixa} placeholder="vencimento_proximo" value={config.clientes.vencimento} onChange={(e) => setClientes({ vencimento: e.target.value })} /></Linha>
        </div>
      </section>

      {/* Fase 4 */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Atendente automático com IA</h3>
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          Responde quem escreve para o número da empresa, usando a sua chave OpenRouter/OpenAI de Configurações. Quem digitar ATENDENTE passa para você por 24 h; SAIR para de receber mensagens.
        </p>
        <Marcar checked={config.atendente.ativo} onChange={(ativo) => setAtendente({ ativo })}>Ligar o atendente</Marcar>
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          Ele já conhece o aplicativo por uma base montada automaticamente: planos, preços e limites (do checkout), o que cada plano libera, os recursos e onde ficam no menu, os primeiros passos, o MCP e todas as perguntas do FAQ. Mudou preço ou FAQ, ele já responde com o novo.
        </p>
        {estado.base && (
          <details className="rounded-[var(--radius-md)] px-3 py-2" style={caixa}>
            <summary className="cursor-pointer text-xs">Ver tudo o que o atendente sabe ({Math.round(estado.base.length / 100) / 10} mil caracteres)</summary>
            <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap text-xs" style={{ color: "var(--text-secondary)" }}>{estado.base}</pre>
          </details>
        )}
        <Linha><span>Informações extras suas (promoções, horário de atendimento, regras) — valem por cima da base</span>
          <textarea className={campo} style={caixa} rows={4} maxLength={6000} placeholder="Ex.: Em outubro, 20% de desconto no plano anual com o cupom OUT20. Atendimento humano de seg a sex, 9h às 18h."
            value={config.atendente.instrucoes} onChange={(e) => setAtendente({ instrucoes: e.target.value })} /></Linha>
        <Linha><span>Máximo de respostas de IA por dia</span>
          <input className={campo} style={{ ...caixa, maxWidth: 160 }} type="number" min={1} max={2000} value={config.atendente.limiteDiario} onChange={(e) => setAtendente({ limiteDiario: Number(e.target.value) })} /></Linha>
      </section>

      <div className="flex flex-wrap gap-2">
        <button disabled={salvando} onClick={salvar}
          className="flex items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" style={{ background: "#25D366" }}>
          {salvando && <Loader2 className="w-3 h-3 animate-spin" />} Salvar
        </button>
        <button disabled={testando || faltaParaEnviar.length > 0} onClick={testar}
          className="flex items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-xs disabled:opacity-50" style={caixa}>
          {testando ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />} Enviar aviso de teste
        </button>
      </div>
    </details>
  );
}
