import LegalPage, { Section, Bullets } from "@/components/LegalPage";
import { Destacado } from "@/components/Destacado";
import { LEGAL } from "@/config/legal";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Link } from "react-router-dom";

/**
 * A Meta exige uma URL pública de exclusão de dados para aprovar o App Review,
 * e ela é verificada por um revisor que não tem conta no app. Por isso a
 * página precisa explicar o processo por inteiro sem exigir login — e, agora,
 * no idioma de quem revisa.
 */
export default function DataDeletion() {
  const { t } = useIdioma();

  // O assunto e o corpo do e-mail acompanham o idioma: um pedido de exclusão
  // escrito em português chegando de quem lê a página em inglês faria a pessoa
  // reescrever tudo à mão — e boa parte desiste nesse ponto.
  const subject = encodeURIComponent(t("del.assunto"));
  const body = encodeURIComponent(t("del.corpoEmail", { app: LEGAL.appName }));

  return (
    <LegalPage title={t("del.titulo")} subtitle={t("del.subtitulo", { app: LEGAL.appName })}>
      <p>{t("del.intro")}</p>

      <Section id="imediato" title={t("del.s1")}>
        <p>{t("del.s1p")}</p>
        <Bullets
          items={(["del.s1b1", "del.s1b2", "del.s1b3"] as const).map((chave) => (
            <Destacado key={chave} texto={t(chave)} />
          ))}
        />
      </Section>

      <Section id="completa" title={t("del.s2")}>
        <p>
          <Destacado texto={t("del.s2p1")} />{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>{" "}
          <Destacado texto={t("del.s2p2")} />
        </p>
        <a
          href={`mailto:${LEGAL.contactEmail}?subject=${subject}&body=${body}`}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-white font-medium text-sm transition hover:opacity-90"
          style={{ background: "var(--gradient-accent)" }}
        >
          {t("del.s2botao")}
        </a>
        <p>
          <Destacado texto={t("del.s2p3")} />
        </p>
      </Section>

      <Section id="o-que-apagamos" title={t("del.s3")}>
        <Bullets items={(["del.s3b1", "del.s3b2", "del.s3b3", "del.s3b4", "del.s3b5"] as const).map((c) => t(c))} />
      </Section>

      <Section id="o-que-nao-apagamos" title={t("del.s4")}>
        <p>
          <Destacado texto={t("del.s4p1")} />
        </p>
        <p>
          <Destacado texto={t("del.s4p2")} />
        </p>
      </Section>

      <Section id="meta" title={t("del.s5")}>
        <p>
          <Destacado texto={t("del.s5p1", { app: LEGAL.appName })} />
        </p>
        <p>{t("del.s5p2")}</p>
      </Section>

      <Section id="duvidas" title={t("del.s6")}>
        <p>
          {t("del.s6p1")}{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>
          {t("del.s6p2")}{" "}
          <Link to="/privacidade" className="text-[var(--accent-primary)] hover:underline">
            {t("legal.link.privacidade")}
          </Link>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
