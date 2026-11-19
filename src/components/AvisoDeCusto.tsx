import { AlertTriangle, DollarSign, Settings } from "lucide-react";
import { Link } from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox";
import { ehApenasPiso, passaDoTeto, type EstimativaDeGasto } from "../../cf-shared/custoEmDinheiro";

interface AvisoDeCustoProps {
  estimativa: EstimativaDeGasto;
  tetoUsd: number | null;
  autorizadoAcimaDoTeto?: boolean;
  onAutorizarChange?: (checked: boolean) => void;
  rotulo?: string;
}

export function formatarUsd(usd: number): string {
  return `US$ ${usd.toFixed(2).replace(".", ",")}`;
}

/**
 * Mostra quanto a operação estimadamente vai custar na chave do usuário e,
 * quando passa do teto configurado em Configurações, exige confirmação explícita.
 */
export default function AvisoDeCusto({
  estimativa,
  tetoUsd,
  autorizadoAcimaDoTeto = false,
  onAutorizarChange,
  rotulo = "Custo estimado desta geração",
}: AvisoDeCustoProps) {
  const acimaDoTeto = passaDoTeto(estimativa, tetoUsd);
  const piso = ehApenasPiso(estimativa);
  const semDados = estimativa.totalUsd === 0 && piso;

  return (
    <div
      className={`rounded-xl border p-3 text-xs space-y-2 ${
        acimaDoTeto
          ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
          : "border-border bg-accent/20 text-muted-foreground"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <DollarSign className="w-3.5 h-3.5 text-primary shrink-0" />
          <span>{rotulo}:</span>
          <strong className={acimaDoTeto ? "text-amber-300" : "text-foreground"}>
            {semDados
              ? "Sob consulta (modelo sem tabela fixa)"
              : piso
                ? `ao menos ${formatarUsd(estimativa.totalUsd)}`
                : `~${formatarUsd(estimativa.totalUsd)}`}
          </strong>
        </span>

        <div className="flex items-center gap-2 text-[11px]">
          {tetoUsd ? (
            <span className="px-2 py-0.5 rounded-md border border-border bg-background/60">
              Teto: {formatarUsd(tetoUsd)}
            </span>
          ) : (
            <Link
              to="/settings"
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              <Settings className="w-3 h-3" /> Definir teto
            </Link>
          )}
        </div>
      </div>

      {estimativa.conferidoEm && (
        <p className="text-[11px] opacity-80">
          Referência pública conferida em {estimativa.conferidoEm}. A cobrança real acontece na sua chave de API do provedor.
        </p>
      )}

      {acimaDoTeto && tetoUsd && (
        <div className="rounded-lg border border-amber-500/30 bg-background/60 p-2.5 space-y-2">
          <p className="flex items-start gap-1.5 text-amber-300 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Esta geração ({formatarUsd(estimativa.totalUsd)}) ultrapassa o seu teto de {formatarUsd(tetoUsd)}.
            </span>
          </p>
          {onAutorizarChange && (
            <label className="flex items-center gap-2 cursor-pointer text-foreground">
              <Checkbox
                checked={autorizadoAcimaDoTeto}
                onCheckedChange={(v) => onAutorizarChange(Boolean(v))}
              />
              <span>Confirmo gerar mesmo acima do teto configurado</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
