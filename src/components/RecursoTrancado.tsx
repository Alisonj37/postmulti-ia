// A tela de quem abriu um recurso que o plano dele não alcança.
//
// POR QUE UMA TELA, E NÃO UM ERRO:
//
// O servidor tranca de qualquer jeito. Sem esta tela, o cliente clicaria no
// menu, a página abriria pela metade e cada chamada devolveria 403 — ele veria
// o produto quebrado, não um recurso a comprar. Quem acha que está quebrado
// abre chamado; quem vê o que falta, compra.
//
// Por isso o texto diz QUAL plano abre, e o botão leva direto aos planos.

import { Link } from "react-router-dom";
import { Lock } from "lucide-react";
import { useIdioma } from "@/contexts/IdiomaContext";
import { useContaContext } from "@/contexts/ContaContext";
import { CAMINHO_DOS_PLANOS } from "../../cf-shared/pagamento";
import { faixaQueAbre, type RecursoDoPlano } from "../../cf-shared/recursosDoPlano";
import type { ChaveDeTexto } from "@/lib/i18n";

const NOME_DO_RECURSO: Record<RecursoDoPlano, ChaveDeTexto> = {
  painel: "recurso.painel",
  criarPost: "recurso.criarPost",
  contas: "recurso.contas",
  configuracoes: "recurso.configuracoes",
  agenda: "recurso.agenda",
  analytics: "recurso.analytics",
  assistente: "recurso.assistente",
  video: "recurso.video",
  hyperframes: "recurso.hyperframes",
  publicacaoDireta: "recurso.publicacaoDireta",
  automacoes: "recurso.automacoes",
  acervo: "recurso.acervo",
  perfis: "recurso.perfis",
  scraping: "recurso.scraping",
  designTools: "recurso.designTools",
  mcp: "recurso.mcp",
  contentStudio: "recurso.contentStudio",
  criativos: "recurso.criativos",
  inteligenciaViral: "recurso.inteligenciaViral",
  apiPropria: "recurso.apiPropria",
};

const NOME_DA_FAIXA = { free: "Gratuito", pro: "Pro", agency: "Agency" } as const;

export default function RecursoTrancado({ recurso }: { recurso: RecursoDoPlano }) {
  const { t } = useIdioma();
  const { limites } = useContaContext();
  const precisa = faixaQueAbre(recurso);
  // EM QUE PLANO O SERVIDOR ACHA QUE ESTA CONTA ESTÁ.
  //
  // Sem isto, bater na tranca é um mistério: a pessoa vê "faz parte do plano
  // Pro" e não tem como saber se o problema é o plano dela, a conta errada ou
  // o produto quebrado. Dizer a faixa atual transforma isso num fato que ela
  // consegue conferir — e foi exatamente o que faltou quando o próprio dono
  // foi barrado e não tinha como descobrir o porquê.
  const atual = limites?.faixa;

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center gap-5 px-6 text-center"
      style={{ background: "var(--bg-base)" }}
    >
      <div
        className="w-14 h-14 rounded-full flex items-center justify-center"
        style={{ background: "var(--bg-elevated)" }}
      >
        <Lock className="w-6 h-6" style={{ color: "var(--text-secondary)" }} />
      </div>

      <div className="flex flex-col gap-2 max-w-md">
        <h1 className="text-xl font-semibold" style={{ color: "var(--text-primary)" }}>
          {t(NOME_DO_RECURSO[recurso])}
        </h1>
        <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          {t("trancado.explicacao", { plano: NOME_DA_FAIXA[precisa] })}
        </p>
        {atual && (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            {t("trancado.planoAtual", { plano: NOME_DA_FAIXA[atual] ?? atual })}
          </p>
        )}
      </div>

      <Link
        to={CAMINHO_DOS_PLANOS}
        className="px-5 py-2.5 rounded-lg text-sm font-semibold transition-opacity hover:opacity-90"
        style={{ background: "var(--accent-primary)", color: "var(--bg-base)" }}
      >
        {t("trancado.verPlanos")}
      </Link>
    </div>
  );
}
