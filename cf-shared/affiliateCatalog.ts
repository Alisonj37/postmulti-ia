// O catálogo de links de afiliado do usuário.
//
// POR QUE ISTO EXISTE:
//
// Para escrever um review, antes era preciso ter a URL do produto em mãos —
// ou seja, entrar na Amazon/no Mercado Livre, achar o produto, copiar o link,
// voltar. Com automação por MCP rodando sozinha em vários sites, isso é o
// gargalo inteiro: o robô não tem como abrir o painel de afiliado.
//
// Aqui o link é cadastrado UMA vez e encontrado depois pelo NOME do produto.
// "Faz um review do Fone XYZ Pro" acha o link sem ninguém passar URL.
//
// POR QUE A BUSCA É CONSERVADORA:
//
// Errar o produto é pior do que não achar. Um link do produto errado num
// review publicado manda o leitor para outra coisa, queima a confiança e ainda
// pode vender o item errado. Por isso a pontuação exige que TODAS as palavras
// pedidas apareçam no cadastro — "fone" sozinho não casa com "Fone XYZ Pro"
// se houver dois fones, e um empate devolve nada em vez de chutar.

export type CatalogMarketplace = "amazon" | "mercadolivre" | "outro";

export interface AffiliateLink {
  id: string;
  /** Nome do produto como o usuário se refere a ele. */
  name: string;
  /** Outros jeitos de chamar o mesmo produto ("xyz pro", "fone da jbl"). */
  aliases?: string[];
  marketplace: CatalogMarketplace;
  /** URL do produto na loja. */
  productUrl: string;
  /** Link de afiliado pronto — o caminho oficial no Mercado Livre. */
  affiliateUrl?: string;
  /** Ficha/observações que entram como fatos verificados no review. */
  notes?: string;
  /**
   * Foto do produto para o card do artigo.
   *
   * Cadastrada pelo usuário — na Amazon, é o caminho SEGURO de ter imagem no
   * review, porque a imagem copiada do SiteStripe vem de canal oficial, ao
   * contrário da que um raspador devolve. Ver decideProductImage.
   */
  imageUrl?: string;
  createdAt?: string;
}

/** Tira acento, caixa e pontuação — "Fone XYZ Pro!" e "fone xyz pro" viram a mesma coisa. */
export function normalizeName(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Palavras que não distinguem um produto de outro.
 *
 * Sem isto, pedir "review do fone" casaria com qualquer cadastro que tivesse a
 * palavra "de" — e a busca conservadora viraria uma busca que aceita tudo.
 */
const STOPWORDS = new Set(["de", "da", "do", "das", "dos", "o", "a", "os", "as", "e", "com", "para", "por", "um", "uma", "review", "resenha", "analise"]);

export function tokenize(value: string): string[] {
  return normalizeName(value)
    .split(" ")
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * Quanto um cadastro responde à busca.
 *
 * Conta as palavras em comum, e NÃO exige conjunto igual dos dois lados: o
 * pedido chega como frase ("faz um review do Fone XYZ Pro"), então sobram
 * palavras que não são do produto; e o pedido curto ("fone xyz") é menor que o
 * nome cadastrado. Exigir igualdade em qualquer direção quebraria um dos dois.
 *
 * O desempate é pelo cadastro mais justo: com "fone xyz pro" pedido,
 * "Fone XYZ Pro" ganha de "Fone XYZ Pro Max Edição Especial".
 *
 * Isto é só o SINAL. Quem decide — e recusa quando o sinal é fraco ou
 * empatado — é findInCatalog.
 */
export function scoreEntry(entry: AffiliateLink, query: string): number {
  const pedidos = new Set(tokenize(query));
  if (pedidos.size === 0) return 0;

  let melhor = 0;
  for (const candidato of [entry.name, ...(entry.aliases || [])]) {
    const tokens = tokenize(candidato);
    if (tokens.length === 0) continue;
    const comuns = tokens.filter((t) => pedidos.has(t)).length;
    if (comuns === 0) continue;
    melhor = Math.max(melhor, comuns * 100 - (tokens.length - comuns));
  }
  return melhor;
}

/** Quantas palavras do cadastro aparecem no pedido — a força bruta do sinal, sem o desempate. */
function overlapCount(entry: AffiliateLink, query: string): number {
  const pedidos = new Set(tokenize(query));
  let melhor = 0;
  for (const candidato of [entry.name, ...(entry.aliases || [])]) {
    melhor = Math.max(melhor, tokenize(candidato).filter((t) => pedidos.has(t)).length);
  }
  return melhor;
}

export interface CatalogMatch {
  entry: AffiliateLink;
  score: number;
}

function ranked(entries: AffiliateLink[], query: string): CatalogMatch[] {
  return entries
    .map((entry) => ({ entry, score: scoreEntry(entry, query) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score);
}

/**
 * O sinal é forte o bastante para escolher este cadastro?
 *
 * Duas palavras em comum, ou o nome inteiro quando ele é de uma palavra só.
 *
 * Uma palavra solta NÃO basta, mesmo havendo um único cadastro parecido:
 * "Panela Que Não Existe" e "Panela Elétrica Turbo" compartilham "panela" e
 * são produtos diferentes. Aceitar isso publicaria um review apontando para o
 * produto errado — e o usuário só descobriria pelo leitor reclamando.
 */
function strongEnough(entry: AffiliateLink, query: string): boolean {
  const comuns = overlapCount(entry, query);
  if (comuns >= 2) return true;
  const menorNome = Math.min(...[entry.name, ...(entry.aliases || [])].map((n) => tokenize(n).length).filter((n) => n > 0));
  return comuns >= 1 && menorNome === 1;
}

/**
 * Acha o produto pelo nome.
 *
 * Duas travas, porque publicar o link do produto errado é pior do que não
 * achar link nenhum:
 *
 * 1. Empate devolve null. Dois cadastros igualmente bons significam pedido
 *    ambíguo, e escolher no par ou ímpar publicaria o link do outro produto.
 * 2. Sinal fraco devolve null — ver strongEnough.
 */
export function findInCatalog(entries: AffiliateLink[], query: string): CatalogMatch | null {
  const pontuados = ranked(entries, query);
  if (pontuados.length === 0) return null;
  if (pontuados.length > 1 && pontuados[1].score === pontuados[0].score) return null;
  if (!strongEnough(pontuados[0].entry, query)) return null;
  return pontuados[0];
}

/**
 * Os cadastros que encostaram no pedido mas não foram escolhidos.
 *
 * Serve para a mensagem dizer "você quis dizer X ou Y?" em vez de só "não
 * encontrei" — sem isso, quem pediu "review da panela" ficaria sem saber que a
 * panela está cadastrada com outro nome, e cadastraria de novo.
 */
export function ambiguousMatches(entries: AffiliateLink[], query: string): AffiliateLink[] {
  const pontuados = ranked(entries, query);
  if (pontuados.length === 0) return [];
  if (findInCatalog(entries, query)) return [];
  return pontuados.map((m) => m.entry);
}

/**
 * Valida um cadastro antes de gravar.
 *
 * O Mercado Livre sem link de afiliado é aceito, mas não em silêncio: o
 * cadastro serve para achar o produto, e na hora de publicar o app avisa que
 * falta o link em vez de publicar sem rastreio.
 */
export function validateLink(entry: Partial<AffiliateLink>): string | null {
  if (!entry.name?.trim()) return "Dê um nome ao produto — é por ele que a IA vai encontrar o link.";
  if (!entry.productUrl?.trim()) return "Informe a URL do produto na loja.";
  try {
    const u = new URL(entry.productUrl.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return "A URL do produto precisa começar com https://";
  } catch {
    return `Não reconheci "${entry.productUrl}" como um endereço válido.`;
  }
  if (entry.affiliateUrl?.trim()) {
    try {
      new URL(entry.affiliateUrl.trim());
    } catch {
      return `Não reconheci "${entry.affiliateUrl}" como um endereço válido.`;
    }
  }
  return null;
}
