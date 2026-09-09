// A tela de quem entrou mas ainda não pode usar.
//
// Ela existe porque o servidor responde 403 com o MOTIVO, e não um erro seco.
// A pessoa precisa sair daqui sabendo três coisas: o que aconteceu, o que fazer
// e como falar com alguém. Uma tela de bloqueio sem saída é o que transforma
// cliente em ex-cliente.

import { Clock, CalendarX, Ban, LogOut, RefreshCw, CreditCard } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type Veredicto } from "@/lib/contasClient";
import { useIdioma } from "@/contexts/IdiomaContext";
import SeletorDeIdioma from "@/components/SeletorDeIdioma";
import type { ChaveDeTexto } from "@/lib/i18n";
import { CAMINHO_DOS_PLANOS } from "../../cf-shared/pagamento";

interface Props {
  veredito: Veredicto;
  nome?: string;
  expiraEm?: number;
  aoRecarregar: () => Promise<void> | void;
  aoSair: () => void;
}

// Cada motivo tem ícone, cor e as CHAVES do que escrever — não o texto pronto.
// O texto sai do dicionário na hora de desenhar, porque esta é a primeira tela
// que um cliente novo vê e ele pode não ler português.
const APARENCIA: Record<
  Veredicto["motivo"],
  { Icone: typeof Clock; cor: string; titulo: ChaveDeTexto; texto: ChaveDeTexto; ajuda: ChaveDeTexto | null }
> = {
  "aguardando-liberacao": {
    Icone: Clock,
    cor: "var(--accent-primary)",
    titulo: "bloqueio.aguardando.titulo",
    texto: "bloqueio.aguardando.texto",
    ajuda: "bloqueio.aguardando.ajuda",
  },
  vencida: {
    Icone: CalendarX,
    cor: "#f59e0b",
    titulo: "bloqueio.vencida.titulo",
    texto: "bloqueio.vencida.texto",
    ajuda: "bloqueio.vencida.ajuda",
  },
  suspensa: {
    Icone: Ban,
    cor: "#ef4444",
    titulo: "bloqueio.suspensa.titulo",
    texto: "bloqueio.suspensa.texto",
    ajuda: "bloqueio.suspensa.ajuda",
  },
  ativa: {
    Icone: Clock,
    cor: "var(--accent-primary)",
    titulo: "bloqueio.indisponivel.titulo",
    texto: "bloqueio.indisponivel.titulo",
    ajuda: null,
  },
};

export default function AcessoBloqueado({ veredito, nome, expiraEm, aoRecarregar, aoSair }: Props) {
  const [conferindo, setConferindo] = useState(false);
  const { t, data } = useIdioma();
  const { Icone, titulo, cor, texto, ajuda } = APARENCIA[veredito.motivo] || APARENCIA.ativa;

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
            {t(titulo)}
          </h1>
        </div>

        {nome && (
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            {t("bloqueio.ola", { nome })}
          </p>
        )}

        <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          {t(texto)}
        </p>

        {/* A nota do dono, quando existe, aparece COMO ELE ESCREVEU e destacada
            do resto: é a única frase desta tela que não é do aplicativo. */}
        {veredito.observacao && (
          <p
            className="text-sm leading-relaxed rounded-[var(--radius-md)] px-3 py-2"
            style={{ background: "var(--bg-elevated)", color: "var(--text-primary)" }}
          >
            {veredito.observacao}
          </p>
        )}

        {ajuda && (
          <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
            {t(ajuda)}
          </p>
        )}

        {veredito.motivo === "vencida" && expiraEm && (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            {t("bloqueio.venceuEm", { data: data(expiraEm * 1000) })}
          </p>
        )}

        {/* A SAÍDA DO BLOQUEIO.
            Uma tela que diz "seu plano venceu" e não oferece como pagar não é
            um aviso, é um beco: a pessoa sai do produto para procurar o
            suporte, e boa parte não volta. Só aparece para quem PODE resolver
            pagando — numa conta suspensa pelo dono, pagar não destrava nada, e
            o botão ali só faria a pessoa gastar dinheiro à toa. */}
        {(veredito.motivo === "vencida" || veredito.motivo === "aguardando-liberacao") && (
          <Link
            to={CAMINHO_DOS_PLANOS}
            className="w-full flex items-center justify-center gap-2 rounded-[var(--radius-md)] py-2.5 text-sm font-semibold"
            style={{ background: "var(--gradient-accent)", color: "#fff" }}
          >
            <CreditCard className="w-4 h-4" />
            {t(veredito.motivo === "vencida" ? "bloqueio.renovar" : "bloqueio.verPlanos")}
          </Link>
        )}

        <div className="flex gap-2 pt-1">
          {/* Depois que o dono libera, nada avisa a tela: é este botão que
              evita a pessoa ter de descobrir sozinha que precisa recarregar. */}
          <button
            onClick={conferir}
            disabled={conferindo}
            className="flex-1 flex items-center justify-center gap-2 rounded-[var(--radius-md)] py-2.5 text-sm font-medium disabled:opacity-60"
            style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
          >
            <RefreshCw className={`w-4 h-4 ${conferindo ? "animate-spin" : ""}`} />
            {t(conferindo ? "bloqueio.conferindo" : "bloqueio.conferir")}
          </button>
          <button
            onClick={aoSair}
            className="flex items-center justify-center gap-2 rounded-[var(--radius-md)] px-4 py-2.5 text-sm"
            style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
          >
            <LogOut className="w-4 h-4" />
            {t("bloqueio.sair")}
          </button>
        </div>

        {/* Quem está bloqueado ainda não tem menu nenhum: sem o seletor aqui,
            um cliente estrangeiro travado nesta tela não teria por onde trocar
            o idioma para entender por que está travado. */}
        <div className="flex justify-center pt-1">
          <SeletorDeIdioma />
        </div>
      </div>
    </div>
  );
}
