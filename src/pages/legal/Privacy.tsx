import LegalPage, { Section, Bullets } from "@/components/LegalPage";
import { Destacado } from "@/components/Destacado";
import { LEGAL, SUBPROCESSORS } from "@/config/legal";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Link } from "react-router-dom";

export default function Privacy() {
  const { t } = useIdioma();

  return (
    <LegalPage
      title={t("priv.titulo")}
      subtitle={t("priv.subtitulo", { app: LEGAL.appName })}
    >
      <p>{t("priv.intro", { app: LEGAL.appName, site: LEGAL.siteUrl })}</p>

      <Section id="responsavel" title={t("priv.s1")}>
        <p>
          <Destacado
            texto={t("priv.s1p", {
              entidade: LEGAL.legalEntity,
              documento: LEGAL.taxId ? t("priv.inscritoSob", { documento: LEGAL.taxId }) : "",
            })}
          />{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>
          .
        </p>
      </Section>

      <Section id="dados" title={t("priv.s2")}>
        <p>{t("priv.s2p")}</p>
        <Bullets
          items={(["priv.s2b1", "priv.s2b2", "priv.s2b3", "priv.s2b4", "priv.s2b5"] as const).map((chave) => (
            <Destacado key={chave} texto={t(chave)} />
          ))}
        />
        <p className="text-[var(--text-muted)]">{t("priv.s2fim")}</p>
      </Section>

      <Section id="uso" title={t("priv.s3")}>
        <Bullets items={(["priv.s3b1", "priv.s3b2", "priv.s3b3", "priv.s3b4", "priv.s3b5"] as const).map((c) => t(c))} />
        <p>
          <Destacado texto={t("priv.s3fim")} />
        </p>
      </Section>

      <Section id="base-legal" title={t("priv.s4")}>
        <p>
          <Destacado texto={t("priv.s4p")} />
        </p>
      </Section>

      <Section id="armazenamento" title={t("priv.s5")}>
        <p>{t("priv.s5p1")}</p>
        <p>{t("priv.s5p2")}</p>
      </Section>

      <Section id="terceiros" title={t("priv.s6")}>
        <p>{t("priv.s6p")}</p>
        <div className="overflow-x-auto rounded-lg border" style={{ borderColor: "var(--border-subtle)" }}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: "var(--border-subtle)" }}>
                <th className="text-left p-3 font-semibold text-[var(--text-primary)]">{t("priv.s6servico")}</th>
                <th className="text-left p-3 font-semibold text-[var(--text-primary)]">{t("priv.s6paraQue")}</th>
              </tr>
            </thead>
            <tbody>
              {SUBPROCESSORS.map((s) => (
                <tr key={s.name} className="border-b last:border-0" style={{ borderColor: "var(--border-subtle)" }}>
                  <td className="p-3 text-[var(--text-primary)] whitespace-nowrap">{s.name}</td>
                  <td className="p-3">{t(s.roleKey)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[var(--text-muted)]">{t("priv.s6fim")}</p>
      </Section>

      <Section id="retencao" title={t("priv.s7")}>
        <p>{t("priv.s7p1")}</p>
        <p>{t("priv.s7p2")}</p>
      </Section>

      <Section id="direitos" title={t("priv.s8")}>
        <p>{t("priv.s8p")}</p>
        <Bullets
          items={(["priv.s8b1", "priv.s8b2", "priv.s8b3", "priv.s8b4", "priv.s8b5", "priv.s8b6"] as const).map((c) => t(c))}
        />
        <p>
          {t("priv.s8fim1")}{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>
          {t("priv.s8fim2")}{" "}
          <Link to="/exclusao-de-dados" className="text-[var(--accent-primary)] hover:underline">
            {t("legal.link.exclusao")}
          </Link>
          .
        </p>
      </Section>

      <Section id="meta" title={t("priv.s9")}>
        <p>
          <Destacado texto={t("priv.s9p")} />
        </p>
      </Section>

      <Section id="menores" title={t("priv.s10")}>
        <p>{t("priv.s10p")}</p>
      </Section>

      <Section id="mudancas" title={t("priv.s11")}>
        <p>{t("priv.s11p")}</p>
      </Section>
    </LegalPage>
  );
}
