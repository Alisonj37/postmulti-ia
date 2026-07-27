import LegalPage, { Section, Bullets } from "@/components/LegalPage";
import { LEGAL, SUBPROCESSORS } from "@/config/legal";
import { Link } from "react-router-dom";

export default function Privacy() {
  return (
    <LegalPage
      title="Política de Privacidade"
      subtitle={`Como o ${LEGAL.appName} coleta, usa, armazena e protege os seus dados.`}
    >
      <p>
        Esta política explica, em linguagem direta, o que o {LEGAL.appName} faz com os seus dados.
        Ela se aplica ao aplicativo disponível em {LEGAL.siteUrl} e a todas as integrações com redes
        sociais feitas por ele.
      </p>

      <Section id="responsavel" title="1. Quem é o responsável">
        <p>
          O responsável pelo tratamento dos seus dados (controlador, nos termos da LGPD —
          Lei nº 13.709/2018) é <strong className="text-[var(--text-primary)]">{LEGAL.legalEntity}</strong>
          {LEGAL.taxId && `, inscrito sob ${LEGAL.taxId}`}. Para qualquer assunto relacionado a
          privacidade, o canal é{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>
          .
        </p>
      </Section>

      <Section id="dados" title="2. Quais dados são coletados">
        <p>Só coletamos o necessário para o app funcionar. Concretamente:</p>
        <Bullets
          items={[
            <>
              <strong className="text-[var(--text-primary)]">Credenciais de acesso às redes sociais.</strong>{" "}
              Tokens de acesso do Facebook, Instagram, YouTube, LinkedIn, TikTok e Pinterest que você
              autoriza. São usados exclusivamente para publicar e ler métricas em seu nome.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Conteúdo que você cria.</strong> Textos,
              imagens, vídeos, legendas e agendamentos que você produz ou envia ao app.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Métricas das suas publicações.</strong>{" "}
              Curtidas, comentários, compartilhamentos, alcance e seguidores, lidos das APIs das redes.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Chaves de API de terceiros.</strong> As
              chaves que você cadastra em Configurações (OpenAI, Kie.ai, Cloudinary e outras), guardadas
              para que o app possa usá-las em seu nome.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Dados técnicos de operação.</strong> Registros
              de erros e de publicações, usados para diagnosticar problemas.
            </>,
          ]}
        />
        <p className="text-[var(--text-muted)]">
          Não coletamos dados de navegação para publicidade, não usamos rastreadores de terceiros e não
          criamos perfis comportamentais.
        </p>
      </Section>

      <Section id="uso" title="3. Para que usamos">
        <Bullets
          items={[
            "Publicar e agendar conteúdo nas contas que você conectou.",
            "Gerar textos, imagens, vídeos e legendas com inteligência artificial, quando você solicita.",
            "Exibir as métricas das suas publicações no painel de Analytics.",
            "Executar as automações que você configurar, como responder comentários por mensagem direta.",
            "Manter o serviço no ar e corrigir falhas.",
          ]}
        />
        <p>
          <strong className="text-[var(--text-primary)]">O que nunca fazemos:</strong> vender seus dados,
          compartilhá-los para publicidade de terceiros, ou publicar qualquer coisa sem que você tenha
          pedido ou programado.
        </p>
      </Section>

      <Section id="base-legal" title="4. Base legal (LGPD)">
        <p>
          O tratamento se apoia no <strong className="text-[var(--text-primary)]">consentimento</strong>{" "}
          que você dá ao conectar cada conta e ao cadastrar cada chave, e na{" "}
          <strong className="text-[var(--text-primary)]">execução do contrato</strong> — sem tratar esses
          dados, o serviço que você contratou simplesmente não funciona.
        </p>
      </Section>

      <Section id="armazenamento" title="5. Onde os dados ficam">
        <p>
          Os dados ficam na infraestrutura da Cloudflare, em um banco de chave-valor (Workers KV)
          associado à sua instalação do aplicativo. As mídias que você gera podem ser hospedadas na
          Cloudinary para poderem ser buscadas pelas redes sociais no momento da publicação.
        </p>
        <p>
          O acesso ao aplicativo é protegido por senha, e as chamadas às APIs das redes acontecem sempre
          no servidor — os tokens não trafegam para o navegador.
        </p>
      </Section>

      <Section id="terceiros" title="6. Com quem compartilhamos">
        <p>
          Apenas com os serviços necessários para entregar cada função, e somente o dado necessário
          para aquela função:
        </p>
        <div className="overflow-x-auto rounded-lg border" style={{ borderColor: "var(--border-subtle)" }}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: "var(--border-subtle)" }}>
                <th className="text-left p-3 font-semibold text-[var(--text-primary)]">Serviço</th>
                <th className="text-left p-3 font-semibold text-[var(--text-primary)]">Para quê</th>
              </tr>
            </thead>
            <tbody>
              {SUBPROCESSORS.map((s) => (
                <tr key={s.name} className="border-b last:border-0" style={{ borderColor: "var(--border-subtle)" }}>
                  <td className="p-3 text-[var(--text-primary)] whitespace-nowrap">{s.name}</td>
                  <td className="p-3">{s.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[var(--text-muted)]">
          Alguns desses serviços operam fora do Brasil. Ao usar o aplicativo, você concorda com a
          transferência internacional dos dados estritamente necessários para essas funções.
        </p>
      </Section>

      <Section id="retencao" title="7. Por quanto tempo guardamos">
        <p>
          Enquanto sua conta estiver ativa. Os registros de publicações e de erros são limitados aos
          últimos 200 eventos, e as amostras de disponibilidade aos últimos 30 dias — o que passa disso
          é descartado automaticamente.
        </p>
        <p>
          Ao desconectar uma rede social, o token correspondente é apagado imediatamente do
          armazenamento.
        </p>
      </Section>

      <Section id="direitos" title="8. Os seus direitos">
        <p>A LGPD garante a você, a qualquer momento:</p>
        <Bullets
          items={[
            "Confirmar se tratamos seus dados e acessar quais são.",
            "Corrigir dados incompletos ou desatualizados.",
            "Solicitar a exclusão dos dados tratados com base no seu consentimento.",
            "Revogar o consentimento, desconectando as contas dentro do app.",
            "Pedir a portabilidade dos dados para outro fornecedor.",
            "Saber com quais terceiros compartilhamos seus dados — a tabela acima é essa resposta.",
          ]}
        />
        <p>
          Para exercer qualquer um deles, escreva para{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>
          . Respondemos em até 15 dias. Para apagar tudo de uma vez, veja a página de{" "}
          <Link to="/exclusao-de-dados" className="text-[var(--accent-primary)] hover:underline">
            Exclusão de Dados
          </Link>
          .
        </p>
      </Section>

      <Section id="meta" title="9. Uso dos dados das plataformas conectadas">
        <p>
          O aplicativo segue as políticas de plataforma da Meta, do Google e do LinkedIn. Os dados
          obtidos das APIs dessas empresas são usados <strong className="text-[var(--text-primary)]">
          somente</strong> para exibir a você as funções do aplicativo — publicar, agendar e mostrar
          métricas das suas próprias contas. Esses dados não são vendidos, não são usados para treinar
          modelos de inteligência artificial e não são transferidos para corretores de dados.
        </p>
      </Section>

      <Section id="menores" title="10. Menores de idade">
        <p>
          O aplicativo não se destina a menores de 18 anos e não coletamos intencionalmente dados de
          crianças ou adolescentes.
        </p>
      </Section>

      <Section id="mudancas" title="11. Mudanças nesta política">
        <p>
          Se esta política mudar de forma relevante, a data de atualização no topo será alterada e
          avisaremos dentro do aplicativo. Recomendamos revisá-la periodicamente.
        </p>
      </Section>
    </LegalPage>
  );
}
