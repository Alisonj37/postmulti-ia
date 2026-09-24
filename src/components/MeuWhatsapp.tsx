// O WhatsApp do cliente e o aceite de mensagens automáticas (boas-vindas,
// pagamento, vencimento). Só aparece para conta de cliente — o dono configura
// o próprio número no painel de clientes.

import { useEffect, useState } from "react";
import { Loader2, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { useContaContext } from "@/contexts/ContaContext";
import { salvarMeuWhatsapp } from "@/lib/contasClient";

export default function MeuWhatsapp() {
  const { conta, dono, recarregar } = useContaContext();
  const [numero, setNumero] = useState("");
  const [aceita, setAceita] = useState(false);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setNumero(conta?.whatsapp || "");
    setAceita(Boolean(conta?.whatsappOptIn));
  }, [conta?.whatsapp, conta?.whatsappOptIn]);

  if (!conta || dono) return null;

  const salvar = async () => {
    setSalvando(true);
    try {
      const atualizada = await salvarMeuWhatsapp(numero, aceita);
      setNumero(atualizada.whatsapp || "");
      setAceita(Boolean(atualizada.whatsappOptIn));
      await recarregar();
      toast.success(atualizada.whatsappOptIn ? "Pronto: você vai receber os avisos no WhatsApp." : "WhatsApp salvo, sem mensagens automáticas.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="rounded-lg border p-4 space-y-3">
      <div className="flex items-center gap-2">
        <MessageCircle className="w-4 h-4" style={{ color: "#25D366" }} />
        <h2 className="font-semibold text-foreground">Avisos no WhatsApp</h2>
      </div>
      <p className="text-sm text-muted-foreground">Receba boas-vindas, confirmação de pagamento e o aviso antes do plano vencer.</p>
      <input className="w-full rounded-md border bg-background px-3 py-2 text-sm" inputMode="tel" placeholder="55 11 99999-8888"
        value={numero} onChange={(e) => setNumero(e.target.value)} />
      <label className="flex items-start gap-2 text-sm text-muted-foreground">
        <input type="checkbox" className="mt-1" checked={aceita} disabled={!numero.trim()} onChange={(e) => setAceita(e.target.checked)} />
        <span>Aceito receber estes avisos no WhatsApp. Posso sair a qualquer momento respondendo SAIR.</span>
      </label>
      <button disabled={salvando} onClick={salvar}
        className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ background: "#25D366" }}>
        {salvando && <Loader2 className="w-4 h-4 animate-spin" />} Salvar
      </button>
    </div>
  );
}
