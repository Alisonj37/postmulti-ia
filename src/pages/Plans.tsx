import { useEffect, useState } from "react";
import { ArrowLeft, Check, CreditCard, Loader2, QrCode, Zap } from "lucide-react";
import { toast } from "sonner";
import { useIdioma } from "@/contexts/IdiomaContext";
import { apiFetch } from "@/lib/apiClient";
import BotaoWhatsapp from "@/components/BotaoWhatsapp";
import type { ChaveDeTexto } from "@/lib/i18n";
import { LIMITES, type Faixa } from "../../cf-shared/limitesDoPlano";
import { CONEXOES_POR_FAIXA } from "../../cf-shared/contasConectadas";
import { faixaAnterior, recursosQueAFaixaAdiciona, type RecursoDoPlano } from "../../cf-shared/recursosDoPlano";

type Provedor = "stripe" | "mercadopago";

type Billing = "monthly" | "yearly";

// Nome, chamada e itens são CHAVES: esta lista é constante de módulo e não
// pode chamar um hook. "Pro" e "Agency" continuam texto cru — são nomes dos
// planos, e nome de produto não se traduz.
//
// `included` aceita uma chave quando o item não é um simples sim/não ("Básico"
// vs "Completo"), e `true`/`false` quando é.
interface Plan {
  id: string;
  name: string;
  nameKey?: ChaveDeTexto;
  monthly: number;
  yearly: number;
  featured?: boolean;
  ctaKey: ChaveDeTexto;
  disabled?: boolean;
  features: { labelKey: ChaveDeTexto; included: boolean; valores?: Record<string, string | number> }[];
}


/**
 * As três linhas de limite de uma faixa, tiradas de LIMITES.
 *
 * Escrever "500 posts/mês" aqui seria o mesmo número em dois lugares — a tela
 * e a trava — e o reajuste que mexesse num só faria a tela prometer o que o
 * servidor corta.
 */
function linhasDeLimite(faixa: Faixa): Plan["features"] {
  const l = LIMITES[faixa];
  const conexoes = CONEXOES_POR_FAIXA[faixa];
  return [
    l.posts === null
      ? { labelKey: "planos.limite.postsIlimitado", included: true }
      : { labelKey: "planos.limite.posts", included: true, valores: { n: l.posts } },
    // As conexões vêm de CONEXOES_POR_FAIXA, que é quem as aplica de verdade —
    // um número escrito aqui seria uma segunda verdade sobre a mesma coisa.
    conexoes.porProvedor === null
      ? { labelKey: "planos.limite.redesIlimitado", included: true }
      : { labelKey: "planos.limite.redes", included: true, valores: { n: conexoes.porProvedor } },
    l.ia === null
      ? { labelKey: "planos.limite.iaIlimitado", included: true }
      : { labelKey: "planos.limite.ia", included: true, valores: { n: l.ia } },
  ];
}


/** Os nomes dos recursos — os MESMOS que a tela de recurso trancado usa. */
const NOME_DA_FAIXA: Record<Faixa, string> = { free: "Gratuito", pro: "Pro", agency: "Agency" };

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

/**
 * Os recursos que este plano abre e o anterior não abria.
 *
 * Sai de RECURSOS_POR_FAIXA, que é a MESMA tabela que tranca — a tela não pode
 * prometer o que o servidor bloqueia. Já prometeu: o card do gratuito anunciava
 * "Analytics básico" enquanto o analytics era do Pro.
 */
function recursosNovos(faixa: Faixa): Plan["features"] {
  return recursosQueAFaixaAdiciona(faixa).map((r) => ({
    labelKey: NOME_DO_RECURSO[r],
    included: true,
  }));
}

const PLANS: Plan[] = [
  {
    id: "free",
    name: "Gratuito",
    nameKey: "planos.gratuito",
    monthly: 0,
    yearly: 0,
    ctaKey: "planos.ctaAtual",
    disabled: true,
    features: [
      ...linhasDeLimite("free"),
      ...recursosNovos("free"),
      { labelKey: "planos.free.suporte", included: true },
    ],
  },
  {
    id: "pro",
    name: "Pro",
    monthly: 49,
    yearly: 470,
    featured: true,
    ctaKey: "planos.ctaPro",
    features: [
      ...linhasDeLimite("pro"),
      ...recursosNovos("pro"),
      { labelKey: "planos.pro.suporte", included: true },
    ],
  },
  {
    id: "agency",
    name: "Agency",
    monthly: 149,
    yearly: 1430,
    ctaKey: "planos.ctaAgency",
    features: [
      ...linhasDeLimite("agency"),
      ...recursosNovos("agency"),
      { labelKey: "planos.agency.suporte", included: true },
    ],
  },
];

export default function Plans() {
  const { t, preco } = useIdioma();
  const [billing, setBilling] = useState<Billing>("monthly");
  // Quais formas de pagamento esta instalação consegue usar. Vem do servidor
  // porque só ele sabe quais chaves estão configuradas — desenhar "Pagar com
  // Pix" sem o Mercado Pago configurado manda o cliente para um erro, e ele
  // não volta.
  const [provedores, setProvedores] = useState<Provedor[] | null>(null);
  const [escolhendo, setEscolhendo] = useState<string | null>(null);
  const [indo, setIndo] = useState(false);

  useEffect(() => {
    apiFetch("/api/pagamento/criar")
      .then((r) => (r.ok ? r.json() : { provedores: [] }))
      .then((d) => setProvedores(Array.isArray(d.provedores) ? d.provedores : []))
      .catch(() => setProvedores([]));
  }, []);

  // A volta do provedor cai nesta mesma tela, com um marcador na URL. O
  // marcador é apagado logo em seguida para um F5 não repetir o aviso — e,
  // principalmente, para "pago=1" não ficar preso na barra de endereços de
  // quem só voltou para olhar os planos.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const aviso = params.has("pago")
      ? { tipo: "sucesso" as const, chave: "pagar.aprovado" as ChaveDeTexto }
      : params.has("pendente")
        ? { tipo: "info" as const, chave: "pagar.pendente" as ChaveDeTexto }
        : params.has("falhou")
          ? { tipo: "erro" as const, chave: "pagar.falhou" as ChaveDeTexto }
          : null;
    if (!aviso) return;
    window.history.replaceState({}, "", window.location.pathname);
    // O boleto e o Pix demoram: a mensagem fica bem mais tempo que o padrão,
    // porque é ela que explica por que o acesso ainda não abriu.
    if (aviso.tipo === "sucesso") toast.success(t(aviso.chave), { duration: 10000 });
    else if (aviso.tipo === "info") toast.info(t(aviso.chave), { duration: 14000 });
    else toast.error(t(aviso.chave), { duration: 10000 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const irPagar = async (planId: string, provedor: Provedor) => {
    setIndo(true);
    try {
      const resposta = await apiFetch("/api/pagamento/criar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // O preço NÃO vai daqui: o servidor procura no catálogo dele. Mandar o
        // valor da tela seria deixar o cliente digitar quanto quer pagar.
        body: JSON.stringify({ plano: planId, ciclo: billing === "yearly" ? "anual" : "mensal", provedor }),
      });
      const dados = await resposta.json().catch(() => ({}));
      if (!resposta.ok || !dados.url) throw new Error(dados.error || t("pagar.erro"));
      window.location.href = dados.url;
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("pagar.erro"), { duration: 12000 });
      setIndo(false);
    }
  };

  const handleSubscribe = (planId: string) => {
    if (!provedores || provedores.length === 0) {
      // Sem forma de pagamento configurada, o caminho honesto é dizer isso e
      // mandar falar com o suporte — e não abrir um checkout que vai falhar.
      toast.error(t("pagar.semFormaDePagamento"), { duration: 12000 });
      return;
    }
    // Com uma só, não faz sentido perguntar: um clique a mais entre a vontade
    // de comprar e o pagamento é uma venda a menos.
    if (provedores.length === 1) return void irPagar(planId, provedores[0]);
    setEscolhendo(planId);
  };

  return (
    <div className="max-w-[1200px] mx-auto py-8 px-4">
      {/* Header */}
      <div className="text-center mb-10">
        <h1
          className="text-[32px] sm:text-[40px] font-bold mb-3"
          style={{ fontFamily: "var(--font-display)", color: "var(--text-primary)" }}
        >
          {t("planos.titulo")}
        </h1>
        <p className="text-[var(--text-secondary)] text-base mb-6">
          {t("planos.subtitulo")}
        </p>

        {/* Billing toggle */}
        <div
          className="inline-flex items-center gap-1 p-1 rounded-full border"
          style={{
            background: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <button
            onClick={() => setBilling("monthly")}
            className={`px-5 py-2 rounded-full text-sm font-semibold transition ${
              billing === "monthly"
                ? "text-white"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
            style={billing === "monthly" ? { background: "var(--gradient-accent)" } : undefined}
          >
            {t("planos.mensal")}
          </button>
          <button
            onClick={() => setBilling("yearly")}
            className={`px-5 py-2 rounded-full text-sm font-semibold transition flex items-center gap-2 ${
              billing === "yearly"
                ? "text-white"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
            style={billing === "yearly" ? { background: "var(--gradient-accent)" } : undefined}
          >
            {t("planos.anual")}
            <span className="badge badge-success text-[10px] py-0">-20%</span>
          </button>
        </div>
      </div>

      {/* Plans grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {PLANS.map((plan) => {
          const price = billing === "monthly" ? plan.monthly : Math.round(plan.yearly / 12);
          const isFeatured = plan.featured;
          const anterior = faixaAnterior(plan.id as Faixa);

          return (
            <div
              key={plan.id}
              className="relative rounded-[var(--radius-lg)] p-6 transition-all duration-300"
              style={{
                background: "var(--gradient-card)",
                border: isFeatured
                  ? "2px solid var(--accent-primary)"
                  : "1px solid var(--border-subtle)",
                boxShadow: isFeatured ? "var(--shadow-glow)" : undefined,
                transform: isFeatured ? "translateY(-4px)" : undefined,
              }}
            >
              {isFeatured && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <span className="badge badge-info">⭐ Mais Popular</span>
                </div>
              )}

              <h3
                className="text-xl font-bold mb-1"
                style={{
                  fontFamily: "var(--font-display)",
                  color: "var(--text-primary)",
                }}
              >
                {plan.nameKey ? t(plan.nameKey) : plan.name}
              </h3>

              <div className="mb-6 mt-4">
                <div className="flex items-baseline gap-1">
                  <span
                    className="text-[40px] font-bold"
                    style={{
                      fontFamily: "var(--font-display)",
                      color: isFeatured ? "var(--accent-primary)" : "var(--text-primary)",
                    }}
                  >
                    {preco(price)}
                  </span>
                  <span className="text-sm text-[var(--text-secondary)]">{t("planos.porMes")}</span>
                </div>
                {billing === "yearly" && plan.yearly > 0 && (
                  <p
                    className="text-xs text-[var(--text-muted)] mt-1"
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {t("planos.cobradoAnual", { total: preco(plan.yearly) })}
                  </p>
                )}
              </div>

              {/* O seletor toma o lugar do botão, no próprio cartão: um modal
                  por cima esconderia justamente o plano que a pessoa acabou de
                  escolher, e ela perderia a referência de quanto ia pagar. */}
              {escolhendo === plan.id ? (
                <div className="mb-6 space-y-2">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">{t("pagar.escolhaForma")}</p>
                  {provedores?.includes("mercadopago") && (
                    <button
                      onClick={() => irPagar(plan.id, "mercadopago")}
                      disabled={indo}
                      className="w-full btn-secondary text-left disabled:opacity-60"
                      style={{ justifyContent: "flex-start" }}
                    >
                      <QrCode className="w-4 h-4 shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{t("pagar.mercadopago")}</span>
                        <span className="block text-[11px] text-[var(--text-muted)]">{t("pagar.mercadopagoDetalhe")}</span>
                      </span>
                    </button>
                  )}
                  {provedores?.includes("stripe") && (
                    <button
                      onClick={() => irPagar(plan.id, "stripe")}
                      disabled={indo}
                      className="w-full btn-secondary text-left disabled:opacity-60"
                      style={{ justifyContent: "flex-start" }}
                    >
                      <CreditCard className="w-4 h-4 shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{t("pagar.stripe")}</span>
                        <span className="block text-[11px] text-[var(--text-muted)]">{t("pagar.stripeDetalhe")}</span>
                      </span>
                    </button>
                  )}
                  <button
                    onClick={() => setEscolhendo(null)}
                    disabled={indo}
                    className="w-full text-xs text-[var(--text-muted)] hover:text-[var(--text-secondary)] flex items-center justify-center gap-1 py-1 disabled:opacity-60"
                  >
                    {indo ? <Loader2 className="w-3 h-3 animate-spin" /> : <ArrowLeft className="w-3 h-3" />}
                    {indo ? t("pagar.abrindo") : t("pagar.voltar")}
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => !plan.disabled && handleSubscribe(plan.id)}
                  disabled={plan.disabled || indo || provedores === null}
                  className={`w-full mb-6 ${isFeatured ? "btn-primary" : "btn-secondary"} ${
                    plan.disabled ? "opacity-50 cursor-not-allowed" : ""
                  }`}
                  style={{ justifyContent: "center" }}
                >
                  {indo ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    isFeatured && <Zap className="w-4 h-4" />
                  )}
                  {indo ? t("pagar.abrindo") : t(plan.ctaKey)}
                </button>
              )}

              {/* "Tudo do Pro, e mais" é o que responde de relance a única
                  pergunta que importa aqui: o que este plano tem a mais que o
                  anterior. Sem isso, três colunas quase idênticas obrigam a
                  comparar linha por linha. */}
              {anterior && (
                <p
                  className="text-xs font-semibold uppercase tracking-wide mb-3"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {t("planos.tudoDo", { plano: NOME_DA_FAIXA[anterior] })}
                </p>
              )}

              <ul className="space-y-3">
                {plan.features.map((feat, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm">
                    {feat.included ? (
                      <Check
                        className="w-4 h-4 mt-0.5 shrink-0"
                        style={{ color: "var(--accent-success)" }}
                      />
                    ) : (
                      <span className="w-4 h-4 mt-0.5 shrink-0 text-[var(--text-muted)] text-center">
                        ✗
                      </span>
                    )}
                    <span
                      style={{
                        color: feat.included
                          ? "var(--text-primary)"
                          : "var(--text-muted)",
                      }}
                    >
                      {t(feat.labelKey, feat.valores)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {/* Footer note */}
      <p className="text-center text-xs text-[var(--text-muted)] mt-8">
        {t("planos.garantia")}
      </p>
      <BotaoWhatsapp origem="página de planos" />
    </div>
  );
}
