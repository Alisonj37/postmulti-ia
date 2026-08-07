// Título, descrição e tags de um vídeo do YouTube a partir de um tema.
//
// A resposta pedida NÃO é JSON de propósito. O aiService antepõe a regra de
// "texto puro para rede social" a todo prompt e passa a resposta por
// stripMarkdown antes de devolver — pedir JSON é lutar contra as duas coisas,
// e os modelos de fallback (mais fracos) são justamente os que mais escorregam
// nesse tipo de instrução. Um bloco rotulado sobrevive intacto aos dois e
// qualquer modelo acerta.
//
// Mesmo assim o parser aceita JSON e aceita uma resposta sem rótulo nenhum:
// quem escreve a resposta é um modelo, não um contrato, e voltar de mãos
// vazias porque o texto veio num formato razoável seria pior do que aproveitar
// o que dá.

export interface YouTubeMetadata {
  title: string;
  description: string;
  tags: string[];
}

// Limites reais da API (videos.insert recusa o que passar disso).
export const YT_TITLE_MAX = 100;
export const YT_DESCRIPTION_MAX = 5000;
/** O YouTube conta o conjunto das tags, não cada uma. */
export const YT_TAGS_TOTAL_MAX = 500;

export function buildMetadataPrompt(topic: string): string {
  return [
    `Escreva os metadados de um vídeo do YouTube sobre: "${topic}".`,
    "",
    "Responda EXATAMENTE neste formato, sem nenhum comentário antes ou depois:",
    "TITULO: <título de no máximo 100 caracteres, chamativo, sem aspas>",
    "DESCRICAO:",
    "<descrição de 2 a 4 parágrafos curtos, com palavras-chave e uma chamada para ação no final>",
    "TAGS: <de 5 a 12 tags separadas por vírgula, sem #>",
  ].join("\n");
}

/** Remove aspas que o modelo às vezes coloca em volta do título. */
function unquote(value: string): string {
  return value.replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
}

function normalizeTags(raw: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  let total = 0;
  for (const candidate of raw) {
    const tag = unquote(candidate.replace(/^#+/, "")).trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    // +2 pela vírgula e espaço que o YouTube conta entre as tags.
    const cost = tag.length + (out.length > 0 ? 2 : 0);
    if (total + cost > YT_TAGS_TOTAL_MAX) break;
    seen.add(key);
    out.push(tag);
    total += cost;
  }
  return out;
}

/** Aceita o bloco rotulado, um JSON solto, ou texto corrido como último recurso. */
export function parseYouTubeMetadata(raw: string): YouTubeMetadata {
  const text = (raw || "").replace(/\r\n/g, "\n").trim();
  if (!text) throw new Error("A IA não devolveu nada. Tente de novo ou troque o modelo em Configurações.");

  const fromJson = tryParseJson(text);
  const parsed = fromJson ?? parseLabelled(text) ?? parseLoose(text);

  const title = unquote(parsed.title).slice(0, YT_TITLE_MAX);
  if (!title) {
    throw new Error("Não consegui achar um título na resposta da IA. Tente de novo com um tema mais específico.");
  }
  return {
    title,
    description: parsed.description.trim().slice(0, YT_DESCRIPTION_MAX),
    tags: normalizeTags(parsed.tags),
  };
}

interface RawParts {
  title: string;
  description: string;
  tags: string[];
}

function tryParseJson(text: string): RawParts | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const obj = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    const title = typeof obj.title === "string" ? obj.title : typeof obj.titulo === "string" ? obj.titulo : "";
    if (!title) return null;
    const description =
      typeof obj.description === "string" ? obj.description : typeof obj.descricao === "string" ? obj.descricao : "";
    const rawTags = Array.isArray(obj.tags) ? obj.tags : [];
    return { title, description, tags: rawTags.filter((t): t is string => typeof t === "string") };
  } catch {
    return null;
  }
}

// Aceita TITULO/TÍTULO/TITLE, com ou sem acento, maiúsculas ou não.
const TITLE_LINE = /^\s*(?:t[ií]tulo|title)\s*[:\-–]\s*(.+)$/im;
const DESCRIPTION_LINE = /^\s*(?:descri[cç][aã]o|description)\s*[:\-–]?[ \t]*(.*)$/im;
const TAGS_LINE = /^\s*(?:tags?|palavras[- ]chave)\s*[:\-–]\s*(.+)$/im;

function parseLabelled(text: string): RawParts | null {
  const titleMatch = text.match(TITLE_LINE);
  if (!titleMatch) return null;

  const tagsMatch = text.match(TAGS_LINE);
  const tags = tagsMatch ? tagsMatch[1].split(/[,;]/) : [];

  let description = "";
  const descMatch = text.match(DESCRIPTION_LINE);
  if (descMatch) {
    const startsAt = (descMatch.index ?? 0) + descMatch[0].length;
    // A descrição vai até a linha das tags — ou até o fim, quando não há tags.
    const endsAt = tagsMatch?.index !== undefined && tagsMatch.index > startsAt ? tagsMatch.index : text.length;
    description = `${descMatch[1]}\n${text.slice(startsAt, endsAt)}`;
  }

  return { title: titleMatch[1], description, tags };
}

/**
 * Sem rótulo nenhum: a primeira linha vira título e o resto, descrição.
 * É o formato que um modelo produz quando ignora as instruções — e ainda assim
 * é uma resposta aproveitável.
 */
function parseLoose(text: string): RawParts {
  const lines = text.split("\n");
  const first = lines.find((l) => l.trim().length > 0) || "";
  const rest = lines.slice(lines.indexOf(first) + 1).join("\n");
  return { title: first, description: rest, tags: [] };
}
