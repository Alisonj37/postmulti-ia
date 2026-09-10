import LegalPage, { Section } from "@/components/LegalPage";
import { Destacado } from "@/components/Destacado";
import { LEGAL } from "@/config/legal";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Link } from "react-router-dom";
import { Mail, ShieldCheck, Trash2, LifeBuoy } from "lucide-react";
import type { ChaveDeTexto } from "@/lib/i18n";

/**
 * Sem formulário, e de propósito: um formulário exigiria um serviço de envio
 * de e-mail que o app não tem, e um botão que parece funcionar mas descarta a
 * mensagem é pior do que nenhum botão. O mailto entrega de verdade.
 *
 * Guarda as CHAVES, e não os textos: constante de módulo é avaliada antes de
 * existir idioma escolhido. O assunto do e-mail vai traduzido junto — quem
 * escreve em inglês espera ver o assunto em inglês na própria caixa de saída.
 */
const CANAIS = [
  { icon: LifeBuoy, titulo: "contato.suporte", texto: "contato.suporteTexto", assunto: "contato.suporteAssunto" },
  { icon: ShieldCheck, titulo: "contato.privacidade", texto: "contato.privacidadeTexto", assunto: "contato.privacidadeAssunto" },
  { icon: Trash2, titulo: "contato.exclusao", texto: "contato.exclusaoTexto", assunto: "contato.exclusaoAssunto" },
  { icon: Mail, titulo: "contato.comercial", texto: "contato.comercialTexto", assunto: "contato.comercialAssunto" },
] as const satisfies readonly {
  icon: unknown;
  titulo: ChaveDeTexto;
  texto: ChaveDeTexto;
  assunto: ChaveDeTexto;
}[];

export default function Contact() {
  const { t } = useIdioma();

  return (
    <LegalPage title={t("contato.titulo")} subtitle={t("contato.subtitulo")}>
      <div className="grid sm:grid-cols-2 gap-4 not-prose">
        {CANAIS.map((canal) => (
          <a
            key={canal.titulo}
            href={`mailto:${LEGAL.contactEmail}?subject=${encodeURIComponent(
              t(canal.assunto, { app: LEGAL.appName }),
            )}`}
            className="rounded-xl border p-4 transition hover:border-[var(--accent-primary)] group"
            style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}
          >
            <canal.icon className="w-5 h-5 text-[var(--accent-primary)] mb-2.5" />
            <h3 className="font-semibold text-[var(--text-primary)] mb-1.5 group-hover:text-[var(--accent-primary)] transition">
              {t(canal.titulo)}
            </h3>
            <p className="text-sm leading-relaxed">{t(canal.texto)}</p>
          </a>
        ))}
      </div>

      <Section id="email" title={t("contato.email")}>
        <p>
          {t("contato.emailP")}{" "}
          <a
            href={`mailto:${LEGAL.contactEmail}`}
            className="text-[var(--accent-primary)] hover:underline font-medium"
          >
            {LEGAL.contactEmail}
          </a>
          .
        </p>
      </Section>

      <Section id="prazos" title={t("contato.prazos")}>
        <p>
          <Destacado texto={t("contato.prazosP1")} />
        </p>
        <p>
          <Destacado texto={t("contato.prazosP2a")} />{" "}
          <Link to="/exclusao-de-dados" className="text-[var(--accent-primary)] hover:underline">
            {t("contato.exclusaoLink")}
          </Link>
          .
        </p>
      </Section>

      <Section id="ajuda-rapida" title={t("contato.ajuda")}>
        <p>
          {t("contato.ajudaA")}{" "}
          <Link to="/status" className="text-[var(--accent-primary)] hover:underline">
            {t("contato.statusLink")}
          </Link>{" "}
          {t("contato.ajudaB")}{" "}
          <Link to="/settings" className="text-[var(--accent-primary)] hover:underline">
            {t("contato.configLink")}
          </Link>{" "}
          {t("contato.ajudaC")}
        </p>
        <p>{t("contato.ajudaErro")}</p>
      </Section>
    </LegalPage>
  );
}
