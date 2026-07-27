import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Search } from "lucide-react";
import LegalPage from "@/components/LegalPage";
import { LEGAL } from "@/config/legal";

/**
 * As perguntas saíram dos problemas que realmente apareceram usando o app —
 * métrica zerada, escopo do YouTube, LinkedIn pessoal, cota da Cloudflare.
 * Um FAQ inventado no vácuo responde o que ninguém perguntou; estes são os
 * casos que custaram tempo de verdade, então é neles que a resposta rende.
 */
interface QA {
  q: string;
  a: React.ReactNode;
}

interface Group {
  title: string;
  items: QA[];
}

const GROUPS: Group[] = [
  {
    title: "Primeiros passos",
    items: [
      {
        q: "O que o PostMulti IA faz, em uma frase?",
        a: (
          <>
            Cria o conteúdo com inteligência artificial, publica em várias redes de uma vez e mostra as
            métricas de cada conta — tudo no mesmo lugar, sem pular entre ferramentas.
          </>
        ),
      },
      {
        q: "Quais redes sociais são suportadas?",
        a: (
          <>
            Instagram, Facebook, TikTok, YouTube, LinkedIn e Pinterest. Facebook, Instagram, YouTube e
            LinkedIn têm ainda uma conexão <strong>direta</strong>, sem intermediário, nas páginas "Meta
            Business Direto", "YouTube Direto" e "LinkedIn Direto".
          </>
        ),
      },
      {
        q: "Como conecto minhas contas?",
        a: (
          <>
            Em <strong>Canais</strong> você conecta pelo provedor de publicação. Para conexão direta, use
            as páginas específicas de cada rede — cada uma traz o passo a passo de onde pegar o token.
          </>
        ),
      },
      {
        q: "Preciso pagar alguma coisa para começar?",
        a: (
          <>
            Não para gerar imagens: há um motor gratuito da Cloudflare com cota diária. Para gerar texto e
            vídeo você usa suas próprias chaves de API (OpenAI, Kie.ai), e paga direto ao provedor pelo
            que consumir. Nada é cobrado por dentro do app sem você cadastrar uma chave.
          </>
        ),
      },
    ],
  },
  {
    title: "Perfis e organização",
    items: [
      {
        q: "Para que servem os Perfis?",
        a: (
          <>
            Para separar clientes ou marcas. Sem eles, todas as contas caem numa lista só e é fácil
            publicar no perfil errado. Com eles, cada cliente tem as próprias contas, e o seletor no topo
            troca o contexto do aplicativo inteiro de uma vez.
          </>
        ),
      },
      {
        q: "Escolher um perfil vale para tudo?",
        a: (
          <>
            Vale. A escolha fica no servidor, não só no navegador — por isso ela alcança as publicações, a
            geração de conteúdo, o Analytics e também as IAs conectadas via MCP. Um assistente publicando
            pelo MCP mira o mesmo perfil que está selecionado na sua tela.
          </>
        ),
      },
      {
        q: "Uma conta pode estar em dois perfis?",
        a: (
          <>
            Não. Cada conta pertence a um perfil por vez — mover para outro a tira do primeiro. Isso é
            proposital: uma conta em dois lugares tornaria ambíguo em qual cliente o post seria contado.
          </>
        ),
      },
      {
        q: "Se eu excluir um perfil, perco as contas?",
        a: <>Não. Excluir um perfil apenas libera as contas dele, que voltam para "sem perfil". Nenhuma conta é desconectada.</>,
      },
    ],
  },
  {
    title: "Geração de conteúdo com IA",
    items: [
      {
        q: "A geração de imagem é realmente grátis?",
        a: (
          <>
            Sim, dentro de uma cota. O motor gratuito roda na Cloudflare Workers AI, que libera 10.000
            Neurons por dia — algo entre 20 e 50 imagens, dependendo do modelo. A cota renova todo dia às
            21h (horário de Brasília). Se acabar, troque para outro modelo mais leve ou para a Kie.ai
            naquele dia.
          </>
        ),
      },
      {
        q: "Qual modelo de imagem devo escolher?",
        a: (
          <>
            <strong>FLUX.1 schnell</strong> é o padrão: rápido e o que menos gasta da cota.{" "}
            <strong>Lucid Origin</strong> entrega mais qualidade, para quando a imagem é o destaque do
            post. <strong>Phoenix 1.0</strong> segue o prompt mais à risca e escreve texto legível dentro
            da imagem. Os três são gratuitos.
          </>
        ),
      },
      {
        q: "Por que o texto do post vinha cheio de asteriscos?",
        a: (
          <>
            Isso era Markdown — o formato que os modelos usam por hábito. Nenhuma rede social interpreta,
            então os símbolos apareciam literalmente. Hoje o texto é limpo automaticamente antes de chegar
            até você, e há um botão "Limpar formatação" no Criar Post para qualquer texto colado de fora.
          </>
        ),
      },
      {
        q: "Posso publicar o que a IA gerou sem revisar?",
        a: (
          <>
            Não recomendamos. Modelos de IA erram: inventam dados, distorcem imagens e às vezes fogem do
            assunto. A responsabilidade pelo que vai ao ar é sua — revise sempre, principalmente números,
            nomes e datas.
          </>
        ),
      },
      {
        q: "Como coloco legenda nos vídeos?",
        a: (
          <>
            Use a página <strong>Legendar Vídeo</strong>, ou marque a opção de legenda ao republicar. A
            transcrição é automática e a legenda é queimada no vídeo — importante para TikTok, Reels e
            Shorts, onde a maioria assiste sem som.
          </>
        ),
      },
    ],
  },
  {
    title: "Métricas e Analytics",
    items: [
      {
        q: "Por que as métricas aparecem zeradas?",
        a: (
          <>
            Se o aviso amarelo aparecer dizendo que os zeros significam "sem dados", é porque o provedor
            de publicação não está devolvendo métricas — normalmente por limitação do plano contratado
            com ele. Nesse caso, use a seção <strong>"Métricas diretas das redes"</strong>, no topo do
            Analytics: ela lê Facebook, Instagram, YouTube e LinkedIn direto da API de cada um, sem
            depender de plano nenhum.
          </>
        ),
      },
      {
        q: "O YouTube mostra erro 403 no Analytics. O que faço?",
        a: (
          <>
            O token do canal foi gerado só com o escopo de envio (<code>youtube.upload</code>), que publica
            mas não lê estatísticas. Refaça a autorização no OAuth Playground marcando{" "}
            <strong>também</strong> <code>youtube.readonly</code>, e cole o novo Refresh token na página
            YouTube Direto.
          </>
        ),
      },
      {
        q: "Por que o LinkedIn não mostra métricas?",
        a: (
          <>
            Porque o LinkedIn só oferece estatísticas para <strong>Páginas de Empresa</strong>. Perfis
            pessoais não têm endpoint de analytics na API dele — é uma limitação da plataforma, não do
            aplicativo. Conectando uma Página de Empresa, as métricas passam a funcionar sozinhas.
          </>
        ),
      },
      {
        q: "De quanto em quanto tempo os números atualizam?",
        a: (
          <>
            Os dados ficam em cache por 30 minutos para não estourar os limites das APIs. O botão{" "}
            <strong>Atualizar</strong> ignora o cache e busca na hora.
          </>
        ),
      },
    ],
  },
  {
    title: "Automações",
    items: [
      {
        q: "Como funciona o 'comentário vira DM'?",
        a: (
          <>
            Você define palavras-chave e a mensagem de resposta. Quando alguém comenta uma dessas palavras
            num post seu do Instagram, o app envia a mensagem direta automaticamente, com o atraso que
            você configurar. Requer configurar o webhook no painel da Meta.
          </>
        ),
      },
      {
        q: "O repost automático do Instagram não disparou. Por quê?",
        a: (
          <>
            Na primeira execução ele apenas grava uma linha de base do que já existe — senão republicaria
            todo o seu histórico de uma vez. O disparo começa a partir do{" "}
            <strong>próximo post novo</strong>.
          </>
        ),
      },
      {
        q: "O app pode publicar sozinho, sem eu pedir?",
        a: (
          <>
            Só o que você programou: agendamentos que você criou e automações que você ligou. Nenhuma
            publicação acontece sem uma ação ou uma regra sua.
          </>
        ),
      },
    ],
  },
  {
    title: "Conta, dados e segurança",
    items: [
      {
        q: "Meus tokens das redes sociais ficam seguros?",
        a: (
          <>
            Eles ficam no armazenamento do servidor e nunca são enviados ao navegador — todas as chamadas
            às APIs das redes acontecem no lado do servidor. Ao desconectar uma conta, o token é apagado
            imediatamente.
          </>
        ),
      },
      {
        q: "Vocês usam meu conteúdo para treinar IA?",
        a: (
          <>
            Não. Seu conteúdo é usado apenas para executar o que você pediu. Não vendemos dados, não
            criamos perfis para publicidade e não alimentamos modelos com o que você produz. Detalhes na{" "}
            <Link to="/privacidade" className="text-[var(--accent-primary)] hover:underline">
              Política de Privacidade
            </Link>
            .
          </>
        ),
      },
      {
        q: "Como apago tudo?",
        a: (
          <>
            A página de{" "}
            <Link to="/exclusao-de-dados" className="text-[var(--accent-primary)] hover:underline">
              Exclusão de Dados
            </Link>{" "}
            explica as duas formas: apagar por conta própria dentro do app, com efeito imediato, ou
            solicitar a exclusão completa por e-mail.
          </>
        ),
      },
    ],
  },
  {
    title: "Integração com assistentes de IA (MCP)",
    items: [
      {
        q: "O que é a conexão MCP?",
        a: (
          <>
            MCP (Model Context Protocol) é um protocolo aberto para ligar assistentes de IA a
            ferramentas externas. O aplicativo expõe o próprio servidor MCP, então dá para conectar
            o <strong>Claude.ai</strong>, o <strong>Claude Code</strong>, o <strong>ChatGPT</strong>,
            o <strong>Codex</strong> ou qualquer outro cliente compatível. Depois de conectado, você
            pede em linguagem natural — "crie um post sobre X e publique no Instagram" — e o
            assistente executa usando as mesmas funções das telas.
          </>
        ),
      },
      {
        q: "O que o assistente consegue fazer pelo MCP?",
        a: (
          <>
            As mesmas coisas que você faz na interface: publicar, agendar e despublicar; gerar
            imagem, vídeo, narração e legenda; consultar métricas do Analytics; listar e trocar de
            perfil; criar automações de comentário; e rodar as buscas de conteúdo. Nada de exclusivo
            do assistente — ele opera as funções que já existem no aplicativo, com o mesmo perfil
            selecionado.
          </>
        ),
      },
      {
        q: "Adicionei uma função nova mas o assistente não a enxerga.",
        a: (
          <>
            Os clientes MCP guardam a lista de ferramentas no momento em que conectam. Depois de uma
            atualização, é preciso <strong>desconectar e reconectar</strong> o conector para que a lista
            seja buscada de novo.
          </>
        ),
      },
    ],
  },
];

function Item({ qa }: { qa: QA }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b last:border-0" style={{ borderColor: "var(--border-subtle)" }}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-start gap-3 py-3.5 text-left group"
      >
        <ChevronDown
          className={`w-4 h-4 mt-0.5 shrink-0 text-[var(--text-muted)] transition-transform ${open ? "rotate-180" : ""}`}
        />
        <span className="flex-1 font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition">
          {qa.q}
        </span>
      </button>
      {open && <div className="pb-4 pl-7 pr-2 text-[15px] leading-relaxed">{qa.a}</div>}
    </div>
  );
}

export default function Faq() {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();

  // Busca só no texto da pergunta: as respostas são JSX, e varrer nós de React
  // atrás de texto seria frágil. Quem busca no FAQ digita a dúvida, não a
  // resposta que ainda não conhece.
  const groups = term
    ? GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.q.toLowerCase().includes(term)) })).filter(
        (g) => g.items.length > 0
      )
    : GROUPS;

  return (
    <LegalPage
      title="Perguntas frequentes"
      subtitle="As dúvidas que mais aparecem — e as respostas diretas."
    >
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar uma dúvida..."
          className="w-full pl-10 pr-3 py-2.5 rounded-lg text-sm outline-none"
          style={{
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        />
      </div>

      {groups.length === 0 ? (
        <p className="text-center py-8">
          Nenhuma pergunta encontrada para "{query}". Escreva para{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>{" "}
          que respondemos.
        </p>
      ) : (
        groups.map((g) => (
          <section key={g.title}>
            <h2 className="text-lg font-bold text-[var(--text-primary)] mb-1">{g.title}</h2>
            <div>
              {g.items.map((qa) => (
                <Item key={qa.q} qa={qa} />
              ))}
            </div>
          </section>
        ))
      )}

      <div
        className="rounded-xl border p-4 mt-2"
        style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}
      >
        <h3 className="font-semibold text-[var(--text-primary)] mb-1.5">Não achou sua dúvida?</h3>
        <p className="text-sm">
          Escreva para{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>{" "}
          ou use a página de{" "}
          <Link to="/contato" className="text-[var(--accent-primary)] hover:underline">
            Contato
          </Link>
          . Se for um erro, o{" "}
          <Link to="/status" className="text-[var(--accent-primary)] hover:underline">
            Painel de Status
          </Link>{" "}
          mostra se alguma integração está fora do ar.
        </p>
      </div>
    </LegalPage>
  );
}
