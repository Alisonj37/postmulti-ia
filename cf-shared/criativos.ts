// Robô de Criativos: foto de produto vira anúncio.
//
// ===================== DE ONDE ISTO VEIO =====================
//
// Os prompts abaixo foram portados de uma plataforma em Python (VideFlow), que
// por sua vez os extraiu de fluxos n8n rodados em produção. Não são invenção
// nossa, e essa procedência importa: prompt de anúncio que já rodou contra
// clientes reais vale mais que prompt bonito escrito do zero.
//
// O que NÃO veio junto foi o código — aquela plataforma roda FastAPI, Celery e
// PostgreSQL, que não existem no Cloudflare. O que atravessou foi a ENGENHARIA
// DE PROMPT, que é o ativo de verdade.
//
// ===================== POR QUE ISTO É DIFERENTE DO HYPERFRAMES =====================
//
// O HyperFrames parte de um TEMA e inventa as cenas. Aqui se parte de uma FOTO
// DE PRODUTO que já existe, e o objetivo é vender aquele produto. São públicos
// diferentes: um é conteúdo, o outro é anúncio.
//
// Tudo aqui é função pura — sem rede, sem React — porque o valor está nas
// frases e nas regras, e frase se testa lendo, não rodando.

/** Os estilos de criativo. `guia` entra no prompt do modelo, em português. */
export interface EstiloDeCriativo {
  id: string;
  /** Chave do rótulo na tela. */
  nome: string;
  /** O que o modelo lê. Portado da fonte, sem reescrever. */
  guia: string;
}

export const ESTILOS_DE_CRIATIVO: EstiloDeCriativo[] = [
  {
    id: "auto",
    nome: "criativos.estilo.auto",
    guia:
      "**Auto Style**\n" +
      "Gere automaticamente estilos complementares entre UGC, Showcase, lifestyle, ecommerce ou " +
      "profissional, variando iluminação, enquadramento e composição para máxima diversidade visual.",
  },
  {
    id: "ugc",
    nome: "criativos.estilo.ugc",
    guia:
      "**UGC Style**\n" +
      "Foco em autenticidade e naturalidade. Simule fotos tiradas com celular, iluminação suave, " +
      "fundo realista e pessoa segurando ou usando o produto de forma espontânea.",
  },
  {
    id: "pro",
    nome: "criativos.estilo.pro",
    guia:
      "**Pro Style**\n" +
      "Estilo cinematográfico ou editorial. Use iluminação elaborada, contraste controlado " +
      "e composição de alto padrão. Pode incluir personagem ou ser só produto.",
  },
  {
    id: "showcase",
    nome: "criativos.estilo.showcase",
    guia:
      "**Showcase Style**\n" +
      "Foco no produto isolado, fundo limpo, iluminação de estúdio e textura detalhada. " +
      "Mostre o produto como estrela principal, ressaltando acabamento e qualidade.",
  },
  {
    id: "comparacao",
    nome: "criativos.estilo.comparacao",
    guia:
      "**Comparison Style (Antes/Depois)**\n" +
      "Crie contraste visual claro entre duas versões do mesmo cenário para evidenciar " +
      "benefício/transformação do produto.",
  },
];

export function estiloDeCriativo(id: string): EstiloDeCriativo {
  return ESTILOS_DE_CRIATIVO.find((e) => e.id === id) ?? ESTILOS_DE_CRIATIVO[0];
}

/**
 * O prompt que o GPT-4o Vision recebe junto da foto.
 *
 * Repare no que ele extrai: não é "descreva a imagem" — é `persona`,
 * `beneficio_visual`, `cenario_ideal`, `estilo_recomendado`. É análise de
 * MARKETING, não de imagem, e é isso que faz o prompt seguinte gerar anúncio
 * em vez de foto bonita.
 */
export const PROMPT_ANALISE_DO_PRODUTO = `Você é um analista visual especializado em imagens de produtos e personagens, com foco em criação de conteúdo estático (anúncios, posts, banners ou thumbnails).

Seu objetivo é analisar a imagem abaixo e retornar APENAS JSON com informações úteis para design, branding e marketing.

TAREFAS

1) Classifique o conteúdo visual:
   - tipo: "produto" | "personagem" | "ambos" | "outro"

2) Se houver produto:
   - nome_aparente (string ou null)
   - marca_visivel (string ou null)
   - paleta_cores: até 3 cores hex dominantes
   - background: cor/textura do fundo
   - categoria: ex: suplemento, cosmético, eletrônico

3) Se houver personagem:
   - genero_aparente: masculino | feminino | neutro | null
   - faixa_etaria_aparente: string ex "25-35 anos"
   - expressao: string ex "sorrindo"

4) Sempre retorne:
   - beneficio_visual: o que o produto/imagem comunica visualmente
   - persona: quem compraria esse produto
   - estilo_recomendado: UGC | Pro | Showcase | Lifestyle | Comparação

Retorne APENAS JSON válido.`;

export interface AnaliseDoProduto {
  tipo?: string;
  nome_aparente?: string | null;
  marca_visivel?: string | null;
  paleta_cores?: string[];
  categoria?: string;
  beneficio_visual?: string;
  persona?: string;
  estilo_recomendado?: string;
  /** O texto cru, quando o modelo não devolveu JSON. */
  bruto?: string;
}

/**
 * Lê a resposta da análise.
 *
 * Tolerante de propósito: o modelo às vezes embrulha o JSON em ```json, e uma
 * análise que falha aqui derrubaria o criativo inteiro por causa de três
 * caracteres. Sem JSON, o texto cru segue em `bruto` — o prompt seguinte ainda
 * consegue usar, e é melhor que parar.
 */
export function lerAnaliseDoProduto(cru: string): AnaliseDoProduto {
  const limpo = cru.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    const objeto = JSON.parse(limpo);
    return objeto && typeof objeto === "object" ? (objeto as AnaliseDoProduto) : { bruto: cru };
  } catch {
    return { bruto: cru };
  }
}

/** Quantas imagens dá para pedir de uma vez. */
export const MINIMO_DE_IMAGENS = 1;
export const MAXIMO_DE_IMAGENS = 6;

/**
 * O teto não é arbitrário: cada imagem é uma chamada paga à conta do cliente,
 * e uma geração de vinte imagens por engano é uma fatura que ele não esperava.
 */
export function quantidadeValida(bruto: unknown): number {
  const n = Math.floor(Number(bruto));
  if (!Number.isFinite(n)) return MINIMO_DE_IMAGENS;
  return Math.min(MAXIMO_DE_IMAGENS, Math.max(MINIMO_DE_IMAGENS, n));
}

export interface PedidoDeCriativo {
  detalheDoProduto: string;
  analise: AnaliseDoProduto;
  formato: string;
  quantidade: number;
  estilo: string;
  instrucaoPropria?: string;
}

/**
 * O que todo anúncio respeita, qualquer que seja o estilo.
 *
 * Sem isto o modelo "melhorava" o produto: trocava o rótulo, inventava uma
 * marca, escrevia preço e slogan dentro da imagem — e prometia resultado de
 * saúde que a Meta e o TikTok recusam no anúncio. Bonito e errado é o pior
 * resultado, porque ninguém percebe olhando a tela.
 */
export const REGRAS_DO_ANUNCIO = [
  "REGRAS PARA TODOS OS PROMPTS:",
  "- A foto enviada é a REFERÊNCIA do produto. Cada prompt deve começar com \"The exact product from the reference image\" e mandar manter embalagem, rótulo, logotipo, cores e formato idênticos. Nunca redesenhe, renomeie nem troque a marca.",
  "- Não escreva texto, preço, slogan, selo ou logotipo inventado dentro da imagem, a não ser que as instruções do usuário peçam.",
  "- Nada de promessa de saúde, emagrecimento, cura, renda ou resultado garantido. No estilo Antes/Depois, mostre a mudança no ambiente ou na situação, nunca no corpo de uma pessoa.",
  "- Pessoas, quando houver, aparecem de forma natural e realista, com mãos e rostos bem formados.",
  "- Em cada item, `descricao` é uma frase curta em português dizendo o que a imagem mostra.",
].join("\n");

/**
 * O prompt que pede os prompts.
 *
 * Duas coisas que vieram da fonte e que eu manteria mesmo se fossem minhas:
 *
 * 1. Os prompts de imagem saem em INGLÊS, mesmo com a conversa em português.
 *    Os modelos de imagem foram treinados majoritariamente em inglês, e pedir
 *    em português produz resultado pior — não é preferência, é como eles são.
 *
 * 2. A análise do produto entra INTEIRA no pedido. É o que liga a foto que a
 *    pessoa enviou ao prompt gerado: sem ela, sai um anúncio genérico de
 *    "um produto", que é exatamente o que não vende.
 */
export function promptDosCriativos(pedido: PedidoDeCriativo): string {
  const estilo = estiloDeCriativo(pedido.estilo);
  const instrucao = pedido.instrucaoPropria?.trim();

  return [
    "Você é um especialista em criação de prompts para imagens de produto para anúncios em redes sociais.",
    "Seu objetivo é criar prompts visuais detalhados EM INGLÊS para geração de imagens com IA.",
    "",
    "ESTILO SELECIONADO:",
    estilo.guia,
    ...(instrucao ? ["", `INSTRUÇÕES OBRIGATÓRIAS DO USUÁRIO: ${instrucao}`] : []),
    "",
    `Crie ${pedido.quantidade} prompt(s) de imagem para este produto:`,
    "",
    `Formato: ${pedido.formato}`,
    `Detalhes: ${pedido.detalheDoProduto || "(não informado)"}`,
    "",
    "Análise visual do produto:",
    JSON.stringify(pedido.analise, null, 2),
    "",
    REGRAS_DO_ANUNCIO,
    "",
    "Retorne APENAS um JSON válido, sem texto em volta, nesta forma:",
    '{ "prompts": [ { "prompt": "...", "descricao": "..." } ] }',
  ].join("\n");
}

export interface PromptDeImagem {
  prompt: string;
  descricao?: string;
}

/**
 * Lê os prompts gerados.
 *
 * Aceita as três formas que o modelo devolve na prática: `{prompts:[...]}`, uma
 * lista solta, e um objeto único. Cortar em `quantidade` é o que impede um
 * modelo generoso de gerar — e cobrar — mais imagens do que foi pedido.
 */
export function lerPromptsGerados(cru: string, quantidade: number): PromptDeImagem[] {
  const limpo = cru.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  let objeto: unknown;
  try {
    objeto = JSON.parse(limpo);
  } catch {
    return [];
  }

  const lista = Array.isArray(objeto)
    ? objeto
    : Array.isArray((objeto as { prompts?: unknown })?.prompts)
      ? (objeto as { prompts: unknown[] }).prompts
      : [objeto];

  const prompts: PromptDeImagem[] = [];
  for (const item of lista) {
    const texto =
      typeof item === "string"
        ? item
        : typeof (item as PromptDeImagem)?.prompt === "string"
          ? (item as PromptDeImagem).prompt
          : "";
    const limpoTexto = texto.trim();
    if (limpoTexto) {
      prompts.push({ prompt: limpoTexto, descricao: (item as PromptDeImagem)?.descricao });
    }
  }
  return prompts.slice(0, quantidade);
}

/**
 * Os modelos de imagem que servem AQUI.
 *
 * NÃO É A LISTA INTEIRA DO APLICATIVO, e a diferença é o recurso todo: só
 * entram os que aceitam a foto do produto como REFERÊNCIA — os que têm
 * `editId` no catálogo do Kie.ai.
 *
 * Quem fica de fora, e por quê:
 *
 *   Nano Banana Pro / 2 .... geram imagem a partir de texto, sem referência
 *   Seedream (BytePlus) .... a rota é texto→imagem; não recebe imagem nenhuma
 *   FLUX / Lucid / Phoenix . grátis, mas Workers AI, também sem referência
 *
 * Oferecer qualquer um deles aqui geraria um produto GENÉRICO parecido com o
 * do cliente, em vez do produto dele — o anúncio ficaria bonito e errado, e
 * ninguém perceberia olhando a tela.
 */
/**
 * Os modelos que servem para anúncio, e o PADRÃO é o primeiro.
 *
 * A ordem carrega a escolha: a tela e a ferramenta MCP leem `[0]`, então
 * trocar o padrão dos dois é reordenar aqui, num lugar só. Foi feito assim de
 * propósito — dois padrões escritos separadamente viram dois padrões
 * diferentes no dia em que alguém mudar um e esquecer o outro.
 *
 * GPT Image 2 na frente por decisão do dono. Os dois entregam o produto DO
 * CLIENTE, porque os dois têm variante de edição no catálogo do Kie.ai
 * (`gpt-image-2-image-to-image` e `google/nano-banana-edit`); o cliente que
 * preferir o outro troca no seletor, e o assistente troca pelo campo `model`.
 */
export const MODELOS_COM_REFERENCIA = [
  { id: "gpt-image-2-text-to-image", nome: "GPT Image 2" },
  { id: "google/nano-banana", nome: "Nano Banana" },
] as const;

export function modeloComReferencia(id: string): boolean {
  return MODELOS_COM_REFERENCIA.some((m) => m.id === id);
}

/**
 * O que falta para gerar, na ordem em que a pessoa resolve.
 *
 * Devolve a CHAVE do aviso, e não o texto: quem monta a frase é a tela, que
 * sabe o idioma de quem está lendo.
 */
/**
 * A foto aceita: só https, e curta o bastante para caber num pedido.
 *
 * Um `data:` gigante ou um esquema estranho não vai para a OpenAI. Fica aqui,
 * e não na rota, porque agora existem DOIS chamadores — a tela e o assistente
 * pelo MCP — e o filtro precisa ser o mesmo nos dois.
 */
export function fotoAceitavel(url: string): boolean {
  // Só https: o Kie.ai recusa referência http, e descobrir isso depois de
  // pagar a análise e os textos era o pior momento.
  return /^https:\/\/[^\s]+$/i.test(url.trim()) && url.length <= 2000;
}

/**
 * O modelo olha a foto.
 *
 * É a única peça do Robô de Criativos que o aplicativo não tinha, e agora tem
 * dois chamadores: a rota `/api/analisar-produto`, que serve a tela, e a
 * ferramenta MCP, que serve o assistente. Deixá-la escrita duas vezes seria
 * garantir que uma das duas envelhecesse — e a que envelhecesse entregaria
 * anúncio pior sem ninguém notar, porque as duas continuariam "funcionando".
 *
 * `gpt-4o` porque precisa ENXERGAR a foto, e o padrão barato não tem visão.
 * É a exceção consciente à regra de aiModels.ts, declarada num lugar só em
 * vez de virar permissão geral para gastar mais.
 */
export async function analisarProdutoComVisao(dados: {
  chaveOpenai: string;
  fotoUrl: string;
  detalhe?: string;
}): Promise<string> {
  // O detalhe que a pessoa escreveu vem ANTES do prompt, como contexto — é o
  // que a fonte fazia, e faz diferença: "é para público fitness" muda a
  // persona que o modelo devolve.
  const detalhe = String(dados.detalhe || "").trim().slice(0, 500);
  const texto = detalhe
    ? `CONTEXTO DO PRODUTO: ${detalhe}\n\n${PROMPT_ANALISE_DO_PRODUTO}`
    : PROMPT_ANALISE_DO_PRODUTO;

  const resposta = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${dados.chaveOpenai}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: texto },
            { type: "image_url", image_url: { url: dados.fotoUrl } },
          ],
        },
      ],
      response_format: { type: "json_object" },
      max_tokens: 1000,
    }),
  });

  const corpo = (await resposta.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  if (!resposta.ok) {
    throw new Error(corpo.error?.message || `A OpenAI recusou a análise (${resposta.status}).`);
  }
  const conteudo = corpo.choices?.[0]?.message?.content || "";
  if (!conteudo) throw new Error("A OpenAI não devolveu análise.");
  return conteudo;
}

export function oQueFalta(dados: { fotoUrl: string; chaveOpenai: boolean; chaveKie: boolean }): string | null {
  if (!dados.fotoUrl.trim()) return "criativos.faltaFoto";
  if (!fotoAceitavel(dados.fotoUrl)) return "criativos.fotoInvalida";
  if (!dados.chaveOpenai) return "criativos.faltaOpenai";
  // O Kie.ai também, e ANTES: sem ele a análise e os textos seriam pagos para
  // nenhuma imagem sair.
  if (!dados.chaveKie) return "criativos.faltaKie";
  return null;
}
