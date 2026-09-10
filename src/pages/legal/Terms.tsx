import LegalPage, { Section, Bullets } from "@/components/LegalPage";
import { Destacado } from "@/components/Destacado";
import { LEGAL } from "@/config/legal";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Link } from "react-router-dom";

export default function Terms() {
  const { t } = useIdioma();

  return (
    <LegalPage title={t("termos.titulo")} subtitle={t("termos.subtitulo", { app: LEGAL.appName })}>
      <Section id="objeto" title={t("termos.s1")}>
        <p>{t("termos.s1p", { app: LEGAL.appName })}</p>
      </Section>

      <Section id="conta" title={t("termos.s2")}>
        <p>{t("termos.s2p1")}</p>
        <p>{t("termos.s2p2")}</p>
      </Section>

      <Section id="uso-aceitavel" title={t("termos.s3")}>
        <p>{t("termos.s3p")}</p>
        <Bullets
          items={(["termos.s3b1", "termos.s3b2", "termos.s3b3", "termos.s3b4", "termos.s3b5", "termos.s3b6"] as const).map(
            (chave) => t(chave),
          )}
        />
        <p>{t("termos.s3fim")}</p>
      </Section>

      <Section id="conteudo" title={t("termos.s4")}>
        <p>{t("termos.s4p1")}</p>
        <p>{t("termos.s4p2")}</p>
      </Section>

      <Section id="ia" title={t("termos.s5")}>
        <p>{t("termos.s5p")}</p>
        <Bullets
          items={(["termos.s5b1", "termos.s5b2", "termos.s5b3"] as const).map((chave) => (
            <Destacado key={chave} texto={t(chave)} />
          ))}
        />
      </Section>

      <Section id="terceiros" title={t("termos.s6")}>
        <p>
          {t("termos.s6p1a")}{" "}
          <Link to="/privacidade" className="text-[var(--accent-primary)] hover:underline">
            {t("termos.s6link")}
          </Link>
          {t("termos.s6p1b")}
        </p>
        <p>{t("termos.s6p2")}</p>
      </Section>

      <Section id="disponibilidade" title={t("termos.s7")}>
        <p>{t("termos.s7p")}</p>
      </Section>

      <Section id="responsabilidade" title={t("termos.s8")}>
        <p>{t("termos.s8p1")}</p>
        <p>{t("termos.s8p2")}</p>
      </Section>

      <Section id="encerramento" title={t("termos.s9")}>
        <p>
          {t("termos.s9p1a")}{" "}
          <Link to="/exclusao-de-dados" className="text-[var(--accent-primary)] hover:underline">
            {t("termos.s9link")}
          </Link>
          {t("termos.s9p1b")}
        </p>
      </Section>

      <Section id="alteracoes" title={t("termos.s10")}>
        <p>{t("termos.s10p")}</p>
      </Section>

      <Section id="foro" title={t("termos.s11")}>
        <p>{t("termos.s11p1", { foro: LEGAL.jurisdiction })}</p>
        <p>
          {t("termos.duvidas")}{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
