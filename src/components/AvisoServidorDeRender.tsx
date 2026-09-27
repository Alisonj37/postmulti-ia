import { AlertTriangle } from "lucide-react";
import { useIdioma } from "@/contexts/IdiomaContext";
import { servidorDeRenderDesatualizado } from "../../cf-shared/hyperframes";

/**
 * Avisa quando o render veio de um servidor mais antigo que a tela.
 *
 * Em 2026-09 a tela foi ao ar e o servidor de render ficou duas semanas sem
 * publicar: os vídeos em qualidade alta morriam em 92% e ninguém sabia por
 * quê. O servidor grava a versão dele em cada render; este aviso compara.
 */
export default function AvisoServidorDeRender({ job }: { job: { workerVersion?: string } | null | undefined }) {
  const { t } = useIdioma();
  if (!servidorDeRenderDesatualizado(job)) return null;
  return (
    <div role="alert" className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
      <p>{t("estudio.servidorDesatualizado")}</p>
    </div>
  );
}
