import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, Eye, EyeOff, Loader2, Lock, Zap } from "lucide-react";
import { useIdioma } from "@/contexts/IdiomaContext";
import SeletorDeIdioma from "@/components/SeletorDeIdioma";
import { redefinirSenha } from "@/lib/contasClient";
import { useTituloDaPagina } from "@/hooks/useTituloDaPagina";

// A página do link de "esqueci minha senha". Pública: quem chega aqui não tem
// sessão. Confere tamanho e repetição ANTES de mandar, porque o link vale uma
// vez — um erro de digitação não pode obrigar a pedir outro e-mail.

const MINIMO = 8;

export default function RedefinirSenha() {
  const { t } = useIdioma();
  useTituloDaPagina(t("redefinir.titulo"));
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [senha, setSenha] = useState("");
  const [repetida, setRepetida] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [pronto, setPronto] = useState(false);

  const salvar = async () => {
    setErro("");
    if (senha.length < MINIMO) return setErro(t("redefinir.erro.curta"));
    if (senha !== repetida) return setErro(t("redefinir.erro.diferentes"));
    setEnviando(true);
    try {
      await redefinirSenha(token, senha);
      setPronto(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : t("redefinir.erro.falhou"));
    } finally {
      setEnviando(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    background: "var(--bg-elevated)",
    border: "1px solid var(--border-subtle)",
    borderRadius: "var(--radius-md)",
    color: "var(--text-primary)",
    fontSize: 14,
    padding: "12px 40px 12px 38px",
    outline: "none",
    width: "100%",
  };

  const campo = (rotulo: string, valor: string, mudar: (v: string) => void, olho: boolean) => (
    <div className="space-y-1.5">
      <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
        {rotulo}
      </label>
      <div className="relative">
        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--text-muted)" }} />
        <input
          type={mostrar ? "text" : "password"}
          autoComplete="new-password"
          placeholder="••••••••"
          value={valor}
          onChange={(e) => mudar(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && salvar()}
          style={inputStyle}
        />
        {olho && (
          <button
            type="button"
            onClick={() => setMostrar((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2"
            style={{ color: "var(--text-muted)" }}
          >
            {mostrar ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden" style={{ background: "var(--bg-base)" }}>
      <div className="absolute inset-0 pointer-events-none" style={{ background: "var(--gradient-glow)" }} />
      <div className="relative w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4"
            style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
          >
            <Zap className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: "var(--text-primary)" }}>
            {t("redefinir.titulo")}
          </h1>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            {t("redefinir.subtitulo")}
          </p>
        </div>

        <div
          className="rounded-[var(--radius-lg)] p-6 space-y-4"
          style={{ background: "var(--gradient-card)", border: "1px solid var(--border-subtle)", boxShadow: "0 10px 40px rgba(0,0,0,0.4)" }}
        >
          {pronto ? (
            <div className="space-y-4 text-center">
              <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: "var(--accent-primary)" }} />
              <p className="font-semibold" style={{ color: "var(--text-primary)" }}>
                {t("redefinir.ok.titulo")}
              </p>
              <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                {t("redefinir.ok.texto")}
              </p>
              <Link
                to="/login"
                className="block w-full py-3 rounded-[var(--radius-md)] font-semibold text-white"
                style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
              >
                {t("redefinir.ok.entrar")}
              </Link>
            </div>
          ) : !token ? (
            <p className="text-sm" role="alert" style={{ color: "var(--text-secondary)" }}>
              {t("redefinir.erro.semToken")}
            </p>
          ) : (
            <>
              {campo(t("redefinir.campo.nova"), senha, setSenha, true)}
              {campo(t("redefinir.campo.repetir"), repetida, setRepetida, false)}
              {erro && (
                <p className="text-sm" role="alert" style={{ color: "var(--destructive, #ef4444)" }}>
                  {erro}
                </p>
              )}
              <button
                type="button"
                onClick={salvar}
                disabled={enviando}
                className="w-full py-3 rounded-[var(--radius-md)] font-semibold text-white flex items-center justify-center gap-2 transition disabled:opacity-60"
                style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
              >
                {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : t("redefinir.botao")}
              </button>
            </>
          )}
        </div>

        {!pronto && (
          <p className="text-center text-xs mt-6">
            <Link to="/login" className="underline underline-offset-2 transition hover:text-[var(--accent-primary)]" style={{ color: "var(--text-muted)" }}>
              {t("redefinir.voltar")}
            </Link>
          </p>
        )}

        <div className="mt-6 flex justify-center">
          <SeletorDeIdioma />
        </div>
      </div>
    </div>
  );
}
