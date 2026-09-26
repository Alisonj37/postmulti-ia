import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import mascot from "@/assets/octopus-mascot.png";
import { setActiveProfile, ALL_PROFILES } from "@/services/profilesService";
import type { PerfilSemContas } from "@/hooks/usePerfilSemContas";
import { useIdioma } from "@/contexts/IdiomaContext";

export default function AvisoPerfilSemContas({ perfil }: { perfil: PerfilSemContas }) {
  const { t } = useIdioma();
  const navigate = useNavigate();
  const [trocando, setTrocando] = useState(false);

  const verTodos = async () => {
    setTrocando(true);
    try {
      await setActiveProfile(ALL_PROFILES);
      window.location.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("comum.erroDesconhecido"));
      setTrocando(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
      <img
        src={mascot}
        alt="Mascote PostMulti"
        className="w-36 h-36 animate-float mb-6 opacity-90"
        loading="lazy"
        width={144}
        height={144}
      />
      <h3
        className="text-xl font-bold mb-2"
        style={{ fontFamily: "var(--font-display)", color: "var(--text-primary)" }}
      >
        {t("perfilSemContas.titulo", { perfil: perfil.nome })}
      </h3>
      <p className="max-w-md mb-6" style={{ color: "var(--text-secondary)" }}>
        {perfil.contasEmOutrosPerfis > 0
          ? t("perfilSemContas.textoComContas", { n: perfil.contasEmOutrosPerfis })
          : t("perfilSemContas.texto")}
      </p>
      <div className="flex flex-wrap gap-3 justify-center">
        <button onClick={verTodos} disabled={trocando} className="btn-primary">
          {t("perfilSemContas.verTodos")}
        </button>
        <button
          onClick={() => navigate("/perfis")}
          className="px-4 py-2 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] transition text-sm"
        >
          {t("perfilSemContas.gerenciar")}
        </button>
      </div>
    </div>
  );
}
