// O que o atendente do WhatsApp sabe sobre o PostMulti IA.
//
// ─────────────────────── POR QUE MONTADO, E NÃO ESCRITO À MÃO ───────────────────────
//
// Um texto escrito à mão fica velho no dia em que um preço muda. Aqui cada
// pedaço vem da MESMA fonte que a tela usa:
//
//   preços e ciclos .......... PLANOS_PAGOS / diasDoCiclo (o que o checkout cobra)
//   limites .................. LIMITES e CONEXOES_POR_FAIXA (o que a trava aplica)
//   o que cada plano abre .... RECURSOS_POR_FAIXA (o que a trava de tela aplica)
//   recursos e primeiros passos, FAQ, privacidade, MCP, formas de pagamento
//                              ... o dicionário pt-BR (o que o site mostra)
//
// Mudou o preço ou o FAQ, o atendente já responde com o novo — sem ninguém
// lembrar de atualizar o robô. O teste baseDoAtendente.test.ts confere que o
// preço daqui é o do checkout.
//
// Não há "treino" de modelo: a base vai inteira no prompt de cada resposta, e a
// regra do prompt manda o atendente responder só com ela.

import { pt } from "../src/locales/pt-BR";
import { PLANOS_PAGOS, diasDoCiclo, CAMINHO_DOS_PLANOS } from "./pagamento";
import { LIMITES, type Faixa } from "./limitesDoPlano";
import { CONEXOES_POR_FAIXA } from "./contasConectadas";
import { RECURSOS_POR_FAIXA } from "./recursosDoPlano";

const APP = "PostMulti IA";
type Chave = keyof typeof pt;

/** Texto do site sem marcação: {app}, **negrito**, [link](/caminho). */
export function textoLimpo(texto: string, appUrl = ""): string {
  return texto
    .replace(/\{app\}/g, APP)
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\((\/[^)]*)\)/g, (_, rotulo: string, caminho: string) => `${rotulo} (${appUrl}${caminho})`)
    .replace(/\s+/g, " ")
    .trim();
}

const t = (chave: Chave, appUrl = "") => textoLimpo(String(pt[chave] ?? ""), appUrl);

const reais = (valor: number) => `R$ ${valor.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const dolares = (valor: number) => `US$ ${valor.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const limite = (n: number | null, unidade: string, ilimitado: string) => (n === null ? ilimitado : `${n} ${unidade}`);

function recursos(faixa: Faixa): string {
  return RECURSOS_POR_FAIXA[faixa].map((r) => t(`recurso.${r}` as Chave)).filter(Boolean).join(", ");
}

function conexoes(faixa: Faixa): string {
  const c = CONEXOES_POR_FAIXA[faixa];
  if (c.porProvedor === null) return "contas conectadas sem limite";
  const provedores = (c.provedores || []).map((p) => (p === "meta" ? "Meta (Instagram + Facebook)" : p === "youtube" ? "YouTube" : p === "tiktok" ? "TikTok" : p));
  return `${c.porProvedor} conta por rede (${provedores.join(", ")})`;
}

export function secaoDePlanos(appUrl = ""): string {
  const linhas: string[] = [];
  const free = LIMITES.free;
  linhas.push(`- Gratuito (R$ 0): ${limite(free.posts, "publicações por mês em cada rede", "publicações ilimitadas")}, ${limite(free.ia, "gerações de IA por mês", "gerações de IA ilimitadas")}, ${conexoes("free")}. Inclui: ${recursos("free")}.`);
  for (const plano of PLANOS_PAGOS) {
    const faixa = plano.id as Faixa;
    const l = LIMITES[faixa];
    if (!l) continue;
    linhas.push(
      `- ${plano.nome}: ${reais(plano.precoBRL.mensal)}/mês ou ${reais(plano.precoBRL.anual)}/ano ` +
      `(${dolares(plano.precoUSD.mensal)}/mês ou ${dolares(plano.precoUSD.anual)}/ano no cartão internacional). ` +
      `${limite(l.posts, "publicações por mês em cada rede", "publicações ilimitadas")}, ${limite(l.ia, "gerações de IA por mês", "gerações de IA ilimitadas")}, ${conexoes(faixa)}. Inclui: ${recursos(faixa)}.`,
    );
  }
  linhas.push(`- O plano mensal vale ${diasDoCiclo("mensal")} dias e o anual ${diasDoCiclo("anual")} dias; renovar soma aos dias que ainda restam.`);
  linhas.push(`- Pagamento: ${t("pagar.mercadopago")} (${t("pagar.mercadopagoDetalhe")}) ou ${t("pagar.stripe")}. O acesso é liberado automaticamente quando o pagamento é confirmado.`);
  linhas.push(`- Assinar ou renovar: ${appUrl}${CAMINHO_DOS_PLANOS}`);
  return linhas.join("\n");
}

const RECURSOS_DA_LANDING = [
  "criarPost", "max", "design", "videoIa", "talking", "legendar", "republicar",
  "publicarDireto", "conexoes", "scraping", "comentarioDm", "automacoes", "analytics", "status",
] as const;

/** Onde cada tela fica no menu — para o atendente dizer "vá em X". */
const TELAS: [Chave, string][] = [
  ["nav.painel", "/dashboard"], ["nav.criarPost", "/compose"], ["nav.agenda", "/agenda"],
  ["nav.contentStudio", "/estudio"], ["nav.scraping", "/scraping"], ["nav.viralIntelligence", "/inteligencia-viral"],
  ["nav.biblioteca", "/biblioteca"], ["nav.designTools", "/design-tools"], ["nav.criativos", "/criativos"],
  ["nav.videoStudio", "/video-studio"], ["nav.editorVideo", "/editor-video"], ["nav.max", "/max"],
  ["nav.automacoes", "/automations"], ["nav.comentarioDm", "/comment-automations"], ["nav.canais", "/accounts"],
  ["nav.perfis", "/perfis"], ["nav.status", "/status"], ["nav.configuracoes", "/settings"], ["nav.mcp", "/meu-mcp"],
];

/** Todas as perguntas do FAQ, na ordem da página, pelas chaves faq.gXqY / faq.gXaY. */
export function perguntasDoFaq(appUrl = ""): { grupo: string; pergunta: string; resposta: string }[] {
  const saida: { grupo: string; pergunta: string; resposta: string }[] = [];
  const chaves = Object.keys(pt) as Chave[];
  for (const chave of chaves) {
    const m = /^faq\.g(\d+)q(\d+)$/.exec(chave);
    if (!m) continue;
    const resposta = `faq.g${m[1]}a${m[2]}` as Chave;
    if (!(resposta in pt)) continue;
    saida.push({ grupo: t(`faq.g${m[1]}` as Chave), pergunta: t(chave), resposta: t(resposta, appUrl) });
  }
  return saida;
}

/**
 * A base inteira, em texto corrido para o prompt. `appUrl` completa os
 * caminhos ("/planos" vira o endereço do site) quando existe.
 */
export function baseDoAtendente(appUrl = ""): string {
  const url = appUrl.replace(/\/$/, "");
  const faq = perguntasDoFaq(url).map((f) => `P: ${f.pergunta}\nR: ${f.resposta}`).join("\n");
  return [
    `# O QUE É O ${APP.toUpperCase()}`,
    t("lp.hero.texto"),
    t("faq.g1a1"),
    t("lp.redesTexto"),
    "",
    "# PLANOS E PREÇOS",
    secaoDePlanos(url),
    "",
    "# RECURSOS",
    ...RECURSOS_DA_LANDING.map((id) => `- ${t(`lp.f.${id}` as Chave)}: ${t(`lp.f.${id}Desc` as Chave)}`),
    `- ${t("recurso.contentStudio")}: artigos otimizados para busca e para IA (SEO/AEO/GEO), reviews com link de afiliado e publicação no WordPress.`,
    `- ${t("recurso.criativos")}: gera variações de criativos (imagens de anúncio) a partir da foto do produto.`,
    `- ${t("recurso.inteligenciaViral")}: avalia oportunidades de conteúdo e sugere roteiros.`,
    `- ${t("nav.agenda")}: planeja e agenda os posts da semana em todas as redes.`,
    `- ${t("nav.videoStudio")} → Séries com personagens: elenco com até 4 fotos por personagem, falas com sincronia labial, várias versões por cena e montagem do episódio.`,
    "",
    "# ONDE FICA CADA TELA (menu lateral)",
    TELAS.map(([chave, caminho]) => `${t(chave)} (${url}${caminho})`).join("; "),
    "",
    "# PRIMEIROS PASSOS",
    ...[1, 2, 3, 4].map((n) => `${n}. ${t(`lp.passo${n}` as Chave)}: ${t(`lp.passo${n}Texto` as Chave)}`),
    "",
    "# INTEGRAÇÃO COM ASSISTENTES DE IA (MCP)",
    t("lp.mcpTexto"),
    "",
    "# PRIVACIDADE",
    t("lp.dif2Texto"),
    "",
    "# PERGUNTAS FREQUENTES",
    faq,
  ].join("\n");
}
