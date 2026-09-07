import { useState } from "react";
import { Check, Zap } from "lucide-react";
import { toast } from "sonner";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { ChaveDeTexto } from "@/lib/i18n";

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
  features: { labelKey: ChaveDeTexto; included: boolean | ChaveDeTexto }[];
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
      { labelKey: "planos.free.posts", included: true },
      { labelKey: "planos.free.redes", included: true },
      { labelKey: "planos.free.agendamento", included: false },
      { labelKey: "planos.free.ia", included: true },
      { labelKey: "planos.free.analytics", included: "planos.marca.basico" },
      { labelKey: "planos.free.suporte", included: "planos.marca.email" },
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
      { labelKey: "planos.pro.posts", included: true },
      { labelKey: "planos.pro.redes", included: true },
      { labelKey: "planos.pro.agendamento", included: true },
      { labelKey: "planos.pro.ia", included: true },
      { labelKey: "planos.pro.analytics", included: "planos.marca.completo" },
      { labelKey: "planos.pro.suporte", included: "planos.marca.chat" },
    ],
  },
  {
    id: "agency",
    name: "Agency",
    monthly: 149,
    yearly: 1430,
    ctaKey: "planos.ctaAgency",
    features: [
      { labelKey: "planos.agency.posts", included: true },
      { labelKey: "planos.agency.redes", included: true },
      { labelKey: "planos.agency.agendamento", included: true },
      { labelKey: "planos.agency.ia", included: true },
      { labelKey: "planos.agency.analytics", included: "planos.marca.export" },
      { labelKey: "planos.agency.suporte", included: "planos.marca.prioritario" },
    ],
  },
];

export default function Plans() {
  const { t, preco } = useIdioma();
  const [billing, setBilling] = useState<Billing>("monthly");

  const handleSubscribe = (planId: string) => {
    toast.info(t("planos.emBreve", { plano: planId }));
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

              <button
                onClick={() => !plan.disabled && handleSubscribe(plan.id)}
                disabled={plan.disabled}
                className={`w-full mb-6 ${isFeatured ? "btn-primary" : "btn-secondary"} ${
                  plan.disabled ? "opacity-50 cursor-not-allowed" : ""
                }`}
                style={{ justifyContent: "center" }}
              >
                {isFeatured && <Zap className="w-4 h-4" />}
                {t(plan.ctaKey)}
              </button>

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
                      {t(feat.labelKey)}
                      {typeof feat.included === "string" && (
                        <span className="text-[var(--text-secondary)] text-xs ml-1">
                          ({t(feat.included)})
                        </span>
                      )}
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
    </div>
  );
}
