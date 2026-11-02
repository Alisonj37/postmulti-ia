// O seletor de idioma.
//
// Aparece na tela de entrada de propósito, e não só dentro das configurações:
// quem chega do exterior e não lê português precisa conseguir trocar ANTES de
// ter conta — um seletor atrás do login só serve para quem já entrou.
//
// Duas linguagens visuais, mesmo componente: `compacto` para o cabeçalho, onde
// só cabe "PT | EN", e a versão com o rótulo para telas onde há espaço.

import { Globe } from "lucide-react";
import { useIdioma } from "@/contexts/IdiomaContext";
import { IDIOMAS } from "@/lib/i18n";

export default function SeletorDeIdioma({ compacto = false }: { compacto?: boolean }) {
  const { idioma, definirIdioma, t } = useIdioma();

  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={t("idioma.rotulo")}>
      {!compacto && (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground mr-1">
          <Globe className="w-3.5 h-3.5" />
          {t("idioma.rotulo")}
        </span>
      )}
      <div
        className="flex items-center gap-0.5 p-0.5 rounded-lg border border-border/80 bg-accent/20 overflow-x-auto max-w-[280px] sm:max-w-none scrollbar-none"
      >
        {IDIOMAS.map((opcao) => {
          const ativo = opcao.id === idioma;
          const bandeira = "bandeira" in opcao ? opcao.bandeira : "";
          return (
            <button
              key={opcao.id}
              type="button"
              onClick={() => definirIdioma(opcao.id)}
              aria-pressed={ativo}
              aria-label={opcao.nome}
              title={`${opcao.nome} (${opcao.curto})`}
              className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold tracking-wide transition-all shrink-0 flex items-center gap-1 ${
                ativo
                  ? "bg-primary text-primary-foreground shadow-xs font-bold"
                  : "text-muted-foreground hover:text-foreground hover:bg-accent/40"
              }`}
            >
              <span className="text-[12px] leading-none">{bandeira}</span>
              <span>{opcao.curto}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
