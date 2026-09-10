import LegalPage, { Section, Bullets } from "@/components/LegalPage";
import { Destacado } from "@/components/Destacado";
import { LEGAL } from "@/config/legal";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Link } from "react-router-dom";
import { Sparkles, Layers, BarChart3, Zap } from "lucide-react";
import type { ChaveDeTexto } from "@/lib/i18n";

// A constante guarda a CHAVE, não o texto: ela é avaliada quando o módulo
// carrega, e ali não existe hook nem idioma escolhido. Quem resolve é o
// render, que sabe em que língua a pessoa está lendo.
const PILARES = [
  { icon: Sparkles, titulo: "sobre.pilar1", texto: "sobre.pilar1texto" },
  { icon: Layers, titulo: "sobre.pilar2", texto: "sobre.pilar2texto" },
  { icon: BarChart3, titulo: "sobre.pilar3", texto: "sobre.pilar3texto" },
  { icon: Zap, titulo: "sobre.pilar4", texto: "sobre.pilar4texto" },
] as const satisfies readonly { icon: unknown; titulo: ChaveDeTexto; texto: ChaveDeTexto }[];

export default function About() {
  const { t } = useIdioma();

  return (
    <LegalPage title={t("sobre.titulo")} subtitle={t("sobre.subtitulo", { app: LEGAL.appName })}>
      <Section id="proposito" title={t("sobre.s1")}>
        <p>{t("sobre.s1p1")}</p>
        <p>{t("sobre.s1p2", { app: LEGAL.appName })}</p>
      </Section>

      <Section id="o-que-fazemos" title={t("sobre.s2")}>
        <div className="grid sm:grid-cols-2 gap-4 not-prose">
          {PILARES.map((pilar) => (
            <div
              key={pilar.titulo}
              className="rounded-xl border p-4"
              style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}
            >
              <pilar.icon className="w-5 h-5 text-[var(--accent-primary)] mb-2.5" />
              <h3 className="font-semibold text-[var(--text-primary)] mb-1.5">{t(pilar.titulo)}</h3>
              <p className="text-sm leading-relaxed">{t(pilar.texto)}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section id="perfis" title={t("sobre.s3")}>
        <p>
          <Destacado texto={t("sobre.s3p", { app: LEGAL.appName })} />
        </p>
      </Section>

      <Section id="principios" title={t("sobre.s4")}>
        <Bullets
          items={(["sobre.s4b1", "sobre.s4b2", "sobre.s4b3", "sobre.s4b4"] as const).map((chave) => (
            <Destacado key={chave} texto={t(chave)} />
          ))}
        />
      </Section>

      <Section id="contato" title={t("sobre.s5")}>
        <p>
          {t("sobre.s5a")}{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>{" "}
          {t("sobre.s5b")}{" "}
          <Link to="/contato" className="text-[var(--accent-primary)] hover:underline">
            {t("sobre.s5link")}
          </Link>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
