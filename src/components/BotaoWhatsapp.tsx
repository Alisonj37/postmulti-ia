// Botão flutuante "Falar no WhatsApp" — landing page e checkout.
//
// Some sozinho quando o dono não ligou o botão ou não há número: melhor nenhum
// botão do que um que abre conversa com ninguém.

import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { EVENTO_WHATSAPP_ATUALIZADO, linkDoWhatsapp, type WhatsappContato } from "../../cf-shared/whatsappContato";

/**
 * `acimaDoChat`: dentro do aplicativo o canto já tem o chat do Max
 * (MaxFloatingChat, bottom-6 right-6); o botão sobe para não cobri-lo.
 */
export default function BotaoWhatsapp({ origem, acimaDoChat = false }: { origem?: string; acimaDoChat?: boolean }) {
  const [contato, setContato] = useState<WhatsappContato | null>(null);

  useEffect(() => {
    let vivo = true;
    const carregar = () => {
      fetch("/api/whatsapp-contato")
        .then((resposta) => (resposta.ok ? resposta.json() : null))
        .then((dados: { contato?: WhatsappContato } | null) => {
          if (!vivo) return;
          setContato(dados?.contato?.ativo && dados.contato.numero ? dados.contato : null);
        })
        .catch(() => {});
    };
    carregar();
    // O painel do dono avisa quando salva: o botão aparece/some sem recarregar.
    window.addEventListener(EVENTO_WHATSAPP_ATUALIZADO, carregar);
    return () => { vivo = false; window.removeEventListener(EVENTO_WHATSAPP_ATUALIZADO, carregar); };
  }, []);

  if (!contato) return null;
  return (
    <a
      href={linkDoWhatsapp(contato, origem)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Falar no WhatsApp"
      className={`fixed z-40 ${acimaDoChat ? "bottom-24 right-6" : "bottom-5 right-5"} inline-flex items-center gap-2 rounded-full px-4 py-3 font-semibold text-white shadow-lg transition hover:opacity-90`}
      style={{ background: "#25D366" }}
    >
      <MessageCircle className="w-5 h-5" />
      <span className="hidden sm:inline">Falar no WhatsApp</span>
    </a>
  );
}
