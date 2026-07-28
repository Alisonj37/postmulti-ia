// Leitura das variáveis de um template hospedado no MarkupGo.
//
// Existe porque adivinhar o nome da variável não funcionou: o texto do
// carrossel era substituído certo, mas a imagem continuava sendo a de exemplo
// do desenho. Em vez de continuar chutando apelidos, o app passa a ler o
// template e dizer quais nomes ele realmente usa — e se a imagem é uma
// variável ou está fixa na arte.
//
// A API do MarkupGo não é alcançável do ambiente de desenvolvimento, então os
// caminhos abaixo são tentados em ordem e o resultado real é reportado como
// veio, incluindo o status de cada tentativa.

const BASE_URL = "https://api.markupgo.com/api/v1";

/** Caminhos candidatos para buscar um template pelo id. */
const TEMPLATE_PATHS = (id: string) => [
  `${BASE_URL}/template/${id}`,
  `${BASE_URL}/templates/${id}`,
];

export interface TemplateInspection {
  id: string;
  found: boolean;
  /** Status HTTP de cada caminho tentado, para diagnóstico honesto quando nada funciona. */
  attempts: { url: string; status: number | string }[];
  /** Nomes de variável encontrados no template, ex: title, subtitle, image. */
  variables: string[];
  /** Subconjunto de `variables` que parece ser imagem. */
  imageVariables: string[];
  /** URLs de imagem escritas direto na arte — se a imagem estiver aqui e não em variables, só editando o template. */
  hardcodedImages: string[];
}

const IMAGE_HINT = /(image|imagem|img|foto|photo|picture|banner|capa|cover|fundo|background|bg|thumb|media|midia|src|url)/i;

/**
 * Extrai nomes de variável no estilo handlebars ({{nome}}, {{#if nome}}, {{{nome}}}).
 *
 * Helpers e blocos são descartados: o que interessa é o nome que a gente
 * precisa mandar no context.
 */
export function extractVariables(source: string): string[] {
  const found = new Set<string>();
  const re = /\{\{\{?\s*[#/^]?\s*([A-Za-z_$][\w.$-]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    const name = m[1];
    // "if", "each", "unless" e afins são helpers, não variáveis do context.
    if (["if", "each", "unless", "with", "else", "log", "lookup", "this"].includes(name)) continue;
    found.add(name);
  }
  return [...found].sort();
}

/** URLs de imagem escritas direto no HTML/CSS do template (src="..." ou url(...)). */
export function extractHardcodedImages(source: string): string[] {
  const found = new Set<string>();
  const patterns = [/src\s*=\s*["']([^"']+)["']/gi, /url\(\s*["']?([^"')]+)["']?\s*\)/gi];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(source))) {
      const url = m[1].trim();
      // Um src que é só {{variavel}} não é imagem fixa — é justamente o que queremos.
      if (!url || url.includes("{{")) continue;
      if (/^https?:\/\//i.test(url) || url.startsWith("data:image")) {
        found.add(url.length > 200 ? `${url.slice(0, 200)}…` : url);
      }
    }
  }
  return [...found];
}

export function inspectTemplateSource(id: string, source: string, attempts: TemplateInspection["attempts"]): TemplateInspection {
  const variables = extractVariables(source);
  return {
    id,
    found: true,
    attempts,
    variables,
    imageVariables: variables.filter((v) => IMAGE_HINT.test(v)),
    hardcodedImages: extractHardcodedImages(source),
  };
}

/** Busca o template no MarkupGo e devolve o que ele usa. Nunca lança: erro vira um resultado com found=false. */
export async function inspectTemplate(apiKey: string, id: string): Promise<TemplateInspection> {
  const attempts: TemplateInspection["attempts"] = [];

  for (const url of TEMPLATE_PATHS(id)) {
    let res: Response;
    try {
      res = await fetch(url, { headers: { "x-api-key": apiKey } });
    } catch (err) {
      attempts.push({ url, status: err instanceof Error ? err.message : "erro de rede" });
      continue;
    }
    attempts.push({ url, status: res.status });
    if (!res.ok) continue;

    // O corpo pode ser o HTML direto ou um JSON que carrega o HTML dentro.
    // Serializar o JSON inteiro e varrer o texto cobre os dois casos sem
    // depender do formato exato da resposta, que não deu para conferir aqui.
    const text = await res.text();
    return inspectTemplateSource(id, text, attempts);
  }

  return { id, found: false, attempts, variables: [], imageVariables: [], hardcodedImages: [] };
}
