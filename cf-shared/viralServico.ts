// Inteligência Viral: um caminho só para a tela e para o assistente (MCP).
//
// Antes eram duas cópias do roteiro (a rota e o viralMcp), e a nota vinha
// inteira dos controles que a própria pessoa ajustava — o app devolvia a média
// do que ela disse, com o nome de "inteligência".
//
// Agora há dois modos:
//
//   pesquisa → a IA procura o tema na web (com as chaves de busca da conta),
//              sugere as cinco notas, mostra as fontes REAIS e escreve ideias
//              no idioma do público. A pessoa pode ajustar as notas depois.
//   manual   → as notas da pessoa, como antes, sem gasto nenhum.
//
// Rede e armazenamento chegam de fora (`deps`), para as regras daqui serem
// testadas sem internet e os dois chamadores não divergirem.

import {
  analyzeOpportunity,
  clampSignal,
  type OpportunityAnalysis,
  type OpportunityIdea,
  type OpportunityInput,
  type OpportunitySignal,
} from "./viralIntelligence";

// ───────────────────────── idiomas, plataformas, países ─────────────────────────

export const IDIOMAS_DO_ROTEIRO = [
  { id: "pt-BR", nome: "Português (Brasil)", paraIa: "português do Brasil" },
  { id: "pt-PT", nome: "Português (Portugal)", paraIa: "português europeu" },
  { id: "en", nome: "English", paraIa: "English" },
  { id: "es", nome: "Español", paraIa: "español" },
  { id: "fr", nome: "Français", paraIa: "français" },
  { id: "ht", nome: "Kreyòl ayisyen", paraIa: "créole haïtien (Kreyòl ayisyen)" },
] as const;
export type IdiomaDoRoteiro = (typeof IDIOMAS_DO_ROTEIRO)[number]["id"];

export const PLATAFORMAS_VIRAIS = [
  "TikTok",
  "Instagram Reels",
  "YouTube Shorts",
  "YouTube",
  "Facebook",
  "LinkedIn",
  "Pinterest",
  "X (Twitter)",
] as const;

/** País → idioma provável do público. A pessoa pode trocar na tela. */
export const PAISES_VIRAIS: { nome: string; idioma: IdiomaDoRoteiro }[] = [
  { nome: "Brasil", idioma: "pt-BR" },
  { nome: "Portugal", idioma: "pt-PT" },
  { nome: "Angola", idioma: "pt-PT" },
  { nome: "Moçambique", idioma: "pt-PT" },
  { nome: "Haiti", idioma: "ht" },
  { nome: "França", idioma: "fr" },
  { nome: "Canadá", idioma: "fr" },
  { nome: "Bélgica", idioma: "fr" },
  { nome: "Estados Unidos", idioma: "en" },
  { nome: "Reino Unido", idioma: "en" },
  { nome: "México", idioma: "es" },
  { nome: "Espanha", idioma: "es" },
  { nome: "Argentina", idioma: "es" },
  { nome: "República Dominicana", idioma: "es" },
];

export function idiomaDoPais(pais: string): IdiomaDoRoteiro {
  const alvo = pais.trim().toLowerCase();
  return PAISES_VIRAIS.find((p) => p.nome.toLowerCase() === alvo)?.idioma ?? "pt-BR";
}

export function idiomaValido(bruto: unknown, pais: string): IdiomaDoRoteiro {
  const id = String(bruto ?? "");
  return IDIOMAS_DO_ROTEIRO.some((i) => i.id === id) ? (id as IdiomaDoRoteiro) : idiomaDoPais(pais);
}

function idiomaParaIa(id: IdiomaDoRoteiro): string {
  return IDIOMAS_DO_ROTEIRO.find((i) => i.id === id)?.paraIa ?? "português do Brasil";
}

// ───────────────────────── registro ─────────────────────────

export interface FonteDaPesquisa {
  titulo: string;
  url: string;
  trecho: string;
}

export interface PesquisaViral {
  resumo: string;
  /** Por que cada nota ficou como ficou — a nota deixa de ser caixa-preta. */
  porque: Partial<Record<keyof OpportunitySignal, string>>;
  sinaisSugeridos: OpportunitySignal;
  fontes: FonteDaPesquisa[];
}

export interface RoteiroViral {
  title: string;
  hook: string;
  problem: string;
  promise: string;
  development: string[];
  proof: string;
  cta: string;
  script: string;
  scenes: { visual: string; narration: string }[];
}

export interface ViralOpportunityRecord {
  id: string;
  createdAt: number;
  input: OpportunityInput;
  analysis: OpportunityAnalysis;
  source: "manual" | "pesquisa";
  sourceUrls: string[];
  idioma?: IdiomaDoRoteiro;
  pesquisa?: PesquisaViral;
  /** O roteiro gerado fica guardado: reabrir pelo histórico não paga de novo. */
  brief?: RoteiroViral;
}

export const PREFIXO_DO_REGISTRO = "viral_opportunity:";
/** Os ids, mais novo primeiro. É o que faz o histórico mostrar os RECENTES. */
export const CHAVE_DO_INDICE = "viral_opportunity_index";
export const TAMANHO_DO_INDICE = 100;

const limpar = (valor: unknown, max: number) => String(valor ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function urlsHttps(valor: unknown, max = 5): string[] {
  if (!Array.isArray(valor)) return [];
  const urls: string[] = [];
  for (const item of valor) {
    try {
      const url = new URL(String(item).trim());
      if (url.protocol === "https:" && !urls.includes(url.toString())) urls.push(url.toString());
    } catch {
      /* URL inválida não entra */
    }
    if (urls.length >= max) break;
  }
  return urls;
}

export function lerSinais(bruto: unknown): OpportunitySignal {
  const s = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  return {
    growth: clampSignal(Number(s.growth)),
    competition: clampSignal(Number(s.competition)),
    freshness: clampSignal(Number(s.freshness)),
    formatFit: clampSignal(Number(s.formatFit)),
    evidenceQuality: clampSignal(Number(s.evidenceQuality)),
  };
}

/** O pedido limpo, ou a mensagem do que falta. */
export function lerPedido(corpo: Record<string, unknown>): { input: OpportunityInput; idioma: IdiomaDoRoteiro; sourceUrls: string[] } | string {
  const input: OpportunityInput = {
    topic: limpar(corpo.topic, 180),
    niche: limpar(corpo.niche, 100),
    country: limpar(corpo.country, 80),
    platform: limpar(corpo.platform, 60),
    signals: lerSinais(corpo.signals),
  };
  if (input.topic.length < 3 || !input.niche || !input.country || !input.platform) {
    return "Informe tema, nicho, país e plataforma.";
  }
  return {
    input,
    idioma: idiomaValido(corpo.idioma, input.country),
    sourceUrls: urlsHttps(corpo.sourceUrls ?? corpo.source_urls),
  };
}

// ───────────────────────── armazenamento ─────────────────────────

export interface KvDoViral {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<unknown>;
  list?: (options: { prefix: string }) => Promise<{ keys: Array<{ name: string }> }>;
}

function ehRegistro(valor: unknown): valor is ViralOpportunityRecord {
  if (!valor || typeof valor !== "object") return false;
  const r = valor as Partial<ViralOpportunityRecord>;
  return typeof r.id === "string" && typeof r.createdAt === "number" && !!r.input && !!r.analysis;
}

export async function lerRegistro(kv: KvDoViral, id: string): Promise<ViralOpportunityRecord | null> {
  try {
    const cru = await kv.get(PREFIXO_DO_REGISTRO + id);
    const valor = cru ? JSON.parse(cru) : null;
    return ehRegistro(valor) && valor.id === id ? valor : null;
  } catch {
    return null;
  }
}

async function lerIndice(kv: KvDoViral): Promise<string[] | null> {
  try {
    const cru = await kv.get(CHAVE_DO_INDICE);
    const lista = cru ? JSON.parse(cru) : null;
    return Array.isArray(lista) ? lista.filter((i): i is string => typeof i === "string") : null;
  } catch {
    return null;
  }
}

export async function guardarRegistro(kv: KvDoViral, registro: ViralOpportunityRecord, novo: boolean): Promise<void> {
  await kv.put(PREFIXO_DO_REGISTRO + registro.id, JSON.stringify(registro));
  if (!novo) return;
  const indice = (await lerIndice(kv)) ?? [];
  await kv.put(CHAVE_DO_INDICE, JSON.stringify([registro.id, ...indice.filter((i) => i !== registro.id)].slice(0, TAMANHO_DO_INDICE)));
}

/**
 * Os registros mais recentes.
 *
 * Antes: os 100 primeiros da listagem do KV, que vem em ordem ALFABÉTICA do id
 * (um UUID aleatório) — passada a centena, as análises novas sumiam. O índice
 * resolve; registros antigos, de antes dele, são achados uma vez pela
 * listagem e entram no índice.
 */
export async function listarRegistros(kv: KvDoViral, quantos = 30): Promise<ViralOpportunityRecord[]> {
  let indice = await lerIndice(kv);
  if (!indice && kv.list) {
    const { keys } = await kv.list({ prefix: PREFIXO_DO_REGISTRO });
    const antigos = (await Promise.all(keys.map(({ name }) => lerRegistro(kv, name.slice(PREFIXO_DO_REGISTRO.length)))))
      .filter((r): r is ViralOpportunityRecord => !!r)
      .sort((a, b) => b.createdAt - a.createdAt);
    indice = antigos.map((r) => r.id).slice(0, TAMANHO_DO_INDICE);
    await kv.put(CHAVE_DO_INDICE, JSON.stringify(indice));
  }
  const ids = (indice ?? []).slice(0, quantos);
  return (await Promise.all(ids.map((id) => lerRegistro(kv, id)))).filter((r): r is ViralOpportunityRecord => !!r);
}

// ───────────────────────── análise ─────────────────────────

export interface DepsDoViral {
  novoId(): string;
  agora(): number;
}

export function analisarManual(
  deps: DepsDoViral,
  pedido: { input: OpportunityInput; idioma: IdiomaDoRoteiro; sourceUrls: string[] },
): ViralOpportunityRecord {
  return {
    id: deps.novoId(),
    createdAt: deps.agora(),
    input: pedido.input,
    analysis: analyzeOpportunity(pedido.input),
    source: "manual",
    sourceUrls: pedido.sourceUrls,
    idioma: pedido.idioma,
  };
}

/** Troca as notas e refaz a conta — as ideias da pesquisa ficam. */
export function recalcular(registro: ViralOpportunityRecord, sinais: OpportunitySignal): ViralOpportunityRecord {
  const input = { ...registro.input, signals: sinais };
  const refeito = analyzeOpportunity(input);
  return {
    ...registro,
    input,
    analysis: { ...refeito, ideas: registro.source === "pesquisa" ? registro.analysis.ideas : refeito.ideas },
  };
}

export interface ResultadoDeBusca {
  title?: string;
  url: string;
  content: string;
}

export interface DepsDaPesquisa extends DepsDoViral {
  buscar(consulta: string, foco: "web" | "news"): Promise<ResultadoDeBusca[]>;
  /** Lê uma página que a PESSOA indicou. Opcional. */
  extrair?(url: string): Promise<ResultadoDeBusca>;
  escrever(prompt: string): Promise<string>;
}

export const MAXIMO_DE_FONTES = 8;

export function promptDaPesquisa(input: OpportunityInput, idioma: IdiomaDoRoteiro, fontes: FonteDaPesquisa[]): string {
  const lista = fontes.map((f, i) => `[${i + 1}] ${f.titulo}\n${f.url}\n${f.trecho}`).join("\n\n");
  return `Você é um estrategista de conteúdo para redes sociais. Avalie se vale a pena criar conteúdo sobre o tema abaixo AGORA, usando SOMENTE as fontes listadas.

TEMA: ${input.topic}
NICHO: ${input.niche}
PAÍS / MERCADO: ${input.country}
PLATAFORMA: ${input.platform}
IDIOMA DO PÚBLICO: ${idiomaParaIa(idioma)}

FONTES ENCONTRADAS NA WEB:
${lista || "(nenhuma fonte encontrada)"}

Dê notas de 0 a 100:
- growth: o interesse pelo tema parece crescer, segundo as fontes?
- competition: quanto já se fala disso (100 = saturado)?
- freshness: as fontes são recentes e o assunto é atual?
- formatFit: o tema funciona em vídeo/post curto na plataforma?
- evidenceQuality: as fontes são confiáveis e realmente falam do tema? Poucas ou fracas = nota baixa.

REGRAS
- Não invente números, datas, estatísticas nem fatos que não estejam nas fontes.
- Se as fontes forem poucas ou fracas, diga isso no resumo e dê notas prudentes.
- "fontes" em cada ideia são os NÚMEROS das fontes acima que sustentam a ideia.
- Escreva resumo, justificativas e ideias em ${idiomaParaIa(idioma)}.
- Ideias originais: não copie títulos nem frases das fontes.

Retorne APENAS JSON válido:
{"resumo":"", "sinais":{"growth":0,"competition":0,"freshness":0,"formatFit":0,"evidenceQuality":0}, "porque":{"growth":"","competition":"","freshness":"","formatFit":"","evidenceQuality":""}, "ideias":[{"title":"","hook":"","angle":"","outline":["",""],"cta":"","fontes":[1]}]}`;
}

function lerJson(texto: string): Record<string, unknown> {
  const cru = texto.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cru) as Record<string, unknown>;
  } catch {
    const achado = cru.match(/\{[\s\S]*\}/);
    if (achado) {
      try {
        return JSON.parse(achado[0]) as Record<string, unknown>;
      } catch {
        /* segue */
      }
    }
    return {};
  }
}

export function lerRespostaDaPesquisa(texto: string, fontes: FonteDaPesquisa[]): {
  resumo: string;
  sinais: OpportunitySignal;
  porque: PesquisaViral["porque"];
  ideias: OpportunityIdea[];
} {
  const valor = lerJson(texto);
  const porqueCru = (valor.porque && typeof valor.porque === "object" ? valor.porque : {}) as Record<string, unknown>;
  const porque: PesquisaViral["porque"] = {};
  for (const k of ["growth", "competition", "freshness", "formatFit", "evidenceQuality"] as const) {
    const t = limpar(porqueCru[k], 240);
    if (t) porque[k] = t;
  }
  const ideias: OpportunityIdea[] = (Array.isArray(valor.ideias) ? valor.ideias : [])
    .slice(0, 3)
    .map((item) => {
      const i = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      // A fonte citada precisa existir na lista: o modelo não inventa link.
      const citadas = (Array.isArray(i.fontes) ? i.fontes : [])
        .map((n) => fontes[Number(n) - 1]?.titulo)
        .filter((t): t is string => !!t);
      const angulo = limpar(i.angle, 240);
      return {
        title: limpar(i.title, 140),
        hook: limpar(i.hook, 260),
        angle: citadas.length ? `${angulo} (${citadas.slice(0, 2).join("; ")})` : angulo,
        outline: (Array.isArray(i.outline) ? i.outline : []).slice(0, 5).map((o) => limpar(o, 160)).filter(Boolean),
        cta: limpar(i.cta, 200),
      };
    })
    .filter((i) => i.title && i.hook);
  const resumo = limpar(valor.resumo, 900);
  if (!resumo || ideias.length === 0) throw new Error("A IA não devolveu uma análise utilizável. Tente de novo.");
  return { resumo, sinais: lerSinais(valor.sinais), porque, ideias };
}

/**
 * Pesquisa de verdade: procura na web, lê as páginas que a pessoa indicou e
 * pede à IA as notas, o porquê de cada uma e as ideias — tudo amarrado às
 * fontes encontradas. As fontes guardadas são as da BUSCA, nunca as que o
 * modelo diria ter visto.
 */
export async function pesquisarOportunidade(
  deps: DepsDaPesquisa,
  pedido: { input: OpportunityInput; idioma: IdiomaDoRoteiro; sourceUrls: string[] },
): Promise<ViralOpportunityRecord> {
  const { input, idioma } = pedido;
  const consulta = `${input.topic} ${input.niche} ${input.country}`.trim();

  const fontes: FonteDaPesquisa[] = [];
  const adicionar = (r: ResultadoDeBusca) => {
    if (!r?.url || fontes.some((f) => f.url === r.url) || fontes.length >= MAXIMO_DE_FONTES) return;
    fontes.push({ titulo: limpar(r.title || r.url, 160), url: r.url, trecho: limpar(r.content, 500) });
  };

  // As páginas que a pessoa indicou vêm primeiro: foram escolhidas por ela.
  if (deps.extrair) {
    for (const url of pedido.sourceUrls.slice(0, 3)) {
      try {
        adicionar(await deps.extrair(url));
      } catch {
        /* uma página que não abre não derruba a pesquisa */
      }
    }
  }

  const falhas: string[] = [];
  for (const foco of ["news", "web"] as const) {
    try {
      (await deps.buscar(consulta, foco)).forEach(adicionar);
    } catch (erro) {
      falhas.push(erro instanceof Error ? erro.message : String(erro));
    }
  }
  if (fontes.length === 0) {
    throw new Error(falhas[0] || "A pesquisa não encontrou nenhuma fonte sobre o tema. Tente um tema mais específico ou avalie com suas notas.");
  }

  const resposta = lerRespostaDaPesquisa(await deps.escrever(promptDaPesquisa(input, idioma, fontes)), fontes);
  const comSinais = { ...input, signals: resposta.sinais };
  const conta = analyzeOpportunity(comSinais);

  return {
    id: deps.novoId(),
    createdAt: deps.agora(),
    input: comSinais,
    analysis: { ...conta, ideas: resposta.ideias },
    source: "pesquisa",
    sourceUrls: pedido.sourceUrls,
    idioma,
    pesquisa: { resumo: resposta.resumo, porque: resposta.porque, sinaisSugeridos: resposta.sinais, fontes },
  };
}

// ───────────────────────── roteiro ─────────────────────────

export function promptDoRoteiro(registro: ViralOpportunityRecord): string {
  const { input, analysis } = registro;
  const idioma = idiomaParaIa(registro.idioma ?? idiomaDoPais(input.country));
  const ideia = analysis.ideas[0];
  const fontes = registro.pesquisa?.fontes ?? [];
  return `Crie um briefing e roteiro ORIGINAL em ${idioma}. Não copie criadores, anúncios ou textos de referência; use a oportunidade abaixo como estratégia.

OPORTUNIDADE
Tema: ${input.topic}
Nicho: ${input.niche}
País: ${input.country}
Plataforma: ${input.platform}
Score: ${analysis.score}/100
Recomendação: ${analysis.recommendation}
Ideia-base: ${ideia?.title || input.topic}
Hook-base: ${ideia?.hook || ""}
${registro.pesquisa ? `\nO QUE A PESQUISA ENCONTROU\n${registro.pesquisa.resumo}\n\nFONTES\n${fontes.map((f, i) => `[${i + 1}] ${f.titulo} — ${f.url}`).join("\n")}\n` : ""}
REGRAS
- Todo o texto em ${idioma}.
- Não invente fatos, resultados, números ou prova social. Em "proof", cite só o que estiver nas fontes acima (pelo título); sem fonte, escreva uma orientação honesta de como provar.
- Crie uma abordagem própria, não uma adaptação frase a frase de qualquer conteúdo.
- Não inclua chaves, URLs privadas ou instruções técnicas.
- Roteiro de 30 a 45 segundos, natural para narração.
- Retorne somente JSON válido:
{"title":"", "hook":"", "problem":"", "promise":"", "development":["",""], "proof":"", "cta":"", "script":"", "scenes":[{"visual":"","narration":""}]}`;
}

export function lerRoteiro(texto: string, tituloReserva: string): RoteiroViral {
  const valor = lerJson(texto);
  const scenes = (Array.isArray(valor.scenes) ? valor.scenes : [])
    .slice(0, 6)
    .map((cena) => {
      const c = (cena && typeof cena === "object" ? cena : {}) as Record<string, unknown>;
      return { visual: limpar(c.visual, 240), narration: limpar(c.narration, 360) };
    })
    .filter((c) => c.visual || c.narration);
  const roteiro: RoteiroViral = {
    title: limpar(valor.title, 120) || tituloReserva,
    hook: limpar(valor.hook, 260),
    problem: limpar(valor.problem, 360),
    promise: limpar(valor.promise, 360),
    development: (Array.isArray(valor.development) ? valor.development : []).slice(0, 4).map((d) => limpar(d, 240)).filter(Boolean),
    proof: limpar(valor.proof, 360),
    cta: limpar(valor.cta, 220),
    script: limpar(valor.script, 2600),
    scenes,
  };
  if (!roteiro.hook || !roteiro.script || roteiro.scenes.length === 0) {
    throw new Error("A IA respondeu sem uma estrutura de roteiro válida. Tente novamente.");
  }
  return roteiro;
}

/** Gera o roteiro e o GUARDA no registro. */
export async function gerarRoteiro(
  kv: KvDoViral,
  escrever: (prompt: string) => Promise<string>,
  id: string,
): Promise<{ opportunityId: string; brief: RoteiroViral }> {
  const registro = await lerRegistro(kv, id);
  if (!registro) throw new Error("Oportunidade não encontrada.");
  const brief = lerRoteiro(await escrever(promptDoRoteiro(registro)), registro.input.topic);
  await guardarRegistro(kv, { ...registro, brief }, false);
  return { opportunityId: id, brief };
}

/**
 * A chave que liga e desliga. LIGADA por padrão: antes era o contrário, e
 * sem a variável no Cloudflare a página respondia "desligada" para todo
 * mundo. Continua dando para desligar na hora com VIRAL_INTELLIGENCE_ENABLED=false.
 */
export function viralLigada(valor: string | undefined): boolean {
  return (valor ?? "").trim().toLowerCase() !== "false";
}
