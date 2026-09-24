import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { CHAVE_DO_IDIOMA, resolverIdioma, traduzir, type ChaveDeTexto } from "@/lib/i18n";
import { ehErroDeVersaoVelha, recarregarUmaVez } from "@/lib/versaoNova";

// Sem isto, qualquer erro dentro de uma página derruba o aplicativo inteiro e
// sobra uma tela em branco — sem mensagem, sem botão, sem saída.
//
// Dois casos:
//   - arquivo de página de uma versão antiga (deploy novo): recarrega sozinho,
//     uma vez, e a pessoa nem percebe;
//   - qualquer outro erro: diz que algo deu errado e oferece recarregar ou
//     voltar ao início.
//
// O texto não usa o contexto de idioma de propósito: esta tela precisa
// funcionar justamente quando o resto quebrou.

interface Props {
  children: ReactNode;
  /** Mudou (ex.: outra rota), a tela de erro some e tenta de novo. */
  chaveDeReinicio?: string;
}

interface Estado {
  erro: Error | null;
  recarregando: boolean;
}

function texto(chave: ChaveDeTexto): string {
  let guardado: string | null = null;
  try {
    guardado = localStorage.getItem(CHAVE_DO_IDIOMA);
  } catch {
    /* bloqueado: segue o navegador */
  }
  const idioma = resolverIdioma(guardado, typeof navigator !== "undefined" ? (navigator.languages ?? [navigator.language]) : []);
  return traduzir(idioma, chave);
}

export default class ErroNaTela extends Component<Props, Estado> {
  state: Estado = { erro: null, recarregando: false };

  static getDerivedStateFromError(erro: Error): Partial<Estado> {
    return { erro };
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    if (ehErroDeVersaoVelha(erro) && recarregarUmaVez()) {
      this.setState({ recarregando: true });
      return;
    }
    console.error("Erro na tela:", erro, info.componentStack);
  }

  componentDidUpdate(anteriores: Props) {
    if (this.state.erro && anteriores.chaveDeReinicio !== this.props.chaveDeReinicio) {
      this.setState({ erro: null, recarregando: false });
    }
  }

  render() {
    const { erro, recarregando } = this.state;
    if (!erro) return this.props.children;

    if (recarregando) {
      return (
        <div className="flex flex-col items-center justify-center gap-3 min-h-[60vh]" role="status">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{texto("erroNaTela.atualizando")}</p>
        </div>
      );
    }

    return (
      <div className="flex items-center justify-center min-h-[60vh] p-4" role="alert">
        <div
          className="w-full max-w-md rounded-[var(--radius-lg)] p-6 text-center space-y-4"
          style={{ background: "var(--gradient-card)", border: "1px solid var(--border-subtle)" }}
        >
          <AlertTriangle className="w-10 h-10 mx-auto text-yellow-400" />
          <h2 className="text-lg font-semibold" style={{ color: "var(--text-primary)" }}>
            {texto("erroNaTela.titulo")}
          </h2>
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            {texto("erroNaTela.texto")}
          </p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--radius-md)] font-semibold text-white"
              style={{ background: "var(--gradient-accent)" }}
            >
              <RefreshCw className="w-4 h-4" />
              {texto("erroNaTela.recarregar")}
            </button>
            <a
              href="/"
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-[var(--radius-md)] text-sm"
              style={{ color: "var(--text-secondary)", border: "1px solid var(--border-subtle)" }}
            >
              {texto("erroNaTela.inicio")}
            </a>
          </div>
        </div>
      </div>
    );
  }
}
