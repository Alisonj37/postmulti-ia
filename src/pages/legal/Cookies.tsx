import LegalPage, { Section, Bullets } from "@/components/LegalPage";
import { Destacado } from "@/components/Destacado";
import { LEGAL } from "@/config/legal";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Link } from "react-router-dom";

export default function Cookies() {
  const { t } = useIdioma();

  // As três linhas da tabela ficam aqui, e não escritas no JSX, porque a
  // tabela é a mesma coisa repetida três vezes — e assim acrescentar um item
  // guardado é acrescentar uma linha, não copiar um bloco de <td>.
  const guardados = [
    { item: "cookies.sessao", tipo: "cookies.cookieEssencial", paraQue: "cookies.sessaoParaQue" },
    { item: "cookies.preferencias", tipo: "localStorage", paraQue: "cookies.preferenciasParaQue" },
    { item: "cookies.chaves", tipo: "localStorage", paraQue: "cookies.chavesParaQue" },
  ] as const;

  return (
    <LegalPage title={t("cookies.titulo")} subtitle={t("cookies.subtitulo")}>
      <p>
        {t("cookies.introA")}{" "}
        <Link to="/privacidade" className="text-[var(--accent-primary)] hover:underline">
          {t("cookies.introLink")}
        </Link>{" "}
        {t("cookies.introB", { app: LEGAL.appName })}
      </p>

      <Section id="resumo" title={t("cookies.s1")}>
        <p>
          <Destacado texto={t("cookies.s1p1", { app: LEGAL.appName })} />
        </p>
        <p>{t("cookies.s1p2")}</p>
      </Section>

      <Section id="quais" title={t("cookies.s2")}>
        <div className="overflow-x-auto rounded-lg border" style={{ borderColor: "var(--border-subtle)" }}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: "var(--border-subtle)" }}>
                <th className="text-left p-3 font-semibold text-[var(--text-primary)]">{t("cookies.colItem")}</th>
                <th className="text-left p-3 font-semibold text-[var(--text-primary)]">{t("cookies.colTipo")}</th>
                <th className="text-left p-3 font-semibold text-[var(--text-primary)]">{t("cookies.colParaQue")}</th>
              </tr>
            </thead>
            <tbody className="align-top">
              {guardados.map((linha, indice) => (
                <tr
                  key={linha.item}
                  className={indice < guardados.length - 1 ? "border-b" : undefined}
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <td className="p-3 text-[var(--text-primary)] whitespace-nowrap">{t(linha.item)}</td>
                  {/* localStorage é nome próprio de tecnologia: não traduz. */}
                  <td className="p-3 whitespace-nowrap">
                    {linha.tipo === "localStorage" ? linha.tipo : t(linha.tipo)}
                  </td>
                  <td className="p-3">{t(linha.paraQue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="remover" title={t("cookies.s3")}>
        <Bullets
          items={(["cookies.s3b1", "cookies.s3b2", "cookies.s3b3"] as const).map((chave) => (
            <Destacado key={chave} texto={t(chave)} />
          ))}
        />
      </Section>

      <Section id="terceiros" title={t("cookies.s4")}>
        <p>{t("cookies.s4p")}</p>
      </Section>

      <Section id="mudancas" title={t("cookies.s5")}>
        <p>
          {t("cookies.s5p")}{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
