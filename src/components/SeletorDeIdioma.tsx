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
    <div className="flex items-center gap-2" role="group" aria-label={t("idioma.rotulo")}>
      {!compacto && (
        <span className="flex items-center gap-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
          <Globe className="w-3.5 h-3.5" />
          {t("idioma.rotulo")}
        </span>
      )}
      <div
        className="flex gap-0.5 p-0.5 rounded-[var(--radius-sm)]"
        style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)" }}
      >
        {IDIOMAS.map((opcao) => {
          const ativo = opcao.id === idioma;
          return (
            <button
              key={opcao.id}
              type="button"
              onClick={() => definirIdioma(opcao.id)}
              // aria-pressed em vez de só a cor: quem usa leitor de tela
              // precisa saber qual está ativo, e cor não é lida em voz alta.
              aria-pressed={ativo}
              // O botão mostra "EN", mas se anuncia como "English": duas letras
              // não dizem nada a quem está ouvindo a tela em vez de vê-la.
              aria-label={opcao.nome}
              title={opcao.nome}
              className="px-2 py-1 rounded-[var(--radius-sm)] text-[11px] font-semibold tracking-wide transition"
              style={
                ativo
                  ? { background: "var(--gradient-accent)", color: "#fff" }
                  : { color: "var(--text-muted)" }
              }
            >
              {opcao.curto}
            </button>
          );
        })}
      </div>
    </div>
  );
}
