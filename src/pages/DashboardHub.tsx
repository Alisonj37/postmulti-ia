import { lazy, Suspense } from "react";
import { BarChart3, LayoutDashboard, Loader2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useIdioma } from "@/contexts/IdiomaContext";

const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Analytics = lazy(() => import("@/pages/Analytics"));

type PanelTab = "overview" | "analytics";

function normalizeTab(value: string | null): PanelTab {
  return value === "analytics" ? "analytics" : "overview";
}

function PanelFallback() {
  return (
    <div className="flex min-h-72 items-center justify-center">
      <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
    </div>
  );
}

export default function DashboardHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { t } = useIdioma();
  const tab = normalizeTab(searchParams.get("tab"));

  const selectTab = (next: PanelTab) => {
    const params = new URLSearchParams(searchParams);
    if (next === "overview") {
      params.delete("tab");
    } else {
      params.set("tab", next);
    }
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="mx-auto max-w-[1400px] p-4 sm:p-6">
      <div className="mb-5">
        <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{t("painel.titulo")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("painel.subtitulo")}
        </p>
      </div>

      <div
        className="grid grid-cols-1 gap-2 rounded-xl bg-muted/30 p-1.5 sm:grid-cols-2"
        role="tablist"
        aria-label={t("painel.abas")}
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "overview"}
          onClick={() => selectTab("overview")}
          className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-left transition-all ${
            tab === "overview"
              ? "border-primary bg-primary/10 text-primary"
              : "border-transparent text-muted-foreground hover:border-border hover:bg-accent/30 hover:text-foreground"
          }`}
        >
          <LayoutDashboard className="h-5 w-5 shrink-0" />
          <span>
            <span className="block font-semibold">{t("painel.visaoGeral")}</span>
            <span className="block text-xs font-normal opacity-80">{t("painel.visaoGeralDescricao")}</span>
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === "analytics"}
          onClick={() => selectTab("analytics")}
          className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-left transition-all ${
            tab === "analytics"
              ? "border-primary bg-primary/10 text-primary"
              : "border-transparent text-muted-foreground hover:border-border hover:bg-accent/30 hover:text-foreground"
          }`}
        >
          <BarChart3 className="h-5 w-5 shrink-0" />
          <span>
            <span className="block font-semibold">{t("painel.desempenho")}</span>
            <span className="block text-xs font-normal opacity-80">{t("painel.desempenhoDescricao")}</span>
          </span>
        </button>
      </div>

      <div className="mt-5">
        <Suspense fallback={<PanelFallback />}>
          {tab === "analytics" ? <Analytics embedded /> : <Dashboard embedded />}
        </Suspense>
      </div>
    </div>
  );
}
