import { useEffect, useState } from "react";
import { AlertTriangle, ShieldAlert, X, Settings } from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  clearProviderQuotaAlert,
  subscribeProviderQuotaAlert,
  type ProviderQuotaAlertPayload,
} from "@/services/aiService";

export function ProviderQuotaAlert() {
  const [alert, setAlert] = useState<ProviderQuotaAlertPayload | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    return subscribeProviderQuotaAlert((next) => {
      setAlert(next);
    });
  }, []);

  if (!alert) return null;

  const isRateLimit =
    alert.code === "RATE_LIMIT_EXCEEDED" ||
    alert.code === "TASK_TOKEN_QUOTA" ||
    alert.code === "TASK_RATE_LIMIT" ||
    alert.code === "USER_TOKEN_QUOTA" ||
    alert.code === "USER_RATE_LIMIT";

  return (
    <div
      role="alert"
      className="mx-3 mt-3 rounded-xl border border-amber-500/40 bg-amber-950/90 px-4 py-3 text-amber-100 shadow-lg backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-lg bg-amber-500/20 p-2 text-amber-400">
            {isRateLimit ? <ShieldAlert className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
          </div>
          <div className="space-y-1 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center gap-2 font-semibold text-amber-200">
              <span>
                {isRateLimit
                  ? `Bloqueio de Cota / Rate Limit (${alert.providerLabel})`
                  : `Alerta de Cota do Provedor Selecionado (${alert.providerLabel})`}
              </span>
              <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                Fallback Automático Desativado
              </span>
              {alert.retryAfterSeconds ? (
                <span className="rounded bg-black/30 px-2 py-0.5 text-[11px] text-amber-300">
                  Aguarde ~{alert.retryAfterSeconds}s
                </span>
              ) : null}
            </div>
            <p className="leading-relaxed text-amber-100/90">{alert.message}</p>
            <p className="text-[11px] text-amber-300/80">
              Proteção ativa: o PostMulti IA utilizou estritamente o provedor <strong>{alert.providerLabel}</strong> e não consumiu créditos de nenhum outro provedor.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              clearProviderQuotaAlert();
              navigate("/settings");
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/20 px-2.5 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/30"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>APIs / Provedor</span>
          </button>
          <button
            type="button"
            onClick={() => clearProviderQuotaAlert()}
            aria-label="Fechar alerta"
            className="rounded-lg p-1.5 text-amber-300 hover:bg-amber-500/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
