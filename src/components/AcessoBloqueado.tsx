// A tela de quem entrou mas ainda não pode usar.
//
// Ela existe porque o servidor responde 403 com o MOTIVO, e não um erro seco.
// A pessoa precisa sair daqui sabendo três coisas: o que aconteceu, o que fazer
// e como falar com alguém. Uma tela de bloqueio sem saída é o que transforma
// cliente em ex-cliente.

import { Clock, CalendarX, Ban, LogOut, RefreshCw } from "lucide-react";
import { useState } from "react";
import { emData, type Veredicto } from "@/lib/contasClient";

interface Props {
  veredito: Veredicto;
  nome?: string;
  expiraEm?: number;
  aoRecarregar: () => Promise<void> | void;
  aoSair: () => void;
}

const APARENCIA = {
  "aguardando-liberacao": {
    Icone: Clock,
    titulo: "Sua conta está quase pronta",
    cor: "var(--accent-primary)",
    ajuda: "Assim que o pagamento do plano for confirmado, o acesso é liberado e tudo aparece aqui.",
  },
  vencida: {
    Icone: CalendarX,
    titulo: "Seu plano venceu",
    cor: "#f59e0b",
    ajuda: "Seus dados continuam guardados. Renovando, tudo volta exatamente como estava.",
  },
  suspensa: {
    Icone: Ban,
    titulo: "Conta suspensa",
    cor: "#ef4444",
    ajuda: "Fale com o suporte para entender e resolver.",
  },
  ativa: {
    Icone: Clock,
    titulo: "Acesso indisponível",
    cor: "var(--accent-primary)",
    ajuda: "",
  },
} as const;

export default function AcessoBloqueado({ veredito, nome, expiraEm, aoRecarregar, aoSair }: Props) {
  const [conferindo, setConferindo] = useState(false);
  const { Icone, titulo, cor, ajuda } = APARENCIA[veredito.motivo] || APARENCIA.ativa;

  const conferir = async () => {
    setConferindo(true);
    try {
      await aoRecarregar();
    } finally {
      setConferindo(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: "var(--bg-base)" }}>
      <div className="absolute inset-0 pointer-events-none" style={{ background: "var(--gradient-glow)" }} />
      <div
        className="relative w-full max-w-md rounded-[var(--radius-lg)] p-6 space-y-5 text-center"
        style={{
          background: "var(--gradient-card)",
          border: "1px solid var(--border-subtle)",
          boxShadow: "0 10px 40px rgba(0,0,0,0.4)",
        }}
      >
        <div className="flex flex-col items-center gap-3">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center"
            style={{ background: "var(--bg-elevated)", border: `1px solid ${cor}` }}
          >
            <Icone className="w-7 h-7" style={{ color: cor }} />
          </div>
          <h1 className="text-xl font-bold" style={{ color: "var(--text-primary)" }}>
            {titulo}
          </h1>
        </div>

        {nome && (
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            Olá, {nome}.
          </p>
        )}

        <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          {veredito.texto}
        </p>

        {ajuda && (
          <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
            {ajuda}
          </p>
        )}

        {veredito.motivo === "vencida" && expiraEm && (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Venceu em {emData(expiraEm)}.
          </p>
        )}

        <div className="flex gap-2 pt-1">
          {/* Depois que o dono libera, nada avisa a tela: é este botão que
              evita a pessoa ter de descobrir sozinha que precisa recarregar. */}
          <button
            onClick={conferir}
            disabled={conferindo}
            className="flex-1 flex items-center justify-center gap-2 rounded-[var(--radius-md)] py-2.5 text-sm font-medium disabled:opacity-60"
            style={{ background: "var(--gradient-accent)", color: "#fff" }}
          >
            <RefreshCw className={`w-4 h-4 ${conferindo ? "animate-spin" : ""}`} />
            {conferindo ? "Conferindo..." : "Já paguei, conferir"}
          </button>
          <button
            onClick={aoSair}
            className="flex items-center justify-center gap-2 rounded-[var(--radius-md)] px-4 py-2.5 text-sm"
            style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
          >
            <LogOut className="w-4 h-4" />
            Sair
          </button>
        </div>
      </div>
    </div>
  );
}
