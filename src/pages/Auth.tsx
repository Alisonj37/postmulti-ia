import { useState } from "react";
import { Navigate } from "react-router-dom";
import { Loader2, Zap, Eye, EyeOff, Mail, Lock, User as UserIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuthContext } from "@/contexts/AuthContext";
import { toast } from "sonner";

type Mode = "login" | "register" | "reset";

export default function Auth() {
  const { user, loading } = useAuthContext();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  if (!loading && user) return <Navigate to="/" replace />;

  const handleSubmit = async () => {
    if (!email.trim()) { toast.error("Digite seu e-mail"); return; }
    if (mode !== "reset" && password.length < 6) { toast.error("Senha deve ter no mínimo 6 caracteres"); return; }
    if (mode === "register" && !name.trim()) { toast.error("Digite seu nome"); return; }

    setSubmitting(true);
    try {
      if (mode === "login") {
        console.log("Supabase URL:", import.meta.env.VITE_SUPABASE_URL);
        console.log("Supabase Key:", import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.slice(0, 20));
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success("Bem-vindo de volta! 👋");
      } else if (mode === "register") {
        console.log("Supabase URL:", import.meta.env.VITE_SUPABASE_URL);
        console.log("Supabase Key:", import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.slice(0, 20));
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: name },
            emailRedirectTo: `${window.location.origin}/`,
          },
        });
        if (error) throw error;
        toast.success("Conta criada! Verifique seu e-mail para confirmar.");
      } else {
        console.log("Supabase URL:", import.meta.env.VITE_SUPABASE_URL);
        console.log("Supabase Key:", import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.slice(0, 20));
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/login`,
        });
        if (error) throw error;
        setResetSent(true);
        toast.success("Link de redefinição enviado.");
      }
    } catch (err: any) {
      const msg = err?.message || err?.error_description || JSON.stringify(err) || "Erro desconhecido";
      if (msg.includes("Invalid login credentials")) toast.error("E-mail ou senha incorretos");
      else if (msg.includes("already registered")) toast.error("Este e-mail já está cadastrado");
      else if (msg.includes("Email not confirmed")) toast.error("Confirme seu e-mail antes de entrar");
      else toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") handleSubmit();
  };

  const inputStyle: React.CSSProperties = {
    background: "var(--bg-elevated)",
    border: "1px solid var(--border-subtle)",
    borderRadius: "var(--radius-md)",
    color: "var(--text-primary)",
    fontFamily: "var(--font-body)",
    fontSize: 14,
    padding: "12px 16px 12px 38px",
    outline: "none",
    width: "100%",
    transition: "var(--transition)",
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden"
      style={{ background: "var(--bg-base)" }}
    >
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: "var(--gradient-glow)" }}
      />

      <div className="relative w-full max-w-md">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center mb-4"
            style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
          >
            <Zap className="w-7 h-7 text-white" />
          </div>
          <h1
            className="text-2xl font-bold tracking-tight"
            style={{ color: "var(--text-primary)", fontFamily: "var(--font-display)" }}
          >
            PostMulti IA
          </h1>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            {mode === "login" && "Entre na sua conta"}
            {mode === "register" && "Crie sua conta grátis"}
            {mode === "reset" && "Recuperar senha"}
          </p>
        </div>

        {/* Card */}
        <div
          className="rounded-[var(--radius-lg)] p-6 space-y-4"
          style={{
            background: "var(--gradient-card)",
            border: "1px solid var(--border-subtle)",
            boxShadow: "0 10px 40px rgba(0,0,0,0.4)",
          }}
        >
          {resetSent ? (
            <div className="text-center space-y-4 py-4">
              <div className="text-4xl">📧</div>
              <h2 className="font-semibold" style={{ color: "var(--text-primary)" }}>Verifique seu e-mail</h2>
              <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                Enviamos um link de redefinição para <strong>{email}</strong>
              </p>
              <button
                onClick={() => { setMode("login"); setResetSent(false); }}
                className="w-full py-2.5 rounded-[var(--radius-md)] font-medium transition"
                style={{ background: "var(--bg-hover)", color: "var(--text-primary)" }}
              >
                Voltar para o login
              </button>
            </div>
          ) : (
            <>
              {mode === "register" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Seu nome</label>
                  <div className="relative">
                    <UserIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--text-muted)" }} />
                    <input
                      type="text"
                      placeholder="João Silva"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      onKeyDown={onKeyDown}
                      style={inputStyle}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>E-mail</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--text-muted)" }} />
                  <input
                    type="email"
                    placeholder="voce@exemplo.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={onKeyDown}
                    style={inputStyle}
                  />
                </div>
              </div>

              {mode !== "reset" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Senha</label>
                    {mode === "login" && (
                      <button
                        type="button"
                        onClick={() => setMode("reset")}
                        className="text-xs hover:underline"
                        style={{ color: "var(--accent-primary)" }}
                      >
                        Esqueci minha senha
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--text-muted)" }} />
                    <input
                      type={showPass ? "text" : "password"}
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={onKeyDown}
                      style={{ ...inputStyle, padding: "12px 40px 12px 38px" }}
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
              )}

              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                className="w-full py-3 rounded-[var(--radius-md)] font-semibold text-white flex items-center justify-center gap-2 transition disabled:opacity-60"
                style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    {mode === "login" && "Entrar →"}
                    {mode === "register" && "Criar conta grátis →"}
                    {mode === "reset" && "Enviar link →"}
                  </>
                )}
              </button>

              <div className="text-center pt-2">
                {mode === "login" ? (
                  <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                    Não tem conta?{" "}
                    <button
                      onClick={() => setMode("register")}
                      className="hover:underline font-semibold"
                      style={{ color: "var(--accent-primary)" }}
                    >
                      Criar agora grátis
                    </button>
                  </p>
                ) : (
                  <button
                    onClick={() => setMode("login")}
                    className="text-sm hover:underline"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    ← Voltar para o login
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <p className="text-center text-xs mt-6" style={{ color: "var(--text-muted)" }}>
          Ao criar sua conta você concorda com os <a href="#" className="hover:underline" style={{ color: "var(--text-secondary)" }}>Termos de Uso</a>
        </p>
      </div>
    </div>
  );
}
