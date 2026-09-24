// Painel do dono: o número do botão "Falar no WhatsApp" da landing page e do
// checkout.

import { useEffect, useState } from "react";
import { Loader2, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import { EVENTO_WHATSAPP_ATUALIZADO, WHATSAPP_CONTATO_PADRAO, linkDoWhatsapp, type WhatsappContato } from "../../cf-shared/whatsappContato";

export default function ConfigWhatsappContato() {
  const [contato, setContato] = useState<WhatsappContato>(WHATSAPP_CONTATO_PADRAO);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    apiFetch("/api/whatsapp-contato")
      .then((resposta) => resposta.json())
      .then((dados: { contato?: WhatsappContato }) => { if (dados.contato) setContato({ ...WHATSAPP_CONTATO_PADRAO, ...dados.contato }); })
      .catch(() => toast.error("Não foi possível ler o WhatsApp de atendimento"))
      .finally(() => setCarregando(false));
  }, []);

  const salvar = async () => {
    setSalvando(true);
    try {
      const resposta = await apiFetch("/api/whatsapp-contato", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(contato),
      });
      const dados = await resposta.json();
      if (!resposta.ok) throw new Error(dados.error || "Não foi possível salvar");
      setContato(dados.contato);
      window.dispatchEvent(new Event(EVENTO_WHATSAPP_ATUALIZADO));
      toast.success(dados.contato.ativo ? "Botão do WhatsApp ligado" : "Botão do WhatsApp desligado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar");
    } finally {
      setSalvando(false);
    }
  };

  const estilo = { background: "var(--bg-card)", border: "1px solid var(--border-subtle)", color: "var(--text-primary)" };
  return (
    <div className="rounded-[var(--radius-md)] px-4 py-3 space-y-3" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)" }}>
      <div className="flex items-center gap-2">
        <MessageCircle className="w-4 h-4" style={{ color: "#25D366" }} />
        <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>WhatsApp de atendimento</h2>
        {carregando && <Loader2 className="w-4 h-4 animate-spin" />}
      </div>
      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
        Mostra o botão verde "Falar no WhatsApp" na página inicial e em todas as telas do aplicativo (inclusive planos e checkout). Abre uma conversa com o seu número, sem custo e sem API.
      </p>
      {!carregando && !contato.ativo && (
        <p className="text-xs rounded-[var(--radius-md)] px-3 py-2" style={{ background: "rgba(245, 158, 11, 0.12)", color: "#b45309" }}>
          O botão está <strong>desligado</strong>: marque "Mostrar o botão" e clique em Salvar para ele aparecer no site.
        </p>
      )}
      <label className="flex items-center gap-2 text-sm" style={{ color: "var(--text-secondary)" }}>
        <input type="checkbox" checked={contato.ativo} onChange={(e) => setContato({ ...contato, ativo: e.target.checked })} />
        Mostrar o botão
      </label>
      <label className="block text-xs space-y-1" style={{ color: "var(--text-secondary)" }}>
        <span>Seu número com DDI e DDD</span>
        <input className="w-full rounded-[var(--radius-md)] px-3 py-2 text-sm" style={estilo} inputMode="tel"
          placeholder="55 11 99999-8888" value={contato.numero} onChange={(e) => setContato({ ...contato, numero: e.target.value })} />
      </label>
      <label className="block text-xs space-y-1" style={{ color: "var(--text-secondary)" }}>
        <span>Mensagem que já vem escrita</span>
        <textarea className="w-full rounded-[var(--radius-md)] px-3 py-2 text-sm" style={estilo} rows={2} maxLength={500}
          value={contato.mensagem} onChange={(e) => setContato({ ...contato, mensagem: e.target.value })} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={salvando || carregando} onClick={salvar}
          className="flex items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
          style={{ background: "#25D366" }}>
          {salvando && <Loader2 className="w-3 h-3 animate-spin" />} Salvar
        </button>
        {/^\d{12,15}$/.test(contato.numero) && (
          <a className="text-xs underline" style={{ color: "var(--accent-primary)" }} href={linkDoWhatsapp(contato, "teste")} target="_blank" rel="noopener noreferrer">
            Testar o link
          </a>
        )}
      </div>
    </div>
  );
}
