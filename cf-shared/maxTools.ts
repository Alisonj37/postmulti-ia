// As ferramentas do MCP, preparadas para o laço do agente Max.
//
// POR QUE COMPACTAR AS DESCRIÇÕES:
//
// As descrições do MCP são prosa longa de propósito: um cliente MCP as mostra
// ao usuário e elas precisam explicar a armadilha de cada integração. No laço
// do agente o custo é outro — a lista INTEIRA vai junto em CADA turno, e são
// 84 ferramentas, ~21 mil tokens. Numa tarefa de dez turnos isso é a maior
// parte da conta, gasta reenviando o mesmo texto.
//
// A saída não é esconder ferramenta (isso tiraria capacidade), é encurtar o
// texto: a primeira frase de cada descrição diz o que a ferramenta faz, que é
// o que o modelo precisa para ESCOLHER. O detalhe que sobra é sobre como usá-la
// direito — e esse chega na hora do erro, que já vem explicado pela própria
// ferramenta.

export interface ToolSchema {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** Teto por descrição. Acima disso a frase vira parágrafo e volta o problema. */
export const DESCRIPTION_MAX = 200;

/**
 * Frase curta demais para ser uma descrição de verdade. Abaixo disso o corte
 * pegou um ponto que não terminava frase, e vale procurar o próximo.
 */
const MIN_SENTENCE = 12;

/**
 * A primeira frase da descrição.
 *
 * Corta em ponto seguido de ESPAÇO, e não em qualquer ponto: as descrições
 * estão cheias de "ex.:", "Kie.ai" e nomes de arquivo com ponto, e em todos
 * eles o ponto vem colado no que vem depois — é isso que os distingue de um
 * fim de frase.
 */
export function firstSentence(text: string, max = DESCRIPTION_MAX): string {
  const limpo = text.replace(/\s+/g, " ").trim();
  if (limpo.length <= max) return limpo;

  const corte = limpo.slice(0, max);
  for (const m of corte.matchAll(/\.\s/g)) {
    const fim = (m.index ?? 0) + 1;
    if (fim >= MIN_SENTENCE) return corte.slice(0, fim);
  }

  // Descrição sem nenhum fim de frase até o teto: corta em palavra inteira.
  const espaco = corte.lastIndexOf(" ");
  return `${(espaco > MIN_SENTENCE ? corte.slice(0, espaco) : corte).trimEnd()}…`;
}

/** As ferramentas no formato que a API de chat espera, já compactadas. */
export function toChatTools(tools: ToolSchema[]): Record<string, unknown>[] {
  return tools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: firstSentence(t.description),
      parameters: t.inputSchema,
    },
  }));
}

/**
 * Ferramentas que MUDAM alguma coisa fora do aplicativo.
 *
 * Publicar, apagar, instalar plugin e mexer em arquivo de tema não são
 * desfazíveis por aqui: o post já foi para o Instagram, o vídeo já saiu do
 * YouTube, o functions.php já está no ar. O agente age sozinho, então estas
 * precisam de confirmação de quem paga a conta — e a lista é por PREFIXO
 * porque ferramenta nova de publicar nasce com o mesmo nome e tem que já
 * nascer protegida, em vez de esperar alguém lembrar de adicioná-la aqui.
 */
const WRITE_PREFIXES = [
  // Sai para uma rede social ou para o site.
  "publish_",
  "create_post",
  "remix_and_publish_video",
  "comment_youtube_video",
  // Apaga. Nada aqui volta atrás.
  "delete_",
  // Mexe no site de verdade: página, categoria, menu, tema, plugin, SEO.
  "create_wordpress_",
  "update_wordpress_",
  "update_theme_file",
  "set_wordpress_",
  "add_wordpress_",
  "install_",
  "activate_",
  "deactivate_",
  // Avisa buscadores de fora que a URL mudou.
  "ping_indexnow",
  // Automação não publica agora — publica sozinha DEPOIS, várias vezes. É o
  // mais consequente da lista justamente por não parecer.
  "create_automation",
  "set_automation_active",
];

export function isWriteTool(name: string): boolean {
  return WRITE_PREFIXES.some((p) => name === p || name.startsWith(p));
}
