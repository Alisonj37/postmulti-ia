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

const GEMINI_UNSUPPORTED_SCHEMA_KEYS = new Set([
  "additionalProperties",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "default",
  "$schema",
  "examples",
]);

/**
 * Remove propriedades de JSON Schema que o endpoint compatível com OpenAI do
 * Google Gemini rejeita com HTTP 400 (como additionalProperties, minimum, maximum).
 */
export function sanitizeSchemaForGemini(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    return { type: "object", properties: {} };
  }
  const src = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  for (const [k, v] of Object.entries(src)) {
    if (GEMINI_UNSUPPORTED_SCHEMA_KEYS.has(k)) continue;
    if (k === "properties" && v && typeof v === "object" && !Array.isArray(v)) {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        props[pk] = sanitizeSchemaForGemini(pv);
      }
      out.properties = props;
    } else if (k === "items" && v && typeof v === "object") {
      out.items = Array.isArray(v) ? v.map((item) => sanitizeSchemaForGemini(item)) : sanitizeSchemaForGemini(v);
    } else if ((k === "anyOf" || k === "oneOf") && Array.isArray(v)) {
      const firstObj = v.find((item) => item && typeof item === "object") as Record<string, unknown> | undefined;
      if (firstObj) {
        Object.assign(out, sanitizeSchemaForGemini(firstObj));
      }
    } else {
      out[k] = v;
    }
  }

  if (!out.type) {
    out.type = out.properties ? "object" : "string";
  }
  if (out.type === "object" && !out.properties) {
    out.properties = {};
  }
  return out;
}

/** Ferramentas higienizadas especificamente para o Google Gemini (evita erro 400 em schemas complexos). */
export function toGeminiChatTools(tools: ToolSchema[]): Record<string, unknown>[] {
  return tools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: firstSentence(t.description),
      parameters: sanitizeSchemaForGemini(t.inputSchema),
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
  // Reescreve a identidade pública do canal (título/descrição/keywords) —
  // visível para todo mundo, e o valor antigo não fica guardado em lugar nenhum.
  "update_youtube_channel_branding",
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

/**
 * Ferramentas que demoram DEMAIS para caber numa conversa.
 *
 * Não mudam nada lá fora — gerar artigo devolve HTML, gerar vídeo devolve
 * arquivo. O problema é o relógio: são minutos de espera dentro de um servidor
 * que trabalha em tempo emprestado. Foram elas que fizeram o Max ficar
 * "trabalhando" sem nunca terminar.
 *
 * Cada uma tem uma tela dedicada que faz o mesmo trabalho melhor, com barra de
 * progresso e sem prazo para acabar. Mandar para lá é honesto; fingir que cabe
 * aqui não é.
 */
const HEAVY_PREFIXES = ["create_article", "generate_", "edit_video", "add_subtitles_to_video", "reformat_image"];

export function isHeavyTool(name: string): boolean {
  // Estas duas ações chamam o HyperFrames diretamente: imagem retorna o
  // resultado e vídeo só cria o job para polling. Portanto não prendem o Max
  // numa espera longa e devem permanecer disponíveis no MCP.
  if (
    name === "generate_hyperframes_image" ||
    name === "generate_hyperframes_video" ||
    name === "generate_hyperframes_narration" ||
    name === "generate_viral_script"
  ) return false;
  return HEAVY_PREFIXES.some((p) => name === p || name.startsWith(p));
}

/**
 * Qual tela do aplicativo faz o trabalho que esta ferramenta faria.
 *
 * A ordem importa: o primeiro que casar vence, então o mais específico vem
 * antes do mais geral.
 */
const TELA_POR_FERRAMENTA: [string, string][] = [
  ["publish_article", "Content Studio (/estudio)"],
  ["create_article", "Content Studio (/estudio)"],
  ["remix_and_publish_video", "Remix de Vídeo (/remix)"],
  ["generate_talking_video", "Talking Objects (/talking-objects)"],
  ["generate_video", "Criar Vídeo (/create-video)"],
  // Antes de generate_c* nenhum outro casa com este nome, mas a entrada fica
  // aqui junto das irmãs para quem ler a lista achar na hora.
  ["generate_criativos", "Robô de Criativos (/criativos)"],
  ["generate_carousel", "Criar Post (/compose)"],
  ["generate_speech", "Criar Vídeo (/create-video)"],
  ["generate_image", "Ferramentas de Design (/design-tools)"],
  ["generate_social_card", "Ferramentas de Design (/design-tools)"],
  ["reformat_image", "Ferramentas de Design (/design-tools)"],
  ["edit_video", "Editor de Vídeo (/editor-video)"],
  ["add_subtitles_to_video", "Editor de Vídeo (/editor-video)"],
  ["publish_to_", "Publicar Direto (/publicar-direto)"],
  ["create_post", "Criar Post (/compose)"],
  ["delete_post", "Criar Post (/compose)"],
  ["delete_youtube_video", "YouTube Direto (/youtube-direto)"],
  ["comment_youtube_video", "YouTube Direto (/youtube-direto)"],
  ["update_youtube_channel_branding", "YouTube Direto (/youtube-direto)"],
  ["delete_profile", "Perfis (/perfis)"],
  ["ping_indexnow", "Content Studio (/estudio)"],
  ["create_automation", "Automações (/automations)"],
  ["set_automation_active", "Automações (/automations)"],
  ["delete_automation", "Automações (/automations)"],
  ["_wordpress_", "Content Studio (/estudio)"],
  ["_theme_file", "Content Studio (/estudio)"],
];

function telaPara(name: string): string {
  const achou = TELA_POR_FERRAMENTA.find(([chave]) => name.startsWith(chave) || name.includes(chave));
  return achou ? achou[1] : "a tela correspondente do aplicativo";
}

/**
 * A recusa, quando a ferramenta não é para ser usada aqui — ou null quando ela
 * pode rodar normalmente.
 *
 * O Max é assistente de CONSULTA: ele lê, procura, confere e planeja. Publicar
 * e gerar mídia ficam nas telas próprias, que já fazem isso e mostram o
 * resultado na hora. A mensagem diz PARA ONDE IR, porque uma recusa que só diz
 * "não posso" é pior que inútil.
 */
export function handoffFor(name: string): string | null {
  if (!isWriteTool(name) && !isHeavyTool(name)) return null;
  return (
    `A ferramenta "${name}" não roda aqui no chat. Eu sou o assistente de consulta: leio seus sites e contas, ` +
    `procuro, confiro e monto o plano — mas quem executa isto é a tela ${telaPara(name)}, que faz o trabalho ` +
    `inteiro e mostra o resultado na hora. Diga ao usuário exatamente o que ele deve preencher lá, com os dados ` +
    `que você já levantou (ids, links, textos prontos). Não tente outra ferramenta para contornar isto.`
  );
}
