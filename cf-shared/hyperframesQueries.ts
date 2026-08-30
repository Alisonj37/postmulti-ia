// Transforma um roteiro em português nas buscas que um acervo de fotografia
// realmente entende.
//
// POR QUE ISTO EXISTE:
//
// A primeira versão traduzia com um dicionário fixo de 18 palavras e 7 frases.
// Qualquer roteiro fora dessa lista ia para o Openverse em português — "novo
// iphone chegou brasil", "frutas abacaxi rico vitamina" — contra um acervo
// indexado em inglês, ainda restrito a CC0 e fotografia. Voltava zero, toda
// cena caía no fundo em gradiente, e o vídeo saía literalmente sem imagem.
//
// Um dicionário fixo nunca ia dar conta de um assunto qualquer. Quem dá conta
// é o modelo que o aplicativo já usa para escrever — e a conversão custa uma
// chamada curta por vídeo, não por cena.
//
// DUAS DECISÕES QUE VALEM SER EXPLÍCITAS:
//
// 1. SEMPRE no modelo barato, mesmo que o dono tenha escolhido um caro nas
//    configurações. Traduzir cinco frases não fica melhor no Sol; ficaria dez
//    vezes mais caro pelo mesmo resultado. Escolha cara é para o texto que vai
//    ao ar, não para uma tradução de bastidor.
//
// 2. Falhar aqui NÃO pode derrubar a montagem das cenas. Sem chave de IA, com
//    o provedor fora do ar ou com resposta ilegível, cai no caminho
//    determinístico de hyperframesScenes — pior, mas continua funcionando.

import { DEFAULT_SERVER_MODEL } from "./aiModels";
import { generateServerText } from "./serverAi";

export interface QueryKeys {
  openrouter?: string | null;
  openai?: string | null;
}

/** Teto de saída. Cada busca tem 2 a 4 palavras; dez delas não chegam perto disso. */
const MAX_TOKENS = 400;

function prompt(topic: string, sceneTexts: string[]): string {
  const cenas = sceneTexts.map((texto, i) => `${i + 1}. ${texto}`).join("\n");
  return [
    "Você prepara buscas para um acervo de FOTOGRAFIA de banco de imagens (Openverse, licença CC0).",
    "",
    `TEMA DO VÍDEO: ${topic}`,
    "",
    "CENAS:",
    cenas,
    "",
    `Devolva um array JSON com exatamente ${sceneTexts.length} strings, uma busca por cena, na ordem.`,
    "",
    "Regras de cada busca:",
    "- EM INGLÊS. O acervo é indexado em inglês; busca em português não retorna nada.",
    "- De 2 a 4 palavras, concretas e fotografáveis: uma pessoa, um objeto, um lugar, uma ação.",
    "- NADA de marca, modelo de produto, nome de empresa, personagem ou pessoa real: banco de",
    "  imagem gratuito não tem isso, e a busca volta vazia. Troque pela coisa genérica",
    "  equivalente (ex.: 'iPhone 17' vira 'modern smartphone closeup').",
    "- Sem conceito abstrato sozinho ('inovação', 'sucesso'): fotografe a cena, não a ideia.",
    "- As buscas precisam ser DIFERENTES entre si — cenas repetidas viram um vídeo parado.",
    "",
    'Responda somente o array JSON. Exemplo: ["woman using smartphone","fresh fruit market stall"]',
  ].join("\n");
}

/**
 * Lê o array JSON da resposta.
 *
 * Modelo costuma embrulhar em cerca de código ou escrever uma frase antes; por
 * isso o recorte pelo primeiro colchete em vez de um JSON.parse direto no
 * texto inteiro.
 */
export function parseQueries(raw: string, esperado: number): string[] | null {
  const inicio = raw.indexOf("[");
  const fim = raw.lastIndexOf("]");
  if (inicio < 0 || fim <= inicio) return null;

  let lista: unknown;
  try {
    lista = JSON.parse(raw.slice(inicio, fim + 1));
  } catch {
    return null;
  }
  if (!Array.isArray(lista)) return null;

  const buscas = lista
    .map((item) => String(item ?? "").replace(/\s+/g, " ").trim().slice(0, 80))
    .filter(Boolean);

  // Menos buscas que cenas deixaria cenas sem imagem justamente por causa do
  // conserto — melhor recusar a resposta inteira e usar o caminho de reserva.
  if (buscas.length < esperado) return null;

  // Uma busca repetida vira duas cenas pedindo a mesma foto, e a segunda fica
  // vazia pela de-duplicação. É o defeito que este trabalho veio consertar.
  const vistas = new Set<string>();
  const distintas = buscas.filter((b) => {
    const chave = b.toLowerCase();
    if (vistas.has(chave)) return false;
    vistas.add(chave);
    return true;
  });
  if (distintas.length < esperado) return null;

  return distintas.slice(0, esperado);
}

/**
 * Devolve uma busca em inglês por cena, ou null quando não deu — e null aqui
 * significa "use o caminho determinístico", nunca "cancele tudo".
 */
export async function translateSceneQueries(
  keys: QueryKeys,
  topic: string,
  sceneTexts: string[],
): Promise<string[] | null> {
  const cenas = sceneTexts.map((t) => t.replace(/\s+/g, " ").trim().slice(0, 300)).filter(Boolean);
  if (cenas.length === 0) return null;
  if (!keys.openrouter && !keys.openai) return null;

  try {
    const resposta = await generateServerText(
      // O modelo barato é fixo aqui de propósito — ver o comentário do topo.
      { openrouter: keys.openrouter, openai: keys.openai, model: DEFAULT_SERVER_MODEL },
      prompt(topic.replace(/\s+/g, " ").trim().slice(0, 600) || cenas[0], cenas),
      MAX_TOKENS,
      "minimal",
    );
    return parseQueries(resposta, cenas.length);
  } catch {
    return null;
  }
}
