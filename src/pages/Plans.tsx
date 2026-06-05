import { useState } from "react";
import { Check, Zap } from "lucide-react";
import { toast } from "sonner";

type Billing = "monthly" | "yearly";

interface Plan {
  id: string;
  name: string;
  monthly: number;
  yearly: number;
  featured?: boolean;
  cta: string;
  disabled?: boolean;
  features: { label: string; included: boolean | string }[];
}

const PLANS: Plan[] = [
  {
    id: "free",
    name: "Gratuito",
    monthly: 0,
    yearly: 0,
    cta: "Plano atual",
    disabled: true,
    features: [
      { label: "10 posts/mês", included: true },
      { label: "2 redes sociais", included: true },
      { label: "Agendamento", included: false },
      { label: "5 posts IA/mês", included: true },
      { label: "Analytics básico", included: "Básico" },
      { label: "Suporte por email", included: "Email" },
    ],
  },
  {
    id: "pro",
    name: "Pro",
    monthly: 49,
    yearly: 470,
    featured: true,
    cta: "Assinar Pro →",
    features: [
      { label: "500 posts/mês", included: true },
      { label: "7 redes sociais", included: true },
      { label: "Agendamento ilimitado", included: true },
      { label: "100 posts IA/mês", included: true },
      { label: "Analytics completo", included: "Completo" },
      { label: "Suporte por chat", included: "Chat" },
    ],
  },
  {
    id: "agency",
    name: "Agency",
    monthly: 149,
    yearly: 1430,
    cta: "Assinar Agency →",
    features: [
      { label: "Posts ilimitados", included: true },
      { label: "7 redes sociais", included: true },
      { label: "Agendamento ilimitado", included: true },
      { label: "IA ilimitada", included: true },
      { label: "Analytics + exportação", included: "+ Export" },
      { label: "Suporte prioritário", included: "Prioritário" },
    ],
  },
];

export default function Plans() {
  const [billing, setBilling] = useState<Billing>("monthly");

  const handleSubscribe = (planId: string) => {
    toast.info(`Em breve: assinatura do plano ${planId}`);
  };

  return (
    <div className="max-w-[1200px] mx-auto py-8 px-4">
      {/* Header */}
      <div className="text-center mb-10">
        <h1
          className="text-[32px] sm:text-[40px] font-bold mb-3"
          style={{ fontFamily: "var(--font-display)", color: "var(--text-primary)" }}
        >
          Escolha seu plano
        </h1>
        <p className="text-[var(--text-secondary)] text-base mb-6">
          Sem contratos. Cancele quando quiser.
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
            Mensal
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
            Anual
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
                {plan.name}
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
                    R${price}
                  </span>
                  <span className="text-sm text-[var(--text-secondary)]">/mês</span>
                </div>
                {billing === "yearly" && plan.yearly > 0 && (
                  <p
                    className="text-xs text-[var(--text-muted)] mt-1"
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    R${plan.yearly} cobrado anualmente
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
                {plan.cta}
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
                      {feat.label}
                      {typeof feat.included === "string" && (
                        <span className="text-[var(--text-secondary)] text-xs ml-1">
                          ({feat.included})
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
        Todos os planos incluem garantia de 7 dias. Pagamento seguro processado em moeda local.
      </p>
    </div>
  );
}
