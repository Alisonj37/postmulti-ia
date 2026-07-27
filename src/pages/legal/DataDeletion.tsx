import LegalPage, { Section, Bullets } from "@/components/LegalPage";
import { LEGAL } from "@/config/legal";
import { Link } from "react-router-dom";

/**
 * A Meta exige uma URL pública de exclusão de dados para aprovar o App Review,
 * e ela é verificada por um revisor que não tem conta no app. Por isso a
 * página precisa explicar o processo por inteiro sem exigir login.
 */
export default function DataDeletion() {
  const subject = encodeURIComponent("Solicitação de exclusão de dados");
  const body = encodeURIComponent(
    "Olá,\n\nSolicito a exclusão dos meus dados do PostMulti IA.\n\n" +
      "E-mail cadastrado: \n" +
      "Contas conectadas (se souber): \n\n" +
      "Obrigado."
  );

  return (
    <LegalPage
      title="Exclusão de Dados"
      subtitle="Como apagar suas informações do PostMulti IA — por conta própria ou mediante solicitação."
    >
      <p>
        Você pode remover seus dados a qualquer momento. Há duas formas: apagar por conta própria
        dentro do aplicativo, com efeito imediato, ou solicitar a exclusão completa por e-mail.
      </p>

      <Section id="imediato" title="1. Apagar você mesmo, agora">
        <p>
          Estas ações têm efeito imediato e não dependem de nós:
        </p>
        <Bullets
          items={[
            <>
              <strong className="text-[var(--text-primary)]">Desconectar uma rede social.</strong> Vá em{" "}
              <em>Canais</em>, ou nas páginas Meta Business Direto, YouTube Direto e LinkedIn Direto, e
              remova a conta. O token de acesso é apagado do armazenamento na hora, e o aplicativo perde
              qualquer acesso àquela rede.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Remover chaves de API.</strong> Em{" "}
              <em>Configurações</em>, apague as chaves cadastradas (OpenAI, Kie.ai, Cloudinary e outras).
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Excluir publicações e perfis.</strong> Em{" "}
              <em>Perfis</em> você remove agrupamentos de contas; nas páginas de publicação você exclui
              o conteúdo criado.
            </>,
          ]}
        />
      </Section>

      <Section id="completa" title="2. Solicitar a exclusão completa">
        <p>
          Para apagar <strong className="text-[var(--text-primary)]">tudo</strong> — incluindo históricos
          de publicação, registros de erro e qualquer dado residual — envie um e-mail para{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>{" "}
          com o assunto <strong className="text-[var(--text-primary)]">"Solicitação de exclusão de dados"</strong>.
        </p>
        <a
          href={`mailto:${LEGAL.contactEmail}?subject=${subject}&body=${body}`}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-white font-medium text-sm transition hover:opacity-90"
          style={{ background: "var(--gradient-accent)" }}
        >
          Enviar solicitação por e-mail
        </a>
        <p>
          Confirmamos o recebimento em até 5 dias úteis e concluímos a exclusão em até{" "}
          <strong className="text-[var(--text-primary)]">30 dias</strong>, avisando você por e-mail quando
          terminar.
        </p>
      </Section>

      <Section id="o-que-apagamos" title="3. O que é apagado">
        <Bullets
          items={[
            "Tokens de acesso de todas as redes sociais conectadas.",
            "Chaves de API de terceiros cadastradas por você.",
            "Perfis, atribuições de conta e configurações.",
            "Histórico de publicações, automações e registros de erro.",
            "Mídias geradas e hospedadas por nós em seu nome.",
          ]}
        />
      </Section>

      <Section id="o-que-nao-apagamos" title="4. O que NÃO é apagado (e por quê)">
        <p>
          <strong className="text-[var(--text-primary)]">As publicações já feitas nas suas redes.</strong>{" "}
          Um post publicado no seu Instagram ou no seu canal do YouTube pertence à sua conta naquela
          rede, não ao nosso aplicativo — nós não temos como removê-lo depois de apagar o acesso, e
          não seria correto fazê-lo sem seu pedido explícito. Para excluir essas publicações, apague-as
          diretamente na rede social, ou use a função de despublicar no app <em>antes</em> de solicitar
          a exclusão.
        </p>
        <p>
          <strong className="text-[var(--text-primary)]">Dados exigidos por lei.</strong> Se houver
          obrigação legal de retenção, esses registros são mantidos pelo prazo mínimo exigido e
          apagados em seguida.
        </p>
      </Section>

      <Section id="meta" title="5. Para usuários vindos do Facebook ou Instagram">
        <p>
          Se você conectou uma conta da Meta e quer que o aplicativo perca o acesso imediatamente, sem
          esperar por nós, você pode revogar direto na origem: acesse{" "}
          <strong className="text-[var(--text-primary)]">
            Facebook → Configurações e privacidade → Configurações → Aplicativos e sites
          </strong>{" "}
          e remova o {LEGAL.appName}. O acesso é cortado na hora pela própria Meta.
        </p>
        <p>
          Feito isso, envie ainda assim o e-mail acima se quiser que apaguemos os dados já armazenados
          — revogar o acesso impede novas leituras, mas não apaga o que já foi guardado.
        </p>
      </Section>

      <Section id="duvidas" title="6. Dúvidas">
        <p>
          Qualquer pergunta sobre este processo pode ser enviada para{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>
          . Veja também a{" "}
          <Link to="/privacidade" className="text-[var(--accent-primary)] hover:underline">
            Política de Privacidade
          </Link>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
