import LegalPage, { Section, Bullets } from "@/components/LegalPage";
import { LEGAL } from "@/config/legal";
import { Link } from "react-router-dom";

export default function Terms() {
  return (
    <LegalPage
      title="Termos de Uso"
      subtitle={`As regras para usar o ${LEGAL.appName}. Ao criar uma conta, você concorda com elas.`}
    >
      <Section id="objeto" title="1. O que é o serviço">
        <p>
          O {LEGAL.appName} é uma ferramenta de gestão de redes sociais. Ele permite criar conteúdo com
          apoio de inteligência artificial, publicar e agendar em várias redes ao mesmo tempo, organizar
          contas por perfil de cliente ou marca, automatizar respostas e acompanhar métricas.
        </p>
      </Section>

      <Section id="conta" title="2. Sua conta">
        <p>
          O acesso é protegido por senha. Você é responsável por mantê-la em sigilo e por tudo que for
          feito através dela. Se suspeitar de acesso indevido, troque a senha imediatamente e nos avise.
        </p>
        <p>
          Você declara ter ao menos 18 anos e possuir autorização para administrar cada conta de rede
          social que conectar ao aplicativo.
        </p>
      </Section>

      <Section id="uso-aceitavel" title="3. Uso aceitável">
        <p>Ao usar o aplicativo, você concorda em NÃO:</p>
        <Bullets
          items={[
            "Publicar conteúdo ilegal, difamatório, discriminatório, violento ou que incite ódio.",
            "Violar direitos autorais, marcas ou direitos de imagem de terceiros.",
            "Enviar spam, mensagens em massa não solicitadas ou praticar engajamento artificial.",
            "Burlar limites de uso das APIs das redes sociais ou violar os termos delas.",
            "Tentar acessar contas, dados ou áreas do sistema que não sejam suas.",
            "Usar o serviço para desinformação deliberada ou para se passar por outra pessoa.",
          ]}
        />
        <p>
          O descumprimento pode levar à suspensão imediata do acesso, sem aviso prévio quando houver
          risco a terceiros.
        </p>
      </Section>

      <Section id="conteudo" title="4. O conteúdo é seu">
        <p>
          Tudo que você cria ou envia pelo aplicativo continua sendo seu. Não reivindicamos propriedade
          sobre seus textos, imagens ou vídeos. Você nos concede apenas a autorização técnica necessária
          para armazenar, processar e transmitir esse conteúdo às redes que você escolheu — sem essa
          autorização, o serviço não teria como publicar nada.
        </p>
        <p>
          Você é o único responsável pelo conteúdo publicado através da ferramenta, inclusive pelo que
          for gerado com auxílio de inteligência artificial.
        </p>
      </Section>

      <Section id="ia" title="5. Conteúdo gerado por inteligência artificial">
        <p>
          O aplicativo usa modelos de IA de terceiros para gerar textos, imagens, vídeos, narrações e
          legendas. Três coisas importantes sobre isso:
        </p>
        <Bullets
          items={[
            <>
              <strong className="text-[var(--text-primary)]">A IA erra.</strong> Textos podem conter
              informações imprecisas e imagens podem sair distorcidas.{" "}
              <strong className="text-[var(--text-primary)]">Revise antes de publicar</strong> — a
              responsabilidade pelo que vai ao ar é sua.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Não garantimos exclusividade.</strong> Modelos
              generativos podem produzir resultados semelhantes para pedidos parecidos, inclusive para
              outros usuários.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Regras das redes.</strong> Algumas
              plataformas exigem identificar conteúdo gerado por IA. Cumprir essa exigência é
              responsabilidade sua.
            </>,
          ]}
        />
      </Section>

      <Section id="terceiros" title="6. Serviços de terceiros">
        <p>
          O aplicativo depende de serviços externos — as APIs das redes sociais e os provedores de IA e
          mídia listados na{" "}
          <Link to="/privacidade" className="text-[var(--accent-primary)] hover:underline">
            Política de Privacidade
          </Link>
          . Não controlamos esses serviços. Se um deles ficar indisponível, mudar suas regras, encerrar
          uma função ou cobrar por ela, o recurso correspondente pode parar de funcionar sem que
          possamos evitar.
        </p>
        <p>
          Chaves de API de terceiros que você cadastra são de sua responsabilidade, inclusive os custos
          de uso cobrados por esses provedores.
        </p>
      </Section>

      <Section id="disponibilidade" title="7. Disponibilidade">
        <p>
          Trabalhamos para manter o serviço no ar, mas não garantimos funcionamento ininterrupto. Pode
          haver interrupções por manutenção, falhas de infraestrutura ou problemas em serviços de
          terceiros. Publicações agendadas dependem da disponibilidade das redes no momento do
          disparo.
        </p>
      </Section>

      <Section id="responsabilidade" title="8. Limitação de responsabilidade">
        <p>
          O serviço é fornecido "no estado em que se encontra". Na máxima extensão permitida pela lei,
          não respondemos por lucros cessantes, perda de dados, perda de alcance ou danos indiretos
          decorrentes do uso ou da indisponibilidade do aplicativo — incluindo publicações que não
          saírem no horário programado por falha de terceiros.
        </p>
        <p>
          Nada nestes termos afasta direitos que a legislação brasileira garante ao consumidor de forma
          irrenunciável.
        </p>
      </Section>

      <Section id="encerramento" title="9. Encerramento">
        <p>
          Você pode parar de usar o serviço a qualquer momento e solicitar a remoção dos seus dados pela
          página de{" "}
          <Link to="/exclusao-de-dados" className="text-[var(--accent-primary)] hover:underline">
            Exclusão de Dados
          </Link>
          . Podemos suspender o acesso em caso de violação destes termos ou de uso que coloque em risco
          a integridade do serviço.
        </p>
      </Section>

      <Section id="alteracoes" title="10. Alterações nestes termos">
        <p>
          Estes termos podem ser atualizados. Mudanças relevantes serão comunicadas dentro do aplicativo,
          e a data no topo desta página indica a última revisão. Continuar usando o serviço após a
          mudança significa aceitá-la.
        </p>
      </Section>

      <Section id="foro" title="11. Lei aplicável">
        <p>
          Estes termos são regidos pelas leis brasileiras. Fica eleito o foro de {LEGAL.jurisdiction} para
          dirimir controvérsias, com renúncia a qualquer outro, por mais privilegiado que seja.
        </p>
        <p>
          Dúvidas sobre estes termos:{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
