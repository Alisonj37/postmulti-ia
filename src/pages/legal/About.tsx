import LegalPage, { Section, Bullets } from "@/components/LegalPage";
import { LEGAL } from "@/config/legal";
import { Link } from "react-router-dom";
import { Sparkles, Layers, BarChart3, Zap } from "lucide-react";

const PILLARS = [
  {
    icon: Sparkles,
    title: "Criar com IA",
    text: "Textos otimizados para cada rede, imagens, vídeos, narração e legendas automáticas — tudo dentro da mesma ferramenta.",
  },
  {
    icon: Layers,
    title: "Publicar em toda parte",
    text: "Instagram, Facebook, TikTok, YouTube, LinkedIn e Pinterest a partir de um único editor, na hora ou agendado.",
  },
  {
    icon: BarChart3,
    title: "Medir de verdade",
    text: "Métricas lidas direto das APIs das redes: seguidores, alcance, curtidas e comentários por conta e por post.",
  },
  {
    icon: Zap,
    title: "Automatizar o repetitivo",
    text: "Comentário que vira mensagem direta, republicação automática e integrações via webhook.",
  },
];

export default function About() {
  return (
    <LegalPage
      title="Sobre nós"
      subtitle={`O ${LEGAL.appName} nasceu de um problema prático: gerenciar várias marcas em várias redes consome mais tempo do que criar o conteúdo em si.`}
    >
      <Section id="proposito" title="Por que existimos">
        <p>
          Quem cuida de redes sociais profissionalmente conhece a rotina: escrever o post numa
          ferramenta, gerar a imagem em outra, legendar o vídeo numa terceira, publicar manualmente em
          cada rede e, no fim do mês, abrir seis painéis diferentes para montar um relatório.
        </p>
        <p>
          O {LEGAL.appName} junta tudo isso num lugar só. A ideia não é substituir quem cria — é tirar da
          frente o trabalho mecânico para sobrar tempo onde ele realmente rende.
        </p>
      </Section>

      <Section id="o-que-fazemos" title="O que a plataforma faz">
        <div className="grid sm:grid-cols-2 gap-4 not-prose">
          {PILLARS.map((p) => (
            <div
              key={p.title}
              className="rounded-xl border p-4"
              style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}
            >
              <p.icon className="w-5 h-5 text-[var(--accent-primary)] mb-2.5" />
              <h3 className="font-semibold text-[var(--text-primary)] mb-1.5">{p.title}</h3>
              <p className="text-sm leading-relaxed">{p.text}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section id="perfis" title="Feito para quem cuida de mais de uma marca">
        <p>
          Agências e profissionais que atendem vários clientes têm um problema específico: as contas de
          todo mundo acabam misturadas na mesma lista. Por isso o {LEGAL.appName} organiza tudo por{" "}
          <strong className="text-[var(--text-primary)]">perfil</strong> — cada cliente ou marca com as
          próprias contas, e um seletor que troca o contexto do aplicativo inteiro de uma vez, incluindo
          as publicações e os relatórios.
        </p>
      </Section>

      <Section id="principios" title="Como trabalhamos">
        <Bullets
          items={[
            <>
              <strong className="text-[var(--text-primary)]">Seus dados são seus.</strong> Não vendemos
              informação, não criamos perfis para publicidade e não usamos seu conteúdo para treinar
              modelos de IA.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Nada é publicado sem você pedir.</strong>{" "}
              Toda publicação parte de uma ação sua ou de um agendamento que você criou.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Erro tem que aparecer.</strong> Quando algo
              falha, a mensagem diz o que aconteceu e o que fazer — em vez de um zero silencioso que
              parece um resultado ruim.
            </>,
            <>
              <strong className="text-[var(--text-primary)]">Você controla os custos.</strong> As chaves
              dos provedores de IA são suas, e há sempre uma opção gratuita disponível para geração de
              imagem.
            </>,
          ]}
        />
      </Section>

      <Section id="contato" title="Fale com a gente">
        <p>
          Sugestão, problema ou proposta de parceria: escreva para{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>{" "}
          ou use a página de{" "}
          <Link to="/contato" className="text-[var(--accent-primary)] hover:underline">
            Contato
          </Link>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
