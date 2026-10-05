import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useIdioma } from "@/contexts/IdiomaContext";
import { servidorAtualDeRenderPrecisaAtencao, type RenderServerHealth } from "../../cf-shared/hyperframes";
import { getRenderServerHealth } from "@/services/hyperframesService";

export default function AvisoServidorDeRender() {
  const { t } = useIdioma();
  const [health, setHealth] = useState<RenderServerHealth | null>(null);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const current = await getRenderServerHealth();
        if (active) setHealth(current);
      } catch {
        if (active) setHealth(null);
      }
    };

    void check();
    const interval = window.setInterval(() => void check(), 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  if (!servidorAtualDeRenderPrecisaAtencao(health)) return null;
  const message = health?.available
    ? t("estudio.servidorDesatualizado")
    : t("estudio.servidorIndisponivel");

  return (
    <div role="alert" className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
      <p>{message}</p>
    </div>
  );
}
