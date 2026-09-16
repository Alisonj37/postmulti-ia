import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthContext } from "@/contexts/AuthContext";
import { useContaContext } from "@/contexts/ContaContext";
import { podeUsar } from "@/hooks/useConta";
import AcessoBloqueado from "@/components/AcessoBloqueado";
import { Loader2 } from "lucide-react";
import { CAMINHO_DOS_PLANOS } from "../../cf-shared/pagamento";
// `planoAbre` e não `podeUsar`: este arquivo já importa um `podeUsar`, que
// responde outra pergunta — "a conta está em dia?" contra "o plano alcança
// este recurso?".
import { podeUsar as planoAbre, recursoDaTela } from "../../cf-shared/recursosDoPlano";
import RecursoTrancado from "@/components/RecursoTrancado";

export default function ProtectedRoute() {
  const { loading, authed, signOut } = useAuthContext();
  const conta = useContaContext();
  const { pathname } = useLocation();

  if (loading) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-3"
        style={{ background: "var(--bg-base)" }}
      >
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: "var(--accent-primary)" }} />
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>Carregando...</p>
      </div>
    );
  }

  if (!authed) return <Navigate to="/login" replace />;

  // ENTROU NÃO É O MESMO QUE PODE USAR. Quem está aguardando liberação ou com o
  // plano vencido chega até aqui de propósito — é assim que consegue ler o
  // motivo e resolver. O servidor bloqueia por conta própria; esta tela existe
  // para a pessoa não bater num erro sem explicação.
  // A TELA DE PLANOS É A SAÍDA DO BLOQUEIO, então ela passa.
  //
  // Sem esta linha, abrir a rota de pagamento no servidor não serviria de nada:
  // quem está com o plano vencido nunca chegaria até ela, porque este
  // componente devolve a tela de bloqueio NO LUGAR de todas as rotas. O
  // cliente veria "seu plano venceu" e não teria por onde pagar.
  //
  // Continua sendo tudo o que passa: qualquer outro caminho volta a bater na
  // tela de bloqueio, e o servidor bloqueia por conta própria de todo jeito.
  const indoPagar = pathname === CAMINHO_DOS_PLANOS;

  if (!podeUsar(conta) && conta.veredito && !indoPagar) {
    return (
      <AcessoBloqueado
        veredito={conta.veredito}
        nome={conta.conta?.nome}
        expiraEm={conta.conta?.expiraEm}
        aoRecarregar={conta.recarregar}
        aoSair={signOut}
      />
    );
  }

  // A TRANCA DE RECURSO mora aqui pelo mesmo motivo da trava de acesso: são
  // trinta e poucas telas, e a de número trinta e cinco nasceria destravada,
  // porque destravado é o estado que funciona e ninguém repara.
  //
  // O dono passa por cima: ele não tem plano. E enquanto a conta carrega
  // também passa, senão a tela piscaria "recurso trancado" a cada abertura
  // antes de a resposta chegar.
  const recurso = recursoDaTela(pathname);
  if (recurso && conta.contas && !conta.carregando && !conta.dono && conta.conta) {
    if (!planoAbre(conta.conta.plano, recurso)) return <RecursoTrancado recurso={recurso} />;
  }

  return <Outlet />;
}
