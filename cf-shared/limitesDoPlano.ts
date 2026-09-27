// O que cada plano de fato entrega.
//
// ─────────────────────────── POR QUE ISTO EXISTE ───────────────────────────
//
// A tela de planos vendia três faixas e o servidor entregava a mesma coisa nas
// três. Quem pagava Agency recebia o mesmo que quem pagava Pro, e o Pro
// recebia o mesmo que uma conta liberada à mão. Não é um limite esquecido: é o
// produto inteiro sem motivo para alguém pagar mais caro.
//
// ──────────────── POR QUE OS NÚMEROS MORAM AQUI, E SÓ AQUI ────────────────
//
// Os mesmos números aparecem na tela ("500 posts/mês") e na trava. Escritos nos
// dois lugares, eles saem de sincronia no primeiro reajuste — e o pior desfecho
// não é a tela mentir, é a tela prometer 500 enquanto a trava corta em 100.
//
// Então a tela LÊ daqui, por interpolação, e não tem número escrito nela.
//
// ──────────── POR QUE CONTA NÃO RECONHECIDA FICA COM O MAIS FOLGADO ────────────
//
// Ninguém entra sozinho: toda conta nasce "aguardando" e só passa a existir
// quando o DONO libera. O campo `plano` é texto livre, e o dono escreve nele o
// que quiser — "anual", "teste", "cliente antigo".
//
// Então uma conta ativa cujo plano não bate com nenhuma faixa é, por definição,
// alguém que o dono deixou entrar de propósito. Tratá-la como gratuita cortaria
// um cliente pagante para proteger uma receita que não existe. Erra-se para o
// lado folgado, e quem quiser prender alguém no gratuito escreve "free".

import { type KVNamespace } from "./kvStore";
import { CAMINHO_DOS_PLANOS } from "./pagamento";

export type Faixa = "free" | "pro" | "agency";

export interface LimitesDaFaixa {
  faixa: Faixa;
  /**
   * Publicações por mês EM CADA destino — não somadas.
   *
   * Por destino porque o gratuito existe para a pessoa provar o produto nas
   * redes dela: quinze no total, divididos por quatro destinos, daria menos de
   * quatro em cada.
   */
  posts: number | null;
  /** Peças geradas por IA por mês. `null` é sem limite. */
  ia: number | null;
}

/**
 * O catálogo. Estes são os números que a tela de planos mostra.
 *
 * `null` é sem limite de propósito, em vez de um número enorme: `Infinity` não
 * sobrevive ao JSON, e um teto fingido de 999.999 é um teto que um dia alguém
 * bate — e aí o cliente do plano "ilimitado" leva um "limite atingido".
 */
export const LIMITES: Record<Faixa, LimitesDaFaixa> = {
  free: { faixa: "free", posts: 15, ia: 5 },
  pro: { faixa: "pro", posts: 500, ia: 100 },
  agency: { faixa: "agency", posts: null, ia: null },
};

/**
 * O destino de tudo que não for reconhecido: o GRATUITO.
 *
 * Era "agency" enquanto não havia pagamento funcionando — naquele momento toda
 * conta ativa era alguém que o dono tinha deixado entrar à mão, e tratá-la como
 * gratuita cortaria um cliente pagante para proteger uma receita que não
 * existia.
 *
 * Agora o pagamento grava a faixa sozinho ("pro-mensal", "agency-anual"), e o
 * gratuito é a porta de entrada de verdade. Manter o padrão folgado faria toda
 * conta liberada à mão valer como Agency sem pagar — que é exatamente o buraco.
 *
 * CONSEQUÊNCIA, e ela é real: uma conta ativa cujo `plano` esteja escrito à mão
 * como "anual" ou "teste" passa a valer como gratuita. Para manter alguém com
 * acesso completo, o campo precisa dizer "pro" ou "agency". O dono não é
 * afetado: `ehDono` o libera antes de qualquer faixa entrar na conversa.
 */
export const FAIXA_PADRAO: Faixa = "free";

/**
 * De que faixa é esta conta?
 *
 * O webhook de pagamento grava "pro-mensal" / "agency-anual"; o dono, à mão,
 * grava o que quiser. Só se procura a FAIXA no começo do texto — o ciclo não
 * interessa aqui, porque o preço muda com o ciclo e a entrega não.
 */
export function faixaDaConta(plano: string | undefined | null): Faixa {
  const texto = String(plano || "").trim().toLowerCase();
  if (!texto) return FAIXA_PADRAO;
  // Casa "agency", "agency-anual", "agency anual". Não casa "agencyx".
  for (const faixa of ["free", "pro", "agency"] as const) {
    if (texto === faixa || texto.startsWith(`${faixa}-`) || texto.startsWith(`${faixa} `)) {
      return faixa;
    }
  }
  return FAIXA_PADRAO;
}

export function limitesDaConta(plano: string | undefined | null): LimitesDaFaixa {
  return LIMITES[faixaDaConta(plano)];
}

// ──────────────────────────── A contagem ────────────────────────────

/** O que uma ação gasta. */
export type Recurso = "posts" | "ia";

/**
 * Os destinos de publicação.
 *
 * Instagram e Facebook aparecem SEPARADOS aqui, embora sejam uma conexão Meta
 * só: o combinado é quinze publicações em cada um, e contá-los no mesmo balde
 * entregaria quinze somados — metade do prometido.
 */
export type Rede = "instagram" | "facebook" | "youtube" | "tiktok" | "linkedin" | "wordpress";

export const REDES: readonly Rede[] = [
  "instagram",
  "facebook",
  "youtube",
  "tiktok",
  "linkedin",
  "wordpress",
];

export interface UsoDoMes {
  /**
   * Publicações no mês, POR DESTINO.
   *
   * Por destino e não somado porque o gratuito existe para a pessoa provar o
   * produto nas redes dela: quinze no total, divididos por quatro destinos,
   * daria menos de quatro em cada — perto demais de não dar para testar.
   */
  posts: Partial<Record<Rede, number>>;
  /** Gerações de IA no mês, no total. */
  ia: number;
}

export const USO_ZERADO: UsoDoMes = { posts: {}, ia: 0 };

/**
 * O mês de uma data, em UTC.
 *
 * UTC e não o fuso do cliente porque o servidor não sabe o fuso dele, e um mês
 * que vira em horários diferentes por conta daria a mesma virada duas vezes ou
 * nenhuma. A diferença aparece só nas poucas horas da virada do mês.
 */
export function mesDe(agoraMs = Date.now()): string {
  const d = new Date(agoraMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * A chave da contagem.
 *
 * Sem id de conta: o KV que chega aqui JÁ vem embrulhado por `kvDaConta`, que
 * traduz para "c:<conta>:uso:2026-09". Repetir o id aqui criaria uma segunda
 * forma de escopo, e a que estivesse errada vazaria a contagem de um cliente
 * para o outro.
 *
 * O mês está na chave, então a virada de mês zera sozinha — não existe rotina
 * de zeramento para falhar.
 */
export const chaveDoUso = (mes: string) => `uso:${mes}`;

/** Setenta dias: cobre o mês corrente e o anterior, e some depois. */
export const TTL_DO_USO = 70 * 24 * 60 * 60;

export async function lerUso(kv: KVNamespace | undefined, mes = mesDe()): Promise<UsoDoMes> {
  if (!kv) return { ...USO_ZERADO };
  try {
    const cru = await kv.get(chaveDoUso(mes));
    if (!cru) return { ...USO_ZERADO };
    const lido = JSON.parse(cru) as { posts?: unknown; ia?: unknown };
    // O formato antigo guardava `posts` como um número só. Registro assim é
    // descartado em vez de convertido: não há como saber em que rede aquelas
    // publicações foram feitas, e chutar espalharia contagem errada. O custo é
    // um mês parcial recomeçando do zero, uma vez, na virada da versão.
    const porRede: Partial<Record<Rede, number>> = {};
    if (lido.posts && typeof lido.posts === "object") {
      for (const rede of REDES) {
        const n = Number((lido.posts as Record<string, unknown>)[rede]);
        if (Number.isFinite(n) && n > 0) porRede[rede] = n;
      }
    }
    return { posts: porRede, ia: Number(lido.ia) || 0 };
  } catch {
    // Contagem ilegível não pode trancar ninguém: quem pagou continua usando, e
    // o mês recomeça do zero. O contrário — negar por causa de um JSON torto —
    // transformaria um defeito nosso em cliente bloqueado.
    return { ...USO_ZERADO };
  }
}

/**
 * Soma uma unidade ao que já foi gasto.
 *
 * NÃO É ATÔMICO, e isso é uma escolha. O KV não tem incremento atômico, então
 * duas publicações no mesmo instante podem ler o mesmo número e gravar o mesmo
 * número — perde-se uma contagem. O certo seria Durable Object, que custa mais
 * e sustenta pouco: errar por uma unidade num teto de 500 não muda a vida de
 * ninguém, e a trava continua valendo.
 */
export async function somarIa(kv: KVNamespace | undefined, mes = mesDe()): Promise<UsoDoMes> {
  const atual = await lerUso(kv, mes);
  const novo: UsoDoMes = { ...atual, ia: atual.ia + 1 };
  if (kv) await kv.put(chaveDoUso(mes), JSON.stringify(novo), { expirationTtl: TTL_DO_USO });
  return novo;
}

/**
 * Soma uma publicação num destino.
 *
 * Quem chama é a ROTA que publicou, e não o meio-de-caminho: só ela sabe para
 * onde a peça foi. `meta-publish` é o caso que obriga — uma chamada dela pode
 * publicar no Instagram, no Facebook, ou nos dois, e o meio-de-caminho teria
 * que ler o corpo da requisição para adivinhar.
 */
/**
 * Devolve o mês a zero para quem este KV enxerga.
 *
 * Grava o registro zerado em vez de apagar a chave: `KVNamespace` aqui só tem
 * `get` e `put`, e um registro zerado e um registro ausente já são a mesma
 * coisa para `lerUso`.
 *
 * Quem chama é o painel do dono. O contador não se desfaz sozinho quando a
 * regra que o encheu muda — foi o que aconteceu quando "não haver conta"
 * passou a significar plano gratuito: o mês ficou marcado em cima de um
 * bloqueio que não devia ter existido.
 */
export async function zerarUso(
  kv: KVNamespace | undefined,
  mes = mesDe(),
): Promise<UsoDoMes> {
  const zerado: UsoDoMes = { ...USO_ZERADO, posts: {} };
  if (kv) await kv.put(chaveDoUso(mes), JSON.stringify(zerado), { expirationTtl: TTL_DO_USO });
  return zerado;
}

export async function somarPost(
  kv: KVNamespace | undefined,
  rede: Rede,
  mes = mesDe(),
): Promise<UsoDoMes> {
  const atual = await lerUso(kv, mes);
  const novo: UsoDoMes = { ...atual, posts: { ...atual.posts, [rede]: (atual.posts[rede] ?? 0) + 1 } };
  if (kv) await kv.put(chaveDoUso(mes), JSON.stringify(novo), { expirationTtl: TTL_DO_USO });
  return novo;
}

// ──────────────────────────── O veredicto ────────────────────────────

export interface VeredictoDeLimite {
  permitido: boolean;
  faixa: Faixa;
  /** Quanto já foi gasto deste recurso no mês. */
  usado: number;
  /** O teto, ou `null` quando não há. */
  teto: number | null;
  /** Só quando barrado: o que dizer para a pessoa. */
  texto?: string;
}

const NOME_DA_REDE: Record<Rede, string> = {
  instagram: "no Instagram",
  facebook: "no Facebook",
  youtube: "no YouTube",
  tiktok: "no TikTok",
  linkedin: "no LinkedIn",
  wordpress: "no site",
};

/**
 * A comparação é `>=` e não `>`: com o teto em 15 e quinze já gastas, a décima
 * sexta é a que passa do limite. Um `>` daria dezesseis ao cliente de quinze.
 */
function barrado(
  faixa: Faixa,
  usado: number,
  teto: number | null,
  oQue: string,
): VeredictoDeLimite {
  if (teto === null || usado < teto) return { permitido: true, faixa, usado, teto };
  return {
    permitido: false,
    faixa,
    usado,
    teto,
    // O texto diz o teto, o gasto E a saída. "Limite atingido" sozinho deixa a
    // pessoa sem saber se espera, se paga, ou se está quebrado.
    texto: `Você usou ${usado} de ${teto} ${oQue} deste mês. O limite volta ao zero no dia 1º. Para continuar agora, mude de plano em ${CAMINHO_DOS_PLANOS}.`,
  };
}

/** Cabe mais uma publicação NESTE destino? */
export function avaliarLimiteDePosts(
  plano: string | undefined | null,
  uso: UsoDoMes,
  rede: Rede,
): VeredictoDeLimite {
  const limites = limitesDaConta(plano);
  return barrado(limites.faixa, uso.posts[rede] ?? 0, limites.posts, `publicações ${NOME_DA_REDE[rede]}`);
}

/** Cabe mais uma geração com IA? */
export function avaliarLimiteDeIa(plano: string | undefined | null, uso: UsoDoMes): VeredictoDeLimite {
  const limites = limitesDaConta(plano);
  return barrado(limites.faixa, uso.ia, limites.ia, "gerações com IA");
}

// ─────────────────────── Que rota gasta o quê ───────────────────────
//
// A trava de acesso mora num ponto só porque é a MESMA pergunta para todas as
// rotas ("esta conta pode usar?"). O limite não é assim: cada rota gasta uma
// coisa diferente, ou nada. Então o que fica centralizado é a TABELA, e não a
// decisão espalhada por aí.
//
// A rota que não está na tabela não gasta nada. É o lado certo para errar: o
// contrário — cobrar por padrão — faria uma rota nova qualquer, um botão de
// listar contas, começar a queimar a cota de quem pagou.
//
// Contra a rota de publicar que alguém acrescente e esqueça de classificar, a
// defesa não é o padrão: é `limitesDoPlano.test.ts`, que varre
// `functions/api/` e cobra classificação de todo arquivo terminado em
// `-publish`. Esquecer passa a quebrar o CI, não a receita.

/** O que cada rota gasta quando dá certo. */
export const CONSUMO_POR_ROTA: Record<string, Recurso> = {
  // Publicar: uma peça sai para a rede social do cliente.
  "/api/meta-publish": "posts",
  "/api/linkedin-publish": "posts",
  "/api/tiktok-publish": "posts",
  "/api/youtube-publish": "posts",
  "/api/wp-publish": "posts",

  // Gerar com IA: uma peça nasce de uma chamada paga a um modelo.
  "/api/ai-generate": "ia",
  "/api/generate-image": "ia",
  "/api/kie-generate": "ia",
  "/api/analisar-produto": "ia",
  // Um pedido do Robô de Criativos conta uma vez, como no assistente. A
  // consulta (/api/criativos-status) não conta: acompanhar não é gerar.
  "/api/criativos": "ia",
  "/api/viral-intelligence-script": "ia",
  // A pesquisa lê a web e chama a IA: um uso. A avaliação manual não conta.
  "/api/viral-intelligence-pesquisa": "ia",
  "/api/instagram-carousel": "ia",
};

export function consumoDaRota(caminho: string): Recurso | null {
  return CONSUMO_POR_ROTA[caminho] ?? null;
}

/**
 * As ferramentas MCP que gastam, e o quê.
 *
 * O MCP é a segunda porta do produto, e ela não passa pelas rotas acima: o
 * assistente chama a ferramenta direto. Sem esta tabela, publicar pelo
 * assistente sairia de graça — e aí o limite não seria um limite, seria um
 * incômodo que se contorna trocando de porta.
 */
export const CONSUMO_POR_FERRAMENTA: Record<string, Recurso> = {
  generate_hyperframes_image: "ia",
  generate_hyperframes_video: "ia",
  create_post: "posts",
  publish_to_meta: "posts",
  publish_to_youtube: "posts",
  publish_to_linkedin: "posts",
  publish_to_tiktok: "posts",
  publish_article: "posts",
  remix_and_publish_video: "posts",

  generate_image: "ia",
  generate_video: "ia",
  generate_criativos: "ia",
  generate_carousel: "ia",
  generate_talking_video: "ia",
  generate_speech: "ia",
  generate_social_card: "ia",
  generate_viral_script: "ia",
  research_viral_opportunity: "ia",
  create_article: "ia",
};

export function consumoDaFerramenta(nome: string): Recurso | null {
  return CONSUMO_POR_FERRAMENTA[nome] ?? null;
}

/**
 * Para onde esta chamada de ferramenta publica.
 *
 * Cada ferramenta é lida do jeito que ela mesma se comporta, e não por um
 * padrão de nome — `publish_to_meta` tem `targets` com padrão "facebook", e
 * `create_post` sem `platforms` publica em TODAS as contas conectadas.
 *
 * O caso "todas" é resolvido cobrando as quatro redes do gratuito. É o que de
 * fato acontece com quem tem as conexões do plano, e errar para o lado de
 * cobrar a mais numa rede que o cliente nem conectou é melhor do que deixar a
 * publicação em massa passar de graça.
 */
export function redesDaFerramenta(nome: string, args: Record<string, unknown>): Rede[] {
  const nomeParaRede: Record<string, Rede> = {
    publish_to_youtube: "youtube",
    publish_to_tiktok: "tiktok",
    publish_to_linkedin: "linkedin",
    publish_article: "wordpress",
  };
  const direta = nomeParaRede[nome];
  if (direta) return [direta];

  if (nome === "publish_to_meta") {
    const alvos = Array.isArray(args.targets) ? args.targets.map(String) : ["facebook"];
    const redes = alvos.filter((a): a is "facebook" | "instagram" => a === "facebook" || a === "instagram");
    return redes.length > 0 ? redes : ["facebook"];
  }

  // create_post e remix_and_publish_video: a lista de plataformas, ou todas.
  const pedidas = Array.isArray(args.platforms) ? args.platforms.map((p) => String(p).toLowerCase()) : [];
  if (pedidas.length > 0) {
    const redes = pedidas.filter((p): p is Rede => (REDES as readonly string[]).includes(p));
    if (redes.length > 0) return redes;
  }
  return ["instagram", "facebook", "youtube", "tiktok"];
}
