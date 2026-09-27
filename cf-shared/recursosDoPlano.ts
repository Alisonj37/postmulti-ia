// Que RECURSO cada plano abre.
//
// ─────────────────────── VOLUME É UMA COISA, RECURSO É OUTRA ───────────────────────
//
// `limitesDoPlano.ts` responde "quantas vezes"; este arquivo responde "o quê".
// Separado de propósito: a primeira versão só limitava volume, e o cliente
// abria o aplicativo e via tudo — a diferença entre Pro e Agency só apareceria
// para quem publicasse quinhentas vezes num mês, que é ninguém. Recurso
// trancado é o que se vê.
//
// ────────────────────────── O DESENHO DAS TRÊS FAIXAS ──────────────────────────
//
//   FREE     Painel e criar post, e nada mais. Ele PODE cadastrar todas as
//            chaves de API e conectar contas, porque sem isso não consegue nem
//            testar o produto — e um gratuito que não deixa experimentar não
//            converte ninguém.
//
//   PRO      Quase tudo. Fora: Content Studio, Robô de Criativos e
//            Inteligência Viral — o que o Agency vende.
//
//   AGENCY   Tudo.
//
// ─────────────────── POR QUE A TRANCA VALE TAMBÉM NO MCP ───────────────────
//
// O MCP é a segunda porta e alcança as MESMAS funções. Trancar só a tela
// deixaria o cliente Pro pedindo "gere os criativos" ao assistente e recebendo
// — e aí a tranca não seria uma tranca, seria um incômodo que se contorna
// trocando de porta.

import { FAIXA_PADRAO, faixaDaConta, type Faixa } from "./limitesDoPlano";
import { CAMINHO_DOS_PLANOS } from "./pagamento";

/**
 * Os recursos que se pode trancar.
 *
 * É uma lista fechada de propósito: recurso novo obriga a decidir de que plano
 * ele é. Um texto livre aqui deixaria nascer recurso sem dono, liberado para
 * todo mundo porque ninguém escreveu o contrário.
 */
export type RecursoDoPlano =
  // ── Sempre aberto: sem isto o cliente não chega nem a testar o produto.
  | "painel"
  | "criarPost"
  | "contas"
  | "configuracoes"
  // ── Do Pro para cima.
  | "agenda"
  | "analytics"
  | "assistente"
  | "video"
  | "hyperframes"
  | "publicacaoDireta"
  | "automacoes"
  | "acervo"
  | "perfis"
  | "scraping"
  | "designTools"
  | "mcp"
  // ── Só no Agency.
  | "contentStudio"
  | "criativos"
  | "inteligenciaViral"
  | "apiPropria";

/** O que o gratuito alcança. */
const DO_FREE: RecursoDoPlano[] = ["painel", "criarPost", "contas", "configuracoes"];

/** O que o Agency tem e o Pro não. */
export const SO_DO_AGENCY: RecursoDoPlano[] = [
  "contentStudio",
  "criativos",
  "inteligenciaViral",
  "apiPropria",
];

const DO_PRO: RecursoDoPlano[] = [
  ...DO_FREE,
  "agenda",
  "analytics",
  "assistente",
  "video",
  "hyperframes",
  "publicacaoDireta",
  "automacoes",
  "acervo",
  "perfis",
  "scraping",
  "designTools",
  "mcp",
];

export const RECURSOS_POR_FAIXA: Record<Faixa, readonly RecursoDoPlano[]> = {
  free: DO_FREE,
  pro: DO_PRO,
  agency: [...DO_PRO, ...SO_DO_AGENCY],
};

export function recursosDaFaixa(faixa: Faixa): readonly RecursoDoPlano[] {
  return RECURSOS_POR_FAIXA[faixa];
}

/** Esta conta alcança este recurso? */
export function podeUsar(plano: string | undefined | null, recurso: RecursoDoPlano): boolean {
  return RECURSOS_POR_FAIXA[faixaDaConta(plano)].includes(recurso);
}

/** A faixa mais barata que abre este recurso — para dizer ao cliente o que comprar. */
export function faixaQueAbre(recurso: RecursoDoPlano): Faixa {
  if (RECURSOS_POR_FAIXA.free.includes(recurso)) return "free";
  if (RECURSOS_POR_FAIXA.pro.includes(recurso)) return "pro";
  return "agency";
}

const NOME_DO_RECURSO: Record<RecursoDoPlano, string> = {
  painel: "o painel",
  criarPost: "criar post",
  contas: "as contas conectadas",
  configuracoes: "as configurações",
  agenda: "a agenda",
  analytics: "o analytics",
  assistente: "o assistente Max",
  video: "o estúdio de vídeo",
  hyperframes: "o HyperFrames",
  publicacaoDireta: "a publicação direta",
  automacoes: "as automações",
  acervo: "o acervo",
  perfis: "os perfis",
  scraping: "a coleta de páginas",
  designTools: "as ferramentas de design",
  mcp: "o acesso por MCP",
  contentStudio: "o Content Studio",
  criativos: "o Robô de Criativos",
  inteligenciaViral: "a Inteligência Viral",
  apiPropria: "a API do PostMulti IA",
};

const NOME_DA_FAIXA: Record<Faixa, string> = { free: "Gratuito", pro: "Pro", agency: "Agency" };

/**
 * O recado de quem esbarrou na tranca.
 *
 * Diz QUAL plano abre, porque "não disponível no seu plano" deixa a pessoa sem
 * saber o que comprar — e quem não sabe o que comprar não compra.
 */
export function recadoDeRecursoTrancado(recurso: RecursoDoPlano): string {
  const precisa = faixaQueAbre(recurso);
  return `${NOME_DO_RECURSO[recurso]} faz parte do plano ${NOME_DA_FAIXA[precisa]}. Veja os planos em ${CAMINHO_DOS_PLANOS}.`;
}

// ─────────────────── Que tela e que rota pertencem a que recurso ───────────────────

/**
 * As telas do aplicativo.
 *
 * Tela que não está aqui fica aberta. É o lado certo para errar: trancar por
 * engano deixa um cliente pagante sem o que comprou, e ele reclama uma vez e
 * cancela. Contra a tela nova que ninguém classificou, a defesa é o teste que
 * varre `App.tsx` — esquecer quebra o CI.
 */
export const RECURSO_DA_TELA: Record<string, RecursoDoPlano> = {
  "/dashboard": "painel",
  "/compose": "criarPost",
  "/accounts": "contas",
  "/settings": "configuracoes",

  "/agenda": "agenda",
  "/analytics": "analytics",
  "/max": "assistente",
  "/video-studio": "video",
  "/editor-video": "video",
  "/create-video": "video",
  "/talking-objects": "video",
  "/remix": "video",
  "/hyperframes": "hyperframes",
  "/publicar-direto": "publicacaoDireta",
  "/meta-business": "publicacaoDireta",
  "/youtube-direto": "publicacaoDireta",
  "/tiktok-direto": "publicacaoDireta",
  "/linkedin-direto": "publicacaoDireta",
  "/automations": "automacoes",
  "/comment-automations": "automacoes",
  "/biblioteca": "acervo",
  "/perfis": "perfis",
  "/scraping": "scraping",
  "/design-tools": "designTools",
  "/meu-mcp": "mcp",

  "/estudio": "contentStudio",
  "/criativos": "criativos",
  "/inteligencia-viral": "inteligenciaViral",
};

export function recursoDaTela(caminho: string): RecursoDoPlano | null {
  return RECURSO_DA_TELA[caminho] ?? null;
}

/**
 * As rotas de servidor.
 *
 * Trancar só a tela não tranca nada: quem souber o endereço chama a rota
 * direto. A tela é conveniência; ISTO é a tranca.
 */
export const RECURSO_DA_ROTA: Record<string, RecursoDoPlano> = {
  "/api/video-series": "video",
  "/api/content-automations": "contentStudio",
  "/api/content-batches": "contentStudio",
  "/api/content-editorial-assets": "contentStudio",
  "/api/wp-publish": "contentStudio",
  "/api/wp-history": "contentStudio",
  "/api/wp-sites": "contentStudio",
  "/api/wp-image-recovery": "contentStudio",
  "/api/analisar-produto": "criativos",
  "/api/criativos": "criativos",
  "/api/criativos-status": "criativos",
  "/api/viral-intelligence": "inteligenciaViral",
  "/api/viral-intelligence-script": "inteligenciaViral",
  "/api/viral-intelligence-pesquisa": "inteligenciaViral",
  // A porta que EMITE a chave da API. A que a USA não passa por aqui: quem
  // chega com PMIA API key não tem sessão, então `comLimiteDoPlano` não o
  // reconhece e o deixa seguir. Por isso a trava da API está também dentro de
  // `autenticarApi` — são duas portas, e cada uma precisa da sua.
  "/api/minha-api-key": "apiPropria",

  "/api/automations": "automacoes",
  "/api/comment-rules": "automacoes",
  "/api/process-comment-queue": "automacoes",
  "/api/media-library": "acervo",
  "/api/profiles": "perfis",
  "/api/scrape": "scraping",
  "/api/markupgo-template": "designTools",
  "/api/meu-mcp": "mcp",
  "/api/max-chat": "assistente",
  "/api/max-agent": "assistente",
  "/api/fetch-analytics": "analytics",
  "/api/direct-analytics": "analytics",
};

export function recursoDaRota(caminho: string): RecursoDoPlano | null {
  return RECURSO_DA_ROTA[caminho] ?? null;
}

/**
 * As ferramentas do MCP.
 *
 * Sem isto, o cliente Pro pede "gere os criativos" ao assistente e recebe — a
 * tranca da tela viraria um incômodo que se contorna trocando de porta.
 */
export const RECURSO_DA_FERRAMENTA: Record<string, RecursoDoPlano> = {
  manage_video_series: "video",
  generate_criativos: "criativos",
  get_criativos_job: "criativos",

  create_article: "contentStudio",
  publish_article: "contentStudio",
  list_sites: "contentStudio",
  search_products: "contentStudio",
  list_affiliate_links: "contentStudio",
  save_affiliate_link: "contentStudio",
  create_automation: "contentStudio",
  list_automations: "contentStudio",
  delete_automation: "contentStudio",
  set_automation_active: "contentStudio",
  manage_content_strategy: "contentStudio",
  manage_content_batch: "contentStudio",
  manage_wordpress_interlinks: "contentStudio",
  recover_wordpress_images: "contentStudio",
  youtube_article_source: "contentStudio",
  manage_content_calendar: "contentStudio",
  content_operations: "contentStudio",
  audit_content_site: "contentStudio",
  manage_wordpress_llms_txt: "contentStudio",
  scan_duplicate_content: "contentStudio",
  manage_content_automations: "contentStudio",
  list_search_console_sites: "contentStudio",
  get_search_console_performance: "contentStudio",

  analyze_viral_opportunity: "inteligenciaViral",
  list_viral_opportunities: "inteligenciaViral",
  generate_viral_script: "inteligenciaViral",
  research_viral_opportunity: "inteligenciaViral",
};

export function recursoDaFerramenta(nome: string): RecursoDoPlano | null {
  return RECURSO_DA_FERRAMENTA[nome] ?? null;
}

/**
 * O que ESTA faixa abre e a anterior não abria.
 *
 * É o que a tela de planos precisa mostrar: listar tudo de novo em cada card
 * faz três colunas quase idênticas, e a pessoa tem que comparar linha por linha
 * para achar a diferença — que é justamente a única coisa que ela quer saber
 * antes de escolher.
 */
export function recursosQueAFaixaAdiciona(faixa: Faixa): readonly RecursoDoPlano[] {
  if (faixa === "free") return RECURSOS_POR_FAIXA.free;
  const anterior = faixa === "pro" ? RECURSOS_POR_FAIXA.free : RECURSOS_POR_FAIXA.pro;
  return RECURSOS_POR_FAIXA[faixa].filter((r) => !anterior.includes(r));
}

/** A faixa imediatamente mais barata, para o "tudo do X, e mais". */
export function faixaAnterior(faixa: Faixa): Faixa | null {
  if (faixa === "pro") return "free";
  if (faixa === "agency") return "pro";
  return null;
}

/**
 * O plano que vale para esta requisição.
 *
 * ──────────────── POR QUE ISTO EXISTE ────────────────
 *
 * A isenção do dono estava repetida em cinco lugares — a tela, a tranca de
 * recurso, a contagem de IA, a conexão de contas e a publicação — e cada um
 * decidia por conta própria com o seu `if (dono)`.
 *
 * DOIS ESQUECERAM. A contagem de IA e o MCP tratavam o dono como cliente
 * comum, e com a faixa padrão sendo o gratuito isso virou bloqueio na cara de
 * quem administra o produto.
 *
 * Agora quem responde "de que plano é esta requisição" é ESTA função, e ela é
 * o único lugar que precisa saber do dono. Quem esquecer de chamá-la não
 * ganha uma isenção pela metade: ganha nenhuma, e isso aparece no teste.
 *
 * O dono recebe "agency" porque ele não tem plano — e não ter plano, para
 * quem administra, significa não ter teto.
 */
export function planoEfetivo(
  identidade: { conta?: { plano?: string } | null; dono?: boolean; donoConfigurado?: boolean } | null,
): string {
  // NÃO HAVER CONTA É DIFERENTE DE NÃO TER PLANO, e esta função devolvia o
  // mesmo `undefined` para os dois.
  //
  // Quem recebia esse `undefined` passava adiante para `faixaDaConta`, que
  // traduz vazio para FAIXA_PADRAO — hoje "free". Então "não há conta aqui"
  // chegava na trava de volume como "conta gratuita", e o dono entrando pelo
  // token mestre do MCP era barrado em 15 de 15 publicações no mês.
  //
  // A confusão andava para os dois lados: a conta que EXISTE com o campo
  // `plano` vazio também voltava `undefined`, e a tranca de recurso do MCP,
  // que pula quando não há plano, liberava o Content Studio inteiro para quem
  // não pagou.
  //
  // Por isso agora não se devolve `undefined` nunca: sem conta é "agency" (sem
  // teto, como o dono sempre teve), e conta sem plano é a faixa padrão.
  if (!identidade?.conta) return "agency";
  if (identidade.dono) return "agency";

  // SEM DONO CONFIGURÁVEL, A TRANCA NÃO VALE PARA NINGUÉM.
  //
  // `ehDono` depende de PMIA_DONO_EMAIL. Faltando essa variável, `dono` é falso
  // para TODO MUNDO — inclusive para quem administra o produto, que fica
  // trancado para fora do próprio aplicativo sem porta de volta por dentro.
  //
  // Nesse estado a tranca não protege receita nenhuma: não há dono para
  // cobrar, e ela só quebra o produto. Uma restrição cujo mecanismo de isenção
  // não existe não tem chão para se apoiar, então ela não se aplica.
  //
  // Isso é deliberadamente o lado FOLGADO de errar, e não deve passar
  // despercebido: /api/status anuncia a instalação como mal configurada
  // justamente para este estado não virar permanente.
  if (identidade.donoConfigurado === false) return "agency";

  return identidade.conta.plano || FAIXA_PADRAO;
}
