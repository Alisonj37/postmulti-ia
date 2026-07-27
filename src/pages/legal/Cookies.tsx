import LegalPage, { Section, Bullets } from "@/components/LegalPage";
import { LEGAL } from "@/config/legal";
import { Link } from "react-router-dom";

export default function Cookies() {
  return (
    <LegalPage
      title="Política de Cookies"
      subtitle="O que guardamos no seu navegador, para quê, e como remover."
    >
      <p>
        Esta política complementa a{" "}
        <Link to="/privacidade" className="text-[var(--accent-primary)] hover:underline">
          Política de Privacidade
        </Link>{" "}
        e trata especificamente do que o {LEGAL.appName} armazena no seu navegador.
      </p>

      <Section id="resumo" title="1. Resumo honesto">
        <p>
          O {LEGAL.appName} <strong className="text-[var(--text-primary)]">não usa cookies de
          publicidade, nem de rastreamento, nem de análise comportamental</strong>. Não há Google
          Analytics, pixel do Facebook ou qualquer rastreador de terceiros.
        </p>
        <p>
          Tudo que guardamos é o mínimo para você continuar logado e para o app lembrar das suas
          preferências. É por isso que você não vê um banner de consentimento: não há nada para
          consentir além do estritamente necessário, que a LGPD dispensa de consentimento prévio.
        </p>
      </Section>

      <Section id="quais" title="2. O que exatamente é guardado">
        <div className="overflow-x-auto rounded-lg border" style={{ borderColor: "var(--border-subtle)" }}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: "var(--border-subtle)" }}>
                <th className="text-left p-3 font-semibold text-[var(--text-primary)]">Item</th>
                <th className="text-left p-3 font-semibold text-[var(--text-primary)]">Tipo</th>
                <th className="text-left p-3 font-semibold text-[var(--text-primary)]">Para quê</th>
              </tr>
            </thead>
            <tbody className="align-top">
              <tr className="border-b" style={{ borderColor: "var(--border-subtle)" }}>
                <td className="p-3 text-[var(--text-primary)] whitespace-nowrap">Sessão de acesso</td>
                <td className="p-3 whitespace-nowrap">Cookie essencial</td>
                <td className="p-3">
                  Manter você autenticado entre as páginas. Sem ele, seria preciso digitar a senha a
                  cada clique.
                </td>
              </tr>
              <tr className="border-b" style={{ borderColor: "var(--border-subtle)" }}>
                <td className="p-3 text-[var(--text-primary)] whitespace-nowrap">Preferências</td>
                <td className="p-3 whitespace-nowrap">localStorage</td>
                <td className="p-3">
                  Lembrar escolhas suas, como o modelo de IA selecionado e se as hashtags automáticas
                  estão ligadas.
                </td>
              </tr>
              <tr>
                <td className="p-3 text-[var(--text-primary)] whitespace-nowrap">Chaves de API</td>
                <td className="p-3 whitespace-nowrap">localStorage</td>
                <td className="p-3">
                  Guardar localmente as chaves que você cadastra em Configurações, para reenviá-las ao
                  servidor quando necessário.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="remover" title="3. Como remover">
        <Bullets
          items={[
            <>
              <strong className="text-[var(--text-primary)]">Sair da conta</strong> encerra a sessão e
              descarta o cookie de acesso.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Limpar os dados do site</strong> no navegador
              apaga também as preferências e as chaves guardadas localmente. No Chrome: Configurações →
              Privacidade e segurança → Cookies e outros dados do site.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Bloquear cookies</strong> é possível nas
              configurações do navegador, mas o cookie de sessão é essencial — sem ele, não há como
              fazer login.
            </>,
          ]}
        />
      </Section>

      <Section id="terceiros" title="4. Cookies de terceiros">
        <p>
          Ao conectar uma rede social, o processo de autorização acontece no site da própria rede
          (Facebook, Google, LinkedIn), e essas empresas podem definir os próprios cookies durante o
          login. Isso ocorre no domínio delas e é regido pelas políticas delas, não por esta.
        </p>
      </Section>

      <Section id="mudancas" title="5. Alterações">
        <p>
          Se passarmos a usar qualquer cookie além dos essenciais, esta página será atualizada e um
          aviso de consentimento será exibido antes de qualquer coleta. Dúvidas:{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
