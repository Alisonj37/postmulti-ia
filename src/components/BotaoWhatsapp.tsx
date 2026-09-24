// Botão flutuante "Falar no WhatsApp" — landing page e checkout.
//
// Some sozinho quando o dono não ligou o botão ou não há número: melhor nenhum
// botão do que um que abre conversa com ninguém.

import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { linkDoWhatsapp, type WhatsappContato } from "../../cf-shared/whatsappContato";

export default function BotaoWhatsapp({ origem }: { origem?: string }) {
  const [contato, setContato] = useState<WhatsappContato | null>(null);

  useEffect(() => {
    let vivo = true;
    fetch("/api/whatsapp-contato")
      .then((resposta) => (resposta.ok ? resposta.json() : null))
      .then((dados: { contato?: WhatsappContato } | null) => {
        if (vivo && dados?.contato?.ativo && dados.contato.numero) setContato(dados.contato);
      })
      .catch(() => {});
    return () => { vivo = false; };
  }, []);

  if (!contato) return null;
  return (
    <a
      href={linkDoWhatsapp(contato, origem)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Falar no WhatsApp"
      className="fixed z-50 bottom-5 right-5 inline-flex items-center gap-2 rounded-full px-4 py-3 font-semibold text-white shadow-lg transition hover:opacity-90"
      style={{ background: "#25D366" }}
    >
      <MessageCircle className="w-5 h-5" />
      <span className="hidden sm:inline">Falar no WhatsApp</span>
    </a>
  );
}
