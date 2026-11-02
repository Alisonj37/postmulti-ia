// A camada de idioma do aplicativo.
//
// POR QUE NÃO USAR UMA BIBLIOTECA:
//
// As bibliotecas de i18n resolvem problemas que este aplicativo não tem —
// carregamento sob demanda de dezenas de idiomas, namespaces, backends
// remotos, interpolação com componentes React aninhados. O que ele precisa é
// procurar uma frase num objeto e trocar {marcadores}, e isso são vinte
// linhas.
//
// O que NÃO abrimos mão por não usar biblioteca é o que realmente diferencia
// um aplicativo internacional de um traduzido:
//
//   - plural correto      → Intl.PluralRules, que o navegador já tem e conhece
//                           as regras de cada idioma (inglês tem 2 formas,
//                           português 2, russo 3, árabe 6 — escrever isso na
//                           mão é onde a tradução caseira sempre erra);
//   - data e número       → Intl.DateTimeFormat / Intl.NumberFormat, pelos
//                           mesmos motivos: 1.234,56 no Brasil é 1,234.56 nos
//                           Estados Unidos, e isso não é detalhe de estilo;
//   - chave inexistente   → pega no compilador, não na tela (ver ChaveDeTexto).
//
// Tudo aqui é função pura, sem React e sem `window`, para poder ser testado
// direto — a decisão de qual idioma mostrar é lógica, não é tela.

import { pt, type ChaveDeTexto, type Dicionario } from "@/locales/pt-BR";

export type { ChaveDeTexto };

/** Os idiomas que o aplicativo fala. Acrescentar um é acrescentar uma linha. */
export const IDIOMAS = [
  { id: "pt-BR", nome: "Português", curto: "PT", bandeira: "🇧🇷" },
  { id: "fr", nome: "Français", curto: "FR", bandeira: "🇫🇷" },
  { id: "es", nome: "Español", curto: "ES", bandeira: "🇪🇸" },
  { id: "ht", nome: "Kreyòl Ayisyen", curto: "HT", bandeira: "🇭🇹" },
  { id: "en", nome: "English", curto: "EN", bandeira: "🇺🇸" },
  { id: "it", nome: "Italiano", curto: "IT", bandeira: "🇮🇹" },
  { id: "de", nome: "Deutsch", curto: "DE", bandeira: "🇩🇪" },
] as const;

export type Idioma = (typeof IDIOMAS)[number]["id"];

/**
 * O idioma de quem chega sem ter escolhido nada.
 *
 * É o português porque é o idioma de origem do produto e do suporte: na
 * dúvida, cai no idioma em que existe alguém para responder.
 */
export const IDIOMA_PADRAO: Idioma = "pt-BR";

/** Onde a escolha fica guardada no navegador de quem usa. */
export const CHAVE_DO_IDIOMA = "pmia_idioma";

/**
 * Os dicionários JÁ CARREGADOS.
 *
 * O português vem junto com o aplicativo (é o padrão e o de reserva de toda
 * chave). Os outros são baixados só por quem usa aquele idioma: cada um tem
 * mais de 100 kB, e ninguém lê dois idiomas ao mesmo tempo. Enquanto um
 * idioma não chega, `traduzir` cai no português — mas o main.tsx espera o
 * idioma de quem chega antes da primeira tela, e o seletor espera antes de
 * trocar, então isso não aparece na tela.
 */
const DICIONARIOS: Partial<Record<Idioma, Dicionario>> = { "pt-BR": pt };

const CARREGADORES: Partial<Record<Exclude<Idioma, "pt-BR">, () => Promise<Dicionario>>> = {
  en: () => import("@/locales/en").then((m) => m.en),
};

export function idiomaCarregado(idioma: Idioma): boolean {
  return Boolean(DICIONARIOS[idioma]);
}

/** Baixa o dicionário do idioma (uma vez só). Falhou, segue no português. */
export async function carregarIdioma(idioma: Idioma): Promise<void> {
  if (DICIONARIOS[idioma]) return;
  const carregar = CARREGADORES[idioma as Exclude<Idioma, "pt-BR">];
  if (!carregar) return;
  try {
    DICIONARIOS[idioma] = await carregar();
  } catch {
    /* sem rede no meio da troca: o português de reserva continua valendo */
  }
}

const ehIdioma = (valor: unknown): valor is Idioma =>
  typeof valor === "string" && IDIOMAS.some((i) => i.id === valor);

/**
 * Qual idioma mostrar para esta pessoa.
 *
 * A ordem não é arbitrária:
 *
 *   1. o que ELA escolheu, se já escolheu — uma escolha explícita vence
 *      qualquer palpite, inclusive um palpite melhor;
 *   2. o idioma do navegador dela — é o que faz um visitante dos Estados
 *      Unidos abrir o aplicativo já em inglês, sem ter de procurar o seletor;
 *   3. o padrão.
 *
 * A comparação do passo 2 é por PREFIXO ("pt-PT" e "pt" caem em português),
 * porque exigir o código exato faria um português de Portugal ver inglês.
 */
export function resolverIdioma(
  escolhido: string | null | undefined,
  doNavegador: readonly string[] = [],
): Idioma {
  if (ehIdioma(escolhido)) return escolhido;

  for (const preferido of doNavegador) {
    const base = preferido.toLowerCase().split("-")[0];
    const achado = IDIOMAS.find((i) => i.id.toLowerCase().split("-")[0] === base);
    if (achado) return achado.id;
  }
  return IDIOMA_PADRAO;
}

/**
 * O texto de uma chave, com os {marcadores} trocados.
 *
 * Uma chave sem tradução no idioma pedido cai no português em vez de sumir:
 * uma frase no idioma errado ainda informa; um espaço em branco, ou o nome
 * cru da chave, não.
 */
export function traduzir(
  idioma: Idioma,
  chave: ChaveDeTexto,
  valores?: Record<string, string | number>,
): string {
  const texto = DICIONARIOS[idioma]?.[chave] ?? pt[chave] ?? chave;
  if (!valores) return texto;
  return texto.replace(/\{(\w+)\}/g, (bruto, nome: string) =>
    nome in valores ? String(valores[nome]) : bruto,
  );
}

/**
 * A forma plural certa para um número, no idioma certo.
 *
 * Recebe as formas prontas e devolve a que serve. Quem chama passa `one` e
 * `other`; idiomas com mais formas (`few`, `many`) usam as que precisarem, e
 * o Intl é quem decide qual — não nós.
 */
export function escolherPlural(
  idioma: Idioma,
  quantidade: number,
  formas: Partial<Record<Intl.LDMLPluralRule, string>>,
): string {
  const regra = new Intl.PluralRules(idioma).select(quantidade);
  return formas[regra] ?? formas.other ?? "";
}

/** Data por extenso, no formato de quem lê. */
export function formatarData(idioma: Idioma, data: Date | number): string {
  const quando = typeof data === "number" ? new Date(data) : data;
  return new Intl.DateTimeFormat(idioma, { day: "2-digit", month: "long", year: "numeric" }).format(quando);
}

/**
 * Data COM hora — para histórico, agendamento, "publicado em".
 *
 * Separado de `formatarData` porque a diferença entre os dois idiomas aqui não
 * é só a ordem dia/mês: o inglês usa 12 horas com AM/PM e o português usa 24.
 * Escrever isso à mão é onde a data de um post agendado às 13h vira 1h.
 */
export function formatarDataHora(idioma: Idioma, data: Date | number | string): string {
  const quando = data instanceof Date ? data : new Date(data);

  // Data que não dá para ler: o histórico vem da API, e uma linha com um
  // carimbo estragado não pode derrubar a lista inteira — `Intl` LANÇA numa
  // data inválida. Mostrar o valor cru deixa o defeito visível para quem
  // souber olhar, em vez de virar um espaço em branco que ninguém reporta.
  if (Number.isNaN(quando.getTime())) return String(data);

  return new Intl.DateTimeFormat(idioma, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(quando);
}

/** Número com o separador de quem lê: 1.234,5 no Brasil, 1,234.5 nos EUA. */
export function formatarNumero(idioma: Idioma, valor: number, opcoes?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(idioma, opcoes).format(valor);
}

/**
 * Preço, com a moeda dita por extenso quando quem lê é de fora.
 *
 * O preço é cobrado em reais — isso não muda com o idioma da tela, e fingir o
 * contrário seria mentir sobre o valor. O que muda é a FORMA: "R$ 49,00" para
 * quem lê em português, "R$49.00" para quem lê em inglês. O Intl resolve os
 * dois, e de quebra deixa claro que a moeda é real, e não dólar — que é
 * exatamente a dúvida de alguém de fora olhando um número com cifrão.
 */
export function formatarPreco(idioma: Idioma, valor: number, moeda = "BRL"): string {
  return new Intl.NumberFormat(idioma, { style: "currency", currency: moeda }).format(valor);
}

/**
 * O que vai no atributo `lang` do documento.
 *
 * Não é enfeite: é o que faz o leitor de tela escolher a pronúncia certa e o
 * navegador oferecer tradução da página. Uma página em inglês marcada como
 * português é lida em voz alta com sotaque errado, palavra por palavra.
 */
export const codigoDoDocumento = (idioma: Idioma): string => idioma;

/**
 * A linha que diz à IA em que idioma escrever.
 *
 * Traduzir a tela e deixar o conteúdo sair sempre em português seria meia
 * tradução — a pessoa leria "Generate carousel" e receberia cinco slides em
 * português. Como os prompts são escritos em português (é a língua em que
 * foram pensados e afinados), a instrução de saída vai SEPARADA e no fim: o
 * modelo entende o pedido na língua do prompt e responde na língua pedida.
 *
 * Fica aqui, e não copiada em cada tela, porque acrescentar um idioma tem que
 * ser acrescentar uma linha — do mesmo jeito que em IDIOMAS.
 */
const COMO_ESCREVER: Record<Idioma, string> = {
  "pt-BR": "Escreva todo o texto da resposta em português do Brasil claro, persuasivo e natural.",
  fr: "Écrivez l'intégralité du texte en français naturel, fluide, percutant et engageant.",
  es: "Escribe todo el texto en español natural, fluido, persuasivo y de alto impacto.",
  ht: "Ekri tout tèks la nan Kreyòl Ayisyen natirèl, vivan ak klè selon fòmil ak òtograf ofisyèl la (pa melanje ak franse oswa anglè).",
  en: "Write all of the response text in natural, idiomatic, high-converting English.",
  it: "Scrivi tutto il testo in italiano naturale, fluido, accattivante e professionale.",
  de: "Schreibe den gesamten Text auf natürlichem, flüssigem und professionellem Deutsch.",
};

export function instrucaoDeIdioma(idioma: Idioma): string {
  return COMO_ESCREVER[idioma] ?? COMO_ESCREVER[IDIOMA_PADRAO];
}
