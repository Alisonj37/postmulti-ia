import LegalPage, { Section } from "@/components/LegalPage";
import { LEGAL } from "@/config/legal";
import { Link } from "react-router-dom";
import { Mail, ShieldCheck, Trash2, LifeBuoy } from "lucide-react";

/**
 * Sem formulário, e de propósito: um formulário exigiria um serviço de envio
 * de e-mail que o app não tem, e um botão que parece funcionar mas descarta a
 * mensagem é pior do que nenhum botão. O mailto entrega de verdade.
 */
const CHANNELS = [
  {
    icon: LifeBuoy,
    title: "Suporte e dúvidas",
    text: "Problemas de uso, erros no aplicativo ou dúvidas sobre alguma função.",
    subject: "Suporte — PostMulti IA",
  },
  {
    icon: ShieldCheck,
    title: "Privacidade e LGPD",
    text: "Acesso, correção ou portabilidade dos seus dados, e revogação de consentimento.",
    subject: "Privacidade — solicitação LGPD",
  },
  {
    icon: Trash2,
    title: "Exclusão de dados",
    text: "Remoção completa das suas informações da plataforma.",
    subject: "Solicitação de exclusão de dados",
  },
  {
    icon: Mail,
    title: "Parcerias e comercial",
    text: "Propostas, integrações e uso da ferramenta por agências.",
    subject: "Contato comercial — PostMulti IA",
  },
];

export default function Contact() {
  return (
    <LegalPage
      title="Contato"
      subtitle="Escolha o assunto e escreva direto — respondemos todos os e-mails."
    >
      <div className="grid sm:grid-cols-2 gap-4 not-prose">
        {CHANNELS.map((c) => (
          <a
            key={c.title}
            href={`mailto:${LEGAL.contactEmail}?subject=${encodeURIComponent(c.subject)}`}
            className="rounded-xl border p-4 transition hover:border-[var(--accent-primary)] group"
            style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}
          >
            <c.icon className="w-5 h-5 text-[var(--accent-primary)] mb-2.5" />
            <h3 className="font-semibold text-[var(--text-primary)] mb-1.5 group-hover:text-[var(--accent-primary)] transition">
              {c.title}
            </h3>
            <p className="text-sm leading-relaxed">{c.text}</p>
          </a>
        ))}
      </div>

      <Section id="email" title="E-mail">
        <p>
          Se preferir escrever direto, o endereço é{" "}
          <a
            href={`mailto:${LEGAL.contactEmail}`}
            className="text-[var(--accent-primary)] hover:underline font-medium"
          >
            {LEGAL.contactEmail}
          </a>
          .
        </p>
      </Section>

      <Section id="prazos" title="Prazos de resposta">
        <p>
          Suporte e assuntos comerciais: até <strong className="text-[var(--text-primary)]">2 dias
          úteis</strong>.
        </p>
        <p>
          Solicitações de privacidade previstas na LGPD: até{" "}
          <strong className="text-[var(--text-primary)]">15 dias</strong>. Exclusão completa de dados:
          concluída em até <strong className="text-[var(--text-primary)]">30 dias</strong>, conforme
          descrito na página de{" "}
          <Link to="/exclusao-de-dados" className="text-[var(--accent-primary)] hover:underline">
            Exclusão de Dados
          </Link>
          .
        </p>
      </Section>

      <Section id="ajuda-rapida" title="Antes de escrever, talvez isto resolva">
        <p>
          Muita dúvida se resolve em segundos: o{" "}
          <Link to="/status" className="text-[var(--accent-primary)] hover:underline">
            Painel de Status
          </Link>{" "}
          mostra se alguma integração está com problema, e a página de{" "}
          <Link to="/settings" className="text-[var(--accent-primary)] hover:underline">
            Configurações
          </Link>{" "}
          indica quais chaves de API ainda faltam cadastrar.
        </p>
        <p>
          Se for reportar um erro, ajuda muito incluir: o que você estava fazendo, a mensagem exata que
          apareceu e um print da tela.
        </p>
      </Section>
    </LegalPage>
  );
}
