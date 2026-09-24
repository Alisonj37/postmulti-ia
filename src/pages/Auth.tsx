import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Loader2, Zap, Eye, EyeOff, Lock, Mail, User, Phone } from "lucide-react";
import { useAuthContext } from "@/contexts/AuthContext";
import { useContaContext } from "@/contexts/ContaContext";
import { useIdioma } from "@/contexts/IdiomaContext";
import SeletorDeIdioma from "@/components/SeletorDeIdioma";
import { useTituloDaPagina } from "@/hooks/useTituloDaPagina";
import { precisaCriarConta } from "@/hooks/useConta";
import { criarConta, entrarNaConta, pedirLinkDeSenha } from "@/lib/contasClient";
import { setSessionToken } from "@/lib/apiClient";
import { toast } from "sonner";

export default function Auth() {
  const { loading, required, authed, login, contas, refresh } = useAuthContext();
  const estadoDaConta = useContaContext();
  const { t } = useIdioma();
  useTituloDaPagina(t("auth.aba.entrar"));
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
  const [whatsapp, setWhatsapp] = useState("");
  const [aceitaWhatsapp, setAceitaWhatsapp] = useState(false);
  const [pedindoLink, setPedindoLink] = useState(false);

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
      toast.error(t("auth.erro.preenchaEmailSenha"));
      return;
    }
    setSubmitting(true);
    try {
      const r = modo === "criar" ? await criarConta({ email, senha: password, nome, whatsapp, aceitaWhatsapp }) : await entrarNaConta(email, password);
      setSessionToken(r.token);
      await refresh();
      await recarregar();
      // ENTRAR É UMA COISA, PODER USAR É OUTRA. Quem ainda não foi liberado
      // segue para dentro e encontra a tela que explica o que falta — recusar
      // aqui deixaria a pessoa sem ter onde ler o motivo.
      toast.success(t(modo === "criar" ? "auth.ok.contaCriada" : "auth.ok.bemVindoDeVolta"));
      navigate("/dashboard");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("auth.erro.naoEntrou"));
    } finally {
      setSubmitting(false);
    }
  };

  // "Esqueci minha senha" usa o e-mail já digitado: um campo a menos, e a
  // resposta do servidor é a mesma exista a conta ou não.
  const pedirLink = async () => {
    if (!email.trim()) {
      toast.error(t("auth.esqueci.digiteEmail"));
      return;
    }
    setPedindoLink(true);
    try {
      toast.success(await pedirLinkDeSenha(email.trim()), { duration: 8000 });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("auth.esqueci.falhou"), { duration: 8000 });
    } finally {
      setPedindoLink(false);
    }
  };

  const handleSubmit = async () => {
    if (!password) {
      toast.error(t("auth.erro.digiteSenha"));
      return;
    }
    setSubmitting(true);
    try {
      await login(password);
      toast.success(t("auth.ok.bemVindo"));
      navigate("/dashboard");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("auth.erro.senhaIncorreta"));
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
                ? t("auth.subtitulo.criar")
                : modo === "dono"
                  ? t("auth.subtitulo.dono")
                  : t("auth.subtitulo.entrar")
              : required
                ? t("auth.subtitulo.senha")
                : t("auth.subtitulo.aberto")}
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
                    {t(m === "entrar" ? "auth.aba.entrar" : "auth.aba.criar")}
                  </button>
                ))}
              </div>

              {modo === "criar" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    {t("auth.campo.nome")}
                  </label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--text-muted)" }} />
                    <input
                      type="text"
                      placeholder={t("auth.campo.nomePlaceholder")}
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  {t("auth.campo.email")}
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--text-muted)" }} />
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder={t("auth.campo.emailPlaceholder")}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && enviarConta()}
                    style={inputStyle}
                  />
                </div>
              </div>

              {modo === "criar" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    {t("auth.campo.whatsapp")}
                  </label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "var(--text-muted)" }} />
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder={t("auth.campo.whatsappPlaceholder")}
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                  {whatsapp.trim() && (
                    <label className="flex items-start gap-2 text-xs pt-1" style={{ color: "var(--text-secondary)" }}>
                      <input type="checkbox" className="mt-0.5" checked={aceitaWhatsapp} onChange={(e) => setAceitaWhatsapp(e.target.checked)} />
                      <span>{t("auth.campo.whatsappAceite")}</span>
                    </label>
                  )}
                </div>
              )}
            </>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              {t("auth.campo.senha")}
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
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : t(contas && modo === "criar" ? "auth.botao.criar" : "auth.botao.entrar")}
          </button>
        </div>

        <p className="text-center text-xs mt-6" style={{ color: "var(--text-muted)" }}>
          {contas
            ? modo === "criar"
              ? t("auth.rodape.criar")
              : modo === "dono"
                ? t("auth.rodape.dono")
                : (
                    <>
                      {t("auth.rodape.esqueceu")}{" "}
                      <button
                        type="button"
                        onClick={pedirLink}
                        disabled={pedindoLink}
                        className="underline underline-offset-2 transition hover:text-[var(--accent-primary)] disabled:opacity-60"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {pedindoLink ? <Loader2 className="inline w-3 h-3 animate-spin" /> : t("auth.esqueci.botao")}
                      </button>
                    </>
                  )
            : t("auth.rodape.senhaCloudflare")}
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
              {t(modo === "dono" ? "auth.porta.voltar" : "auth.porta.entrar")}
            </button>
          </p>
        )}

        {/* O seletor fica ANTES dos documentos legais e depois do formulário:
            quem precisa dele não lê o que está escrito acima, então ele tem de
            ser achável pelo formato (PT | EN), não pelo texto do rótulo. */}
        <div className="mt-6 flex justify-center">
          <SeletorDeIdioma />
        </div>

        {/* Os documentos legais precisam ser alcançáveis por quem NÃO tem
            conta — é daqui que um revisor de plataforma chega até eles. */}
        <nav className="mt-8 flex flex-wrap justify-center gap-x-4 gap-y-2">
          {([
            { to: "/sobre", label: "legal.sobre" },
            { to: "/faq", label: "legal.faq" },
            { to: "/privacidade", label: "legal.privacidade" },
            { to: "/termos", label: "legal.termos" },
            { to: "/cookies", label: "legal.cookies" },
            { to: "/exclusao-de-dados", label: "legal.exclusao" },
            { to: "/contato", label: "legal.contato" },
          ] as const).map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="text-xs transition hover:text-[var(--accent-primary)]"
              style={{ color: "var(--text-muted)" }}
            >
              {t(l.label)}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
