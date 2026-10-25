// Contas de cliente, planos e liberação de acesso.
//
// O QUE MUDA AQUI, E POR QUÊ:
//
// Até agora o PostMulti IA era de um dono só: uma senha (APP_PASSWORD) abria o
// aplicativo inteiro, e todo dado morava em chave única do KV — "api_keys",
// "profiles". Isso funciona para uma pessoa e quebra na segunda: a chave de API
// que o cliente A cadastrasse apareceria para o cliente B.
//
// O modelo passa a ser o mesmo de qualquer serviço com assinatura: o cliente
// cria conta, escolhe um plano, o dono libera, e o acesso vence sozinho. Cada
// conta cadastra as PRÓPRIAS chaves — Zernio, BytePlus, Kie.ai, Meta, LinkedIn,
// Google Cloud, o site dele. O dono não entrega chave nenhuma; entrega acesso.
//
// ============================ O ISOLAMENTO É O TODO ============================
//
// `chaveDaConta` é a peça mais importante deste arquivo, apesar de ser uma
// linha. Toda leitura e toda escrita de dado de cliente passa a ser prefixada
// pelo id da conta. Um endereço de KV esquecido sem prefixo é um vazamento de um
// cliente para outro — e é por isso que a função existe em vez de cada rota
// montar a string do seu jeito.
//
// ============================== ESTADOS DA CONTA ==============================
//
//   aguardando  criou a conta, ainda não foi liberada. Entra, vê a tela, e não
//               usa nada. É o estado que dá ao dono o controle que ele pediu:
//               ninguém usa sem ele liberar.
//   ativa       liberada, com data de vencimento.
//   vencida     passou da data. Não é um estado guardado: é calculado, senão
//               dependeria de alguém rodar uma limpeza no horário certo.
//   suspensa    o dono travou por algum motivo (atraso, abuso). Independe da
//               data.
//
// ============================== SENHA: PBKDF2 ==============================
//
// Guardar senha em texto puro é indefensável, e um hash rápido (SHA-256 puro)
// cai em minutos numa placa de vídeo. PBKDF2 com 100 mil iterações leva dezenas
// de milissegundos POR TENTATIVA, o que torna a força bruta cara.
//
// Isso custa CPU, e o custo é real: no plano gratuito da Cloudflare o limite é
// de 10 ms de CPU por requisição, e este cálculo estoura sozinho. No plano pago
// o padrão é 30 SEGUNDOS por requisição — três ordens de grandeza de folga. O
// PostMulti IA já roda em plano pago por causa dos contêineres do HyperFrames,
// então a conta fecha; num eventual plano gratuito, o login quebraria.

import { type KVNamespace } from "./kvStore";

/** KV com `list`, que o KV de verdade tem e a interface compartilhada não declara. */
interface KVComLista extends KVNamespace {
  list?(options: { prefix: string }): Promise<{ keys: { name: string }[] }>;
  delete?(key: string): Promise<void>;
}

export type EstadoDaConta = "aguardando" | "ativa" | "suspensa";

export interface Conta {
  id: string;
  email: string;
  nome: string;
  /** Derivado com PBKDF2. A senha em si nunca é guardada. */
  senhaHash: string;
  senhaSal: string;
  criadaEm: number;
  estado: EstadoDaConta;
  /** Nome do plano, livre: "mensal", "anual", "teste". */
  plano?: string;
  liberadaEm?: number;
  /** Segundos desde a época. Ausente enquanto a conta não foi liberada. */
  expiraEm?: number;
  /** Nota do dono sobre este cliente. Nunca vai para a tela do cliente. */
  observacao?: string;
  /** WhatsApp do cliente, só dígitos com DDI. Opcional. */
  whatsapp?: string;
  /**
   * O cliente ACEITOU receber mensagens automáticas no WhatsApp. Sem isto
   * nenhuma mensagem sai para ele, mesmo com número cadastrado — a Meta exige
   * o consentimento, e a LGPD também.
   */
  whatsappOptIn?: boolean;
  /** Quando o aceite foi dado (segundos). Prova do consentimento. */
  whatsappOptInEm?: number;
  /**
   * Quando a senha foi REDEFINIDA pelo link de "esqueci minha senha". Toda
   * sessão nascida antes disso deixa de valer — quem pediu o link pode estar
   * justamente tirando o acesso de alguém que tinha a sessão.
   */
  senhaTrocadaEm?: number;
}

/** O que pode sair para a tela: tudo menos o que serve para entrar na conta. */
export type ContaPublica = Omit<Conta, "senhaHash" | "senhaSal">;

export type MotivoDaConta = "ativa" | "aguardando-liberacao" | "vencida" | "suspensa";

export interface VeredictoDaConta {
  liberado: boolean;
  motivo: MotivoDaConta;
  /**
   * Frase pronta para a tela do cliente, em português.
   *
   * Continua existindo porque nem todo consumidor deste veredito é a tela —
   * o middleware devolve este texto no corpo do 403, e ali não há idioma de
   * ninguém para consultar. A TELA, porém, escreve a própria frase a partir
   * de `motivo`: ela sabe o idioma de quem está lendo, e este campo não.
   */
  texto: string;
  /**
   * A nota que o DONO escreveu ao suspender, quando escreveu.
   *
   * Vem separada do `texto` justamente para a tela conseguir traduzir a frase
   * padrão sem traduzir a frase de outra pessoa — reescrever o recado do dono
   * noutro idioma seria inventar o que ele quis dizer.
   */
  observacao?: string;
  diasAteVencer?: number;
}

const ITERACOES = 100_000;
const DIA_S = 24 * 60 * 60;

const CHAVE_CONTA = (id: string) => `conta:${id}`;
const CHAVE_EMAIL = (email: string) => `conta_email:${normalizarEmail(email)}`;
const CHAVE_INDICE = "contas:indice";

const te = new TextEncoder();

function b64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/**
 * Prefixo de toda chave de dado de cliente.
 *
 * NÃO monte esta string à mão em outro lugar. Uma chave sem prefixo mistura o
 * dado de dois clientes, e o erro é silencioso: nada quebra, só aparece o dado
 * errado para a pessoa errada.
 */
export function chaveDaConta(contaId: string, chave: string): string {
  return `c:${contaId}:${chave}`;
}

/** Prefixo dos arquivos daquele cliente no R2, pela mesma razão. */
export function pastaDaConta(contaId: string): string {
  return `contas/${contaId}/`;
}

export function normalizarEmail(email: string): string {
  return String(email || "").trim().toLowerCase();
}

export function emailValido(email: string): boolean {
  const e = normalizarEmail(email);
  return e.length >= 5 && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

/** Oito caracteres. Curto o bastante para ninguém desistir, longo o bastante para não ser "123". */
export const TAMANHO_MINIMO_DA_SENHA = 8;

async function derivar(senha: string, salBase64: string): Promise<string> {
  const sal = Uint8Array.from(atob(salBase64), (c) => c.charCodeAt(0));
  const base = await crypto.subtle.importKey("raw", te.encode(senha), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: sal.buffer as ArrayBuffer, iterations: ITERACOES, hash: "SHA-256" },
    base,
    256,
  );
  return b64(new Uint8Array(bits));
}

/** Comparação de tempo constante: o tempo de resposta não pode entregar o acerto parcial. */
function iguaisEmTempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let saida = 0;
  for (let i = 0; i < a.length; i++) saida |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return saida === 0;
}

export function semSegredos(conta: Conta): ContaPublica {
  const { senhaHash: _h, senhaSal: _s, ...resto } = conta;
  return resto;
}

export async function lerConta(kv: KVComLista | undefined, id: string): Promise<Conta | null> {
  if (!kv || !id) return null;
  const bruto = await kv.get(CHAVE_CONTA(id));
  if (!bruto) return null;
  try {
    return JSON.parse(bruto) as Conta;
  } catch {
    return null;
  }
}

export async function lerContaPorEmail(kv: KVComLista | undefined, email: string): Promise<Conta | null> {
  if (!kv || !emailValido(email)) return null;
  const id = await kv.get(CHAVE_EMAIL(email));
  return id ? lerConta(kv, id) : null;
}

export async function salvarConta(kv: KVComLista, conta: Conta): Promise<void> {
  await kv.put(CHAVE_CONTA(conta.id), JSON.stringify(conta));
}

async function lerIndice(kv: KVComLista): Promise<string[]> {
  const bruto = await kv.get(CHAVE_INDICE);
  if (!bruto) return [];
  try {
    const lista = JSON.parse(bruto);
    return Array.isArray(lista) ? (lista as string[]) : [];
  } catch {
    return [];
  }
}

async function inserirNoIndice(kv: KVComLista, id: string): Promise<void> {
  const indice = await lerIndice(kv);
  if (indice.includes(id)) return;
  indice.push(id);
  await kv.put(CHAVE_INDICE, JSON.stringify(indice));
}

export interface DadosDeCadastro {
  email: string;
  senha: string;
  nome?: string;
  /** Já normalizado (só dígitos com DDI) por quem chamou. */
  whatsapp?: string;
  whatsappOptIn?: boolean;
}

/**
 * Resultado de criar conta ou trocar senha.
 *
 * Campos opcionais em vez de união discriminada porque este projeto compila com
 * `strict: false`: sem `strictNullChecks`, o TypeScript não estreita
 * `{ ok: true } | { ok: false }`, e todo chamador teria de fazer conversão à
 * mão. Tipo honesto com o compilador que existe vale mais que tipo elegante que
 * não funciona aqui.
 */
export interface ResultadoDeCadastro {
  ok: boolean;
  conta?: Conta;
  erro?: string;
}

/**
 * Cria a conta. Ela nasce AGUARDANDO: entrar é uma coisa, usar é outra.
 *
 * É exatamente aqui que fica o controle pedido — ninguém usa o aplicativo sem o
 * dono liberar, mesmo tendo conseguido se cadastrar.
 */
export async function criarConta(kv: KVComLista | undefined, dados: DadosDeCadastro): Promise<ResultadoDeCadastro> {
  if (!kv) return { ok: false, erro: "Armazenamento (KV) não configurado no Cloudflare." };
  const email = normalizarEmail(dados.email);
  if (!emailValido(email)) return { ok: false, erro: "E-mail inválido." };
  if (String(dados.senha || "").length < TAMANHO_MINIMO_DA_SENHA) {
    return { ok: false, erro: `A senha precisa de pelo menos ${TAMANHO_MINIMO_DA_SENHA} caracteres.` };
  }
  if (await kv.get(CHAVE_EMAIL(email))) return { ok: false, erro: "Já existe uma conta com este e-mail." };

  const sal = b64(crypto.getRandomValues(new Uint8Array(16)));
  const conta: Conta = {
    id: crypto.randomUUID(),
    email,
    nome: String(dados.nome || "").trim() || email.split("@")[0],
    senhaHash: await derivar(dados.senha, sal),
    senhaSal: sal,
    criadaEm: Math.floor(Date.now() / 1000),
    estado: "aguardando",
    ...(dados.whatsapp ? {
      whatsapp: dados.whatsapp,
      whatsappOptIn: dados.whatsappOptIn === true,
      ...(dados.whatsappOptIn === true ? { whatsappOptInEm: Math.floor(Date.now() / 1000) } : {}),
    } : {}),
  };

  // A conta primeiro, o apontador de e-mail depois: se a segunda escrita
  // falhar, sobra um registro órfão — chato — em vez de um e-mail apontando
  // para uma conta que não existe, que quebraria o login.
  await salvarConta(kv, conta);
  await kv.put(CHAVE_EMAIL(email), conta.id);
  await inserirNoIndice(kv, conta.id);
  return { ok: true, conta };
}

/** Confere e-mail e senha. `null` para qualquer falha — sem dizer qual das duas errou. */
export async function autenticar(kv: KVComLista | undefined, email: string, senha: string): Promise<Conta | null> {
  const conta = await lerContaPorEmail(kv, email);
  if (!conta) return null;
  const tentativa = await derivar(String(senha || ""), conta.senhaSal);
  return iguaisEmTempoConstante(tentativa, conta.senhaHash) ? conta : null;
}

export async function trocarSenha(
  kv: KVComLista,
  conta: Conta,
  novaSenha: string,
  opcoes?: { senhaTrocadaEm?: number },
): Promise<ResultadoDeCadastro> {
  if (String(novaSenha || "").length < TAMANHO_MINIMO_DA_SENHA) {
    return { ok: false, erro: `A senha precisa de pelo menos ${TAMANHO_MINIMO_DA_SENHA} caracteres.` };
  }
  const sal = b64(crypto.getRandomValues(new Uint8Array(16)));
  const atualizada: Conta = {
    ...conta,
    senhaSal: sal,
    senhaHash: await derivar(novaSenha, sal),
    ...(typeof opcoes?.senhaTrocadaEm === "number"
      ? { senhaTrocadaEm: Math.max(conta.senhaTrocadaEm ?? 0, opcoes.senhaTrocadaEm) }
      : {}),
  };
  await salvarConta(kv, atualizada);
  return { ok: true, conta: atualizada };
}

/**
 * Todas as contas, para o painel do dono.
 *
 * O índice é a fonte, e `list` conserta o que ele tenha perdido: o KV não tem
 * transação, então duas contas criadas no mesmo instante podem se atropelar na
 * escrita do índice. Perder um cliente da lista do dono seria pior que a leitura
 * extra.
 */
export async function listarContas(kv: KVComLista | undefined): Promise<ContaPublica[]> {
  if (!kv) return [];
  const ids = new Set(await lerIndice(kv));

  if (typeof kv.list === "function") {
    try {
      const { keys } = await kv.list({ prefix: "conta:" });
      for (const { name } of keys) {
        // "conta:<id>" sim; "conta_email:<email>" não — o prefixo pega os dois.
        if (name.startsWith("conta:")) ids.add(name.slice("conta:".length));
      }
    } catch {
      // Sem `list`, o índice basta.
    }
  }

  const contas: ContaPublica[] = [];
  for (const id of ids) {
    const conta = await lerConta(kv, id);
    if (conta) contas.push(semSegredos(conta));
  }
  return contas.sort((a, b) => b.criadaEm - a.criadaEm);
}

/**
 * O dono libera o acesso: é esta chamada que transforma cadastro em cliente.
 *
 * Renovar é chamar de novo. Quando a conta ainda está no prazo, os dias somam
 * ao que resta em vez de recomeçar de hoje — senão renovar cedo custaria dias
 * ao cliente, e ninguém renovaria antes de vencer.
 */
export async function liberarConta(
  kv: KVComLista,
  conta: Conta,
  opcoes: { dias: number; plano?: string; observacao?: string },
  agoraS = Math.floor(Date.now() / 1000),
): Promise<Conta> {
  const dias = Math.max(1, Math.floor(Number(opcoes.dias) || 0));
  const base = conta.expiraEm && conta.expiraEm > agoraS ? conta.expiraEm : agoraS;
  const atualizada: Conta = {
    ...conta,
    estado: "ativa",
    plano: opcoes.plano ?? conta.plano,
    liberadaEm: conta.liberadaEm ?? agoraS,
    expiraEm: base + dias * DIA_S,
    observacao: opcoes.observacao ?? conta.observacao,
  };
  await salvarConta(kv, atualizada);
  return atualizada;
}

/** Trava a conta independentemente da data — atraso, abuso, o que for. */
export async function suspenderConta(kv: KVComLista, conta: Conta, observacao?: string): Promise<Conta> {
  const atualizada: Conta = { ...conta, estado: "suspensa", observacao: observacao ?? conta.observacao };
  await salvarConta(kv, atualizada);
  return atualizada;
}

/** Destrava sem mexer no vencimento: se o prazo já passou, continua vencida. */
export async function reativarConta(kv: KVComLista, conta: Conta): Promise<Conta> {
  const atualizada: Conta = { ...conta, estado: conta.expiraEm ? "ativa" : "aguardando" };
  await salvarConta(kv, atualizada);
  return atualizada;
}

/**
 * Esta conta pode usar o aplicativo agora?
 *
 * "Vencida" é calculado, e não guardado, de propósito: um estado guardado
 * dependeria de alguém rodar uma varredura no horário certo, e a conta ficaria
 * aberta até a varredura passar.
 */
export function avaliarConta(conta: Conta | ContaPublica | null, agoraS = Math.floor(Date.now() / 1000)): VeredictoDaConta {
  if (!conta) {
    return { liberado: false, motivo: "suspensa", texto: "Conta não encontrada." };
  }
  if (conta.estado === "suspensa") {
    return {
      liberado: false,
      motivo: "suspensa",
      texto: conta.observacao || "Sua conta está suspensa. Fale com o suporte do PostMulti IA.",
      observacao: conta.observacao,
    };
  }
  if (conta.estado === "aguardando" || !conta.expiraEm) {
    return {
      liberado: false,
      motivo: "aguardando-liberacao",
      texto: "Sua conta foi criada e está aguardando a liberação do acesso. Assim que o plano for confirmado, tudo é liberado.",
    };
  }
  if (agoraS > conta.expiraEm) {
    return { liberado: false, motivo: "vencida", texto: "Seu plano venceu. Renove para voltar a usar o PostMulti IA." };
  }
  return {
    liberado: true,
    motivo: "ativa",
    texto: "Plano ativo.",
    diasAteVencer: Math.max(0, Math.floor((conta.expiraEm - agoraS) / DIA_S)),
  };
}

/**
 * O dono é o e-mail configurado em PMIA_DONO_EMAIL.
 *
 * Sem essa variável, NINGUÉM é dono — nem o primeiro que se cadastrar. Um
 * painel que se abre para quem chegar primeiro seria pior que não ter painel.
 */
export function ehDono(conta: Conta | ContaPublica | null, env: { PMIA_DONO_EMAIL?: string }): boolean {
  if (!conta || !env.PMIA_DONO_EMAIL) return false;
  return normalizarEmail(conta.email) === normalizarEmail(env.PMIA_DONO_EMAIL);
}
