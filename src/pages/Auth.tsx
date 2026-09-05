import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Loader2, Zap, Eye, EyeOff, Lock, Mail, User } from "lucide-react";
import { useAuthContext } from "@/contexts/AuthContext";
import { useContaContext } from "@/contexts/ContaContext";
import { precisaCriarConta } from "@/hooks/useConta";
import { criarConta, entrarNaConta } from "@/lib/contasClient";
import { setSessionToken } from "@/lib/apiClient";
import { toast } from "sonner";

export default function Auth() {
  const { loading, required, authed, login, contas, refresh } = useAuthContext();
  const estadoDaConta = useContaContext();
  const { recarregar } = estadoDaConta;
  const semConta = precisaCriarConta(estadoDaConta);
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Só existe quando a instalação usa contas de cliente.
  //
  // O terceiro modo, "dono", é a PORTA DE SERVIÇO: entrar com a senha do
  // aplicativo (APP_PASSWORD) em vez de uma conta. Ela existe porque a sessão
  // do dono por senha nunca é bloqueada por plano — é a única saída quando
  // PMIA_DONO_EMAIL não bate com o e-mail cadastrado e o dono fica trancado do
  // lado de fora do próprio painel.
  const [modo, setModo] = useState<"entrar" | "criar" | "dono">("entrar");
  const [email, setEmail] = useState("");
  const [nome, setNome] = useState("");

  // Quem chegou aqui já autenticado e sem conta veio para CRIAR uma.
  useEffect(() => {
    if (semConta && authed) setModo("criar");
  }, [semConta, authed]);

  // Já autorizado (ou aplicativo aberto) → vai para o painel.
  //
  // COM UMA EXCEÇÃO, e ela é o dono no dia em que o regime de contas é ligado:
  // ele já está dentro pela senha antiga, e essa sessão não pertence a conta
  // nenhuma. Mandá-lo embora daqui por "já estar autenticado" o impediria de
  // criar a própria conta — que é o passo que faz as chaves e os perfis
  // antigos passarem a ser dela.
  if (!loading && authed && !semConta) return <Navigate to="/dashboard" replace />;

  const enviarConta = async () => {
    if (!email || !password) {
      toast.error("Preencha e-mail e senha");
      return;
    }
    setSubmitting(true);
    try {
      const r = modo === "criar" ? await criarConta({ email, senha: password, nome }) : await entrarNaConta(email, password);
      setSessionToken(r.token);
      await refresh();
      await recarregar();
      // ENTRAR É UMA COISA, PODER USAR É OUTRA. Quem ainda não foi liberado
      // segue para dentro e encontra a tela que explica o que falta — recusar
      // aqui deixaria a pessoa sem ter onde ler o motivo.
      toast.success(modo === "criar" ? "Conta criada! 🎉" : "Bem-vindo de volta! 👋");
      navigate("/dashboard");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível entrar");
    } finally {
      setSubmitting(false);
    }
  };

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
            {contas
              ? modo === "criar"
                ? "Crie sua conta para começar"
                : modo === "dono"
                  ? "Entrada do dono, com a senha do aplicativo"
                  : "Entre na sua conta"
              : required
                ? "Entre com sua senha"
                : "App aberto — nenhuma senha configurada"}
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
          {contas && modo !== "dono" && (
            <>
              <div className="flex gap-1 p-1 rounded-[var(--radius-md)]" style={{ background: "var(--bg-elevated)" }}>
                {(["entrar", "criar"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModo(m)}
                    className="flex-1 py-2 rounded-[var(--radius-sm)] text-sm font-medium transition"
                    style={
                      modo === m
                        ? { background: "var(--gradient-accent)", color: "#fff" }
                        : { color: "var(--text-secondary)" }
                    }
                  >
                    {m === "entrar" ? "Entrar" : "Criar conta"}
                  </button>
                ))}
              </div>

              {modo === "criar" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    Seu nome
                  </label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--text-muted)" }} />
                    <input
                      type="text"
                      placeholder="Como quer ser chamado"
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  E-mail
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--text-muted)" }} />
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder="voce@seudominio.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && enviarConta()}
                    style={inputStyle}
                  />
                </div>
              </div>
            </>
          )}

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
                onKeyDown={(e) => e.key === "Enter" && (contas && modo !== "dono" ? enviarConta() : handleSubmit())}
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
            onClick={contas && modo !== "dono" ? enviarConta : handleSubmit}
            disabled={submitting}
            className="w-full py-3 rounded-[var(--radius-md)] font-semibold text-white flex items-center justify-center gap-2 transition disabled:opacity-60"
            style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : contas && modo === "criar" ? "Criar conta →" : "Entrar →"}
          </button>
        </div>

        <p className="text-center text-xs mt-6" style={{ color: "var(--text-muted)" }}>
          {contas ? (
            modo === "criar" ? (
              "Depois de criar a conta, o acesso é liberado quando o plano é confirmado."
            ) : modo === "dono" ? (
              <>
                A senha é a da variável <span className="font-mono">APP_PASSWORD</span> do Cloudflare. Esta entrada
                nunca é bloqueada por plano.
              </>
            ) : (
              "Esqueceu a senha? Fale com o suporte — a troca é feita por lá."
            )
          ) : (
            <>
              A senha é definida na variável <span className="font-mono">APP_PASSWORD</span> do Cloudflare.
            </>
          )}
        </p>

        {/* A PORTA DE SERVIÇO. Discreta de propósito: quem é cliente não tem o
            que fazer com ela, e quem é dono precisa dela justamente no dia em
            que alguma coisa saiu errada — um PMIA_DONO_EMAIL que não bate com
            o e-mail cadastrado tranca o dono fora do próprio painel, e sem esta
            porta a única saída seria mexer no Cloudflare e esperar o deploy. */}
        {contas && (
          <p className="text-center text-xs mt-3">
            <button
              type="button"
              onClick={() => setModo(modo === "dono" ? "entrar" : "dono")}
              className="underline underline-offset-2 transition hover:text-[var(--accent-primary)]"
              style={{ color: "var(--text-muted)" }}
            >
              {modo === "dono" ? "Voltar para entrar na minha conta" : "Sou o dono — entrar com a senha do aplicativo"}
            </button>
          </p>
        )}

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
