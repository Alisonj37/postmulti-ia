import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Loader2, Zap, Eye, EyeOff, Lock } from "lucide-react";
import { useAuthContext } from "@/contexts/AuthContext";
import { toast } from "sonner";

export default function Auth() {
  const { loading, required, authed, login } = useAuthContext();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Already authorized (or app is open) → go home.
  if (!loading && authed) return <Navigate to="/dashboard" replace />;

  const handleSubmit = async () => {
    if (!password) {
      toast.error("Digite a senha");
      return;
    }
    setSubmitting(true);
    try {
      await login(password);
      toast.success("Bem-vindo! 👋");
      navigate("/dashboard");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Senha incorreta");
    } finally {
      setSubmitting(false);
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

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden"
      style={{ background: "var(--bg-base)" }}
    >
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
            PostMulti IA
          </h1>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            {required ? "Entre com sua senha" : "App aberto — nenhuma senha configurada"}
          </p>
        </div>

        <div
          className="rounded-[var(--radius-lg)] p-6 space-y-4"
          style={{
            background: "var(--gradient-card)",
            border: "1px solid var(--border-subtle)",
            boxShadow: "0 10px 40px rgba(0,0,0,0.4)",
          }}
        >
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              Senha
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--text-muted)" }} />
              <input
                type={showPass ? "text" : "password"}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
                style={inputStyle}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2"
                style={{ color: "var(--text-muted)" }}
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
            className="w-full py-3 rounded-[var(--radius-md)] font-semibold text-white flex items-center justify-center gap-2 transition disabled:opacity-60"
            style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Entrar →"}
          </button>
        </div>

        <p className="text-center text-xs mt-6" style={{ color: "var(--text-muted)" }}>
          A senha é definida na variável <span className="font-mono">APP_PASSWORD</span> do Cloudflare.
        </p>

        {/* Os documentos legais precisam ser alcançáveis por quem NÃO tem
            conta — é daqui que um revisor de plataforma chega até eles. */}
        <nav className="mt-8 flex flex-wrap justify-center gap-x-4 gap-y-2">
          {[
            { to: "/sobre", label: "Sobre" },
            { to: "/faq", label: "FAQ" },
            { to: "/privacidade", label: "Privacidade" },
            { to: "/termos", label: "Termos" },
            { to: "/cookies", label: "Cookies" },
            { to: "/exclusao-de-dados", label: "Exclusão de dados" },
            { to: "/contato", label: "Contato" },
          ].map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="text-xs transition hover:text-[var(--accent-primary)]"
              style={{ color: "var(--text-muted)" }}
            >
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
