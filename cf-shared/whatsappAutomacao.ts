// Automação de WhatsApp pela API oficial: avisos para o dono, mensagens para
// os clientes e o atendente com IA.
//
// ─────────────────────── ONDE CADA COISA MORA ───────────────────────
//
// Credenciais: variáveis de ambiente (ver cf-shared/whatsappApi.ts).
// Configuração (quem recebe, nomes dos modelos, instruções do atendente): uma
// chave GLOBAL do KV, `whatsapp_automacao` — é da instalação, só o dono grava.
// Marcas de "já avisado", opt-out, histórico de conversa: chaves globais com
// prefixo `wa_`, todas com prazo de validade.
//
// ─────────────────────── MODELOS (TEMPLATES) ───────────────────────
//
// Mensagem que INICIA conversa só sai por modelo aprovado na Meta. Cada modelo
// é criado pelo dono no WhatsApp Manager com o nome que ele digitar aqui e
// exatamente estas variáveis:
//
//   aviso ao dono          {{1}} = o texto do aviso inteiro
//   boas-vindas            {{1}} = nome do cliente
//   pagamento confirmado   {{1}} = nome · {{2}} = plano · {{3}} = válido até
//   vencimento próximo     {{1}} = nome · {{2}} = dias que faltam · {{3}} = data
//
// Nome de modelo em branco = aquela mensagem desligada.
//
// ─────────────────────── NADA AQUI LANÇA ───────────────────────
//
// Tudo isto roda depois de algo que importa mais (criar conta, creditar
// pagamento, o relógio da fila de DMs). Um erro de WhatsApp não pode derrubar
// nenhum deles — as funções públicas engolem a falha e devolvem o que houve.

import { type KVNamespace } from "./kvStore";
import { listarContas, type Conta } from "./contas";
import { avaliarAviso, TTL_DA_MARCA, type ContaParaAvisar } from "./avisoDeVencimento";
import { generateServerText } from "./serverAi";
import { baseDoAtendente } from "./baseDoAtendente";
import { DEFAULT_SERVER_MODEL } from "./aiModels";
import { enviarTemplate, enviarTexto, faltaParaEnviar, numeroValido, type MensagemRecebida, type ResultadoWhatsapp, type WhatsappApiEnv } from "./whatsappApi";

export {
  CHAVE_WHATSAPP_AUTOMACAO, WHATSAPP_AUTOMACAO_PADRAO, validarAutomacao, type WhatsappAutomacao,
} from "./whatsappConfig";
import { CHAVE_WHATSAPP_AUTOMACAO, WHATSAPP_AUTOMACAO_PADRAO, type WhatsappAutomacao } from "./whatsappConfig";

/**
 * O texto que vinha de fábrica antes da base automática. Guardado por quem
 * salvou o painel naquela versão, ele entraria como "informação do dono" —
 * que vale por cima da base — e dizia sete redes, contra as seis do site.
 */
const INSTRUCOES_DE_FABRICA_ANTIGAS =
  "O PostMulti IA é uma plataforma para criar conteúdo com IA e publicar em várias redes sociais (Instagram, Facebook, TikTok, LinkedIn, YouTube, X e Pinterest) de um lugar só, com agenda, vídeos e artigos. Os planos e preços estão na página de planos do site.";

export async function lerAutomacao(kv: KVNamespace | undefined): Promise<WhatsappAutomacao> {
  const bruto = await kv?.get(CHAVE_WHATSAPP_AUTOMACAO).catch(() => null);
  if (!bruto) return WHATSAPP_AUTOMACAO_PADRAO;
  try {
    const salvo = JSON.parse(bruto) as Partial<WhatsappAutomacao>;
    const p = WHATSAPP_AUTOMACAO_PADRAO;
    return {
      ...p, ...salvo,
      avisosDono: { ...p.avisosDono, ...(salvo.avisosDono || {}) },
      clientes: { ...p.clientes, ...(salvo.clientes || {}) },
      atendente: {
        ...p.atendente, ...(salvo.atendente || {}),
        ...(salvo.atendente?.instrucoes?.trim() === INSTRUCOES_DE_FABRICA_ANTIGAS ? { instrucoes: "" } : {}),
      },
    };
  } catch {
    return WHATSAPP_AUTOMACAO_PADRAO;
  }
}

// ───────────────────────────── opt-out ─────────────────────────────

const CHAVE_OPTOUT = (numero: string) => `wa_optout:${numero}`;
/** Quem escreve uma destas palavras sozinha deixa de receber mensagens automáticas. */
export const PALAVRAS_DE_SAIDA = ["sair", "parar", "pare", "stop", "cancelar"];

export async function saiuDasMensagens(kv: KVNamespace | undefined, numero: string): Promise<boolean> {
  return Boolean(await kv?.get(CHAVE_OPTOUT(numero)).catch(() => null));
}

// ───────────────────────────── fase 2: avisos ao dono ─────────────────────────────

export type EventoDoDono = "cadastro" | "pagamento" | "vencimento" | "atendimentoHumano";

/** Manda um aviso ao número do dono, se aquele evento estiver ligado. Nunca lança. */
export async function avisarDono(
  kv: KVNamespace | undefined, env: WhatsappApiEnv, evento: EventoDoDono, texto: string,
): Promise<ResultadoWhatsapp | null> {
  try {
    const config = await lerAutomacao(kv);
    const avisos = config.avisosDono;
    if (!avisos.ativo || !avisos[evento] || !avisos.template || !numeroValido(config.donoNumero)) return null;
    return await enviarTemplate(env, config.donoNumero, avisos.template, config.idioma, [texto]);
  } catch {
    return null;
  }
}

// ───────────────────────────── fase 3: mensagens aos clientes ─────────────────────────────

/** A conta pode receber mensagem automática? Número válido, aceite dado e sem "SAIR". */
export async function podeReceber(kv: KVNamespace | undefined, conta: Pick<Conta, "whatsapp" | "whatsappOptIn">): Promise<boolean> {
  if (!conta.whatsappOptIn || !numeroValido(conta.whatsapp)) return false;
  return !(await saiuDasMensagens(kv, conta.whatsapp!));
}

export type MensagemAoCliente = "boasVindas" | "pagamento" | "vencimento";

/** Manda o modelo configurado para aquele momento. Nunca lança. */
export async function mensagemAoCliente(
  kv: KVNamespace | undefined, env: WhatsappApiEnv, conta: Pick<Conta, "whatsapp" | "whatsappOptIn">,
  tipo: MensagemAoCliente, parametros: string[],
): Promise<ResultadoWhatsapp | null> {
  try {
    const config = await lerAutomacao(kv);
    const modelo = config.clientes[tipo];
    if (!config.clientes.ativo || !modelo) return null;
    if (!(await podeReceber(kv, conta))) return null;
    return await enviarTemplate(env, conta.whatsapp!, modelo, config.idioma, parametros);
  } catch {
    return null;
  }
}

export const dataCurta = (segundos: number) =>
  new Date(segundos * 1000).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Novo cadastro: aviso ao dono + boas-vindas ao cliente. Nunca lança. */
export async function aoCadastrar(kv: KVNamespace | undefined, env: WhatsappApiEnv, conta: Conta): Promise<void> {
  await avisarDono(kv, env, "cadastro", `Novo cadastro no PostMulti IA: ${conta.nome} (${conta.email}). Libere o acesso no painel de clientes.`);
  await mensagemAoCliente(kv, env, conta, "boasVindas", [conta.nome]);
}

/** Pagamento creditado: aviso ao dono + confirmação ao cliente. Nunca lança. */
export async function aoConfirmarPagamento(
  kv: KVNamespace | undefined, env: WhatsappApiEnv, conta: Conta, plano: string, dias: number,
): Promise<void> {
  const ate = conta.expiraEm ? dataCurta(conta.expiraEm) : "-";
  await avisarDono(kv, env, "pagamento", `Pagamento confirmado: ${conta.nome} (${conta.email}), plano ${plano}, ${dias} dias, válido até ${ate}.`);
  await mensagemAoCliente(kv, env, conta, "pagamento", [conta.nome, plano, ate]);
}

// ───────────────────────────── vencimento (varredura) ─────────────────────────────

/** Uma passada por hora basta — o vencimento não muda dentro de uma hora. */
export const INTERVALO_DA_VARREDURA_S = 60 * 60;
export const CHAVE_DA_VARREDURA = "wa_venc:ultima_passada";
const marcaCliente = (id: string, expiraEm: number) => `wa_venc:${id}:${expiraEm}`;
const marcaDono = (id: string, expiraEm: number) => `wa_venc_dono:${id}:${expiraEm}`;

interface KVComLista extends KVNamespace {
  list?(options: { prefix: string }): Promise<{ keys: { name: string }[] }>;
}

export interface ResumoDaVarredura { rodou: boolean; clientes: number; dono: number }

/**
 * Avisa quem vence nos próximos dias (mesma régua do e-mail) e conta ao dono.
 * Nunca lança. Chamada pelo relógio da fila de DMs (process-comment-queue),
 * que já bate a cada 5 min pelas Pages — não depende de publicar o Worker.
 */
export async function varrerVencimentosWhatsapp(
  kv: KVComLista | undefined, env: WhatsappApiEnv, agoraS = Math.floor(Date.now() / 1000),
): Promise<ResumoDaVarredura> {
  const vazio = { rodou: false, clientes: 0, dono: 0 };
  if (!kv || faltaParaEnviar(env).length) return vazio;
  try {
    const config = await lerAutomacao(kv);
    const clientesLigado = config.clientes.ativo && !!config.clientes.vencimento;
    const donoLigado = config.avisosDono.ativo && config.avisosDono.vencimento;
    if (!clientesLigado && !donoLigado) return vazio;
    const ultima = Number(await kv.get(CHAVE_DA_VARREDURA)) || 0;
    if (agoraS - ultima < INTERVALO_DA_VARREDURA_S) return vazio;
    await kv.put(CHAVE_DA_VARREDURA, String(agoraS), { expirationTtl: TTL_DA_MARCA });

    const resumo: ResumoDaVarredura = { rodou: true, clientes: 0, dono: 0 };
    for (const conta of await listarContas(kv)) {
      const veredicto = avaliarAviso(conta as ContaParaAvisar, agoraS);
      if (!veredicto.avisar) continue;
      const expiraEm = conta.expiraEm ?? 0;
      const data = dataCurta(expiraEm);
      if (clientesLigado && !(await kv.get(marcaCliente(conta.id, expiraEm)))) {
        const envio = await mensagemAoCliente(kv, env, conta, "vencimento", [conta.nome, String(veredicto.diasRestantes), data]);
        // Só marca o que SAIU: uma falha momentânea não pode calar o aviso do ciclo.
        if (envio?.enviado) {
          await kv.put(marcaCliente(conta.id, expiraEm), "1", { expirationTtl: TTL_DA_MARCA });
          resumo.clientes++;
        }
      }
      if (donoLigado && !(await kv.get(marcaDono(conta.id, expiraEm)))) {
        const envio = await avisarDono(kv, env, "vencimento", `Plano vencendo: ${conta.nome} (${conta.email}) vence em ${veredicto.diasRestantes} dia(s), ${data}.`);
        if (envio?.enviado) {
          await kv.put(marcaDono(conta.id, expiraEm), "1", { expirationTtl: TTL_DA_MARCA });
          resumo.dono++;
        }
      }
    }
    return resumo;
  } catch {
    return vazio;
  }
}

// ───────────────────────────── fase 4: atendente ─────────────────────────────

const DIA_S = 24 * 60 * 60;
const CHAVE_MENSAGEM_VISTA = (id: string) => `wa_msg:${id}`;
const CHAVE_HUMANO = (numero: string) => `wa_humano:${numero}`;
const CHAVE_CONVERSA = (numero: string) => `wa_conversa:${numero}`;
const CHAVE_USO_DO_DIA = (dia: string) => `wa_ia:${dia}`;
const MAX_TURNOS = 12;
/** Pedir estas palavras passa a conversa para uma pessoa por 24 h. */
export const PALAVRAS_DE_HUMANO = ["atendente", "humano", "pessoa", "falar com alguem", "falar com alguém"];

interface Turno { papel: "cliente" | "atendente"; texto: string }

const semAcento = (texto: string) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export type Resposta =
  | { acao: "ignorada"; motivo: string }
  | { acao: "respondida"; texto: string; envio: ResultadoWhatsapp };

interface ChavesDeIa { openai?: string; openrouter?: string; model?: string }

async function chavesDeIa(kv: KVNamespace): Promise<ChavesDeIa> {
  try {
    const bruto = await kv.get("api_keys");
    return bruto ? (JSON.parse(bruto) as ChavesDeIa) : {};
  } catch {
    return {};
  }
}

export function promptDoAtendente(config: WhatsappAutomacao, historico: Turno[], appUrl: string): string {
  const conversa = historico.map((t) => `${t.papel === "cliente" ? "Cliente" : "Atendente"}: ${t.texto}`).join("\n");
  const extras = config.atendente.instrucoes.trim();
  return `Você é o atendente virtual do PostMulti IA no WhatsApp.

BASE DE CONHECIMENTO (gerada do próprio aplicativo — é a sua fonte de verdade)
${baseDoAtendente(appUrl)}
${extras ? `\nINFORMAÇÕES DO DONO (valem por cima da base quando houver conflito)\n${extras}\n` : ""}
REGRAS
- Responda no idioma do cliente (normalmente português do Brasil), com cordialidade e de forma direta.
- A conversa é no celular: responda só o que foi perguntado, em poucas frases. Para "como faço", use passos curtos numerados, dizendo o nome da tela no menu.
- Use SOMENTE a base e as informações do dono. Não invente preços, prazos, recursos, descontos ou promessas. Se a resposta não estiver aí, diga que não tem essa informação e que a pessoa pode digitar ATENDENTE para falar com alguém da equipe.
- Você não vê a conta, os pagamentos nem os posts de ninguém. Problema em conta específica (pagamento que não liberou, post com erro): peça para digitar ATENDENTE.
- Nunca peça senha, código de verificação, dados de cartão ou documentos.
- Sem markdown, títulos ou tabelas. Emojis com moderação.
- Se a pessoa não quiser mais receber mensagens, diga que basta enviar SAIR.

CONVERSA ATÉ AGORA
${conversa}

Escreva somente a próxima resposta do Atendente.`;
}

/**
 * Trata uma mensagem recebida. Nunca lança.
 *
 * Ordem: repetida → dono → SAIR → modo humano → pedido de humano → limite do
 * dia → IA. Cada saída antes da IA existe para não gastar crédito à toa.
 */
export async function atenderMensagem(
  kv: KVNamespace | undefined, env: WhatsappApiEnv & { APP_URL?: string }, msg: MensagemRecebida,
  hoje = new Date().toISOString().slice(0, 10),
): Promise<Resposta> {
  if (!kv) return { acao: "ignorada", motivo: "sem-kv" };
  try {
    // A Meta reentrega o mesmo evento quando não recebe 200 a tempo.
    if (await kv.get(CHAVE_MENSAGEM_VISTA(msg.id))) return { acao: "ignorada", motivo: "repetida" };
    await kv.put(CHAVE_MENSAGEM_VISTA(msg.id), "1", { expirationTtl: 2 * DIA_S });

    const config = await lerAutomacao(kv);
    if (msg.de === config.donoNumero) return { acao: "ignorada", motivo: "dono" };
    const texto = semAcento(msg.texto);

    if (PALAVRAS_DE_SAIDA.includes(texto)) {
      await kv.put(CHAVE_OPTOUT(msg.de), String(Math.floor(Date.now() / 1000)));
      const envio = await enviarTexto(env, msg.de, "Pronto, você não vai mais receber mensagens automáticas do PostMulti IA. Se mudar de ideia, é só escrever VOLTAR.");
      return { acao: "respondida", texto: "optout", envio };
    }
    if (texto === "voltar") {
      await kv.delete?.(CHAVE_OPTOUT(msg.de));
      const envio = await enviarTexto(env, msg.de, "Tudo certo, você voltou a receber as mensagens do PostMulti IA.");
      return { acao: "respondida", texto: "optin", envio };
    }

    if (!config.atendente.ativo) return { acao: "ignorada", motivo: "atendente-desligado" };
    if (await kv.get(CHAVE_HUMANO(msg.de))) return { acao: "ignorada", motivo: "com-humano" };

    if (PALAVRAS_DE_HUMANO.some((palavra) => texto.includes(semAcento(palavra)))) {
      await kv.put(CHAVE_HUMANO(msg.de), "1", { expirationTtl: DIA_S });
      await avisarDono(kv, env, "atendimentoHumano", `${msg.nome || "Um cliente"} (+${msg.de}) pediu atendimento humano no WhatsApp: "${msg.texto.slice(0, 300)}"`);
      const envio = await enviarTexto(env, msg.de, "Certo! Vou chamar uma pessoa da equipe para continuar com você aqui mesmo. Em breve alguém responde.");
      return { acao: "respondida", texto: "humano", envio };
    }

    if (msg.tipo !== "text" && !msg.texto) {
      const envio = await enviarTexto(env, msg.de, "Por enquanto eu só consigo ler mensagens de texto. Pode escrever sua dúvida? Se preferir falar com alguém, digite ATENDENTE.");
      return { acao: "respondida", texto: "nao-texto", envio };
    }

    // O limite é da instalação inteira: protege o crédito de IA do dono de um
    // número que mande mensagem sem parar.
    const usados = Number(await kv.get(CHAVE_USO_DO_DIA(hoje))) || 0;
    if (usados >= config.atendente.limiteDiario) {
      await kv.put(CHAVE_HUMANO(msg.de), "1", { expirationTtl: DIA_S });
      await avisarDono(kv, env, "atendimentoHumano", `O atendente automático atingiu o limite do dia. ${msg.nome || "Um cliente"} (+${msg.de}) escreveu: "${msg.texto.slice(0, 300)}"`);
      const envio = await enviarTexto(env, msg.de, "Obrigado pela mensagem! Uma pessoa da equipe vai responder você aqui em breve.");
      return { acao: "respondida", texto: "limite", envio };
    }
    await kv.put(CHAVE_USO_DO_DIA(hoje), String(usados + 1), { expirationTtl: 2 * DIA_S });

    const historico = (await kv.get(CHAVE_CONVERSA(msg.de)).then((b) => (b ? (JSON.parse(b) as Turno[]) : [])).catch(() => [])) as Turno[];
    historico.push({ papel: "cliente", texto: msg.texto.slice(0, 1000) });

    const chaves = await chavesDeIa(kv);
    let resposta: string;
    try {
      resposta = (await generateServerText(
        { openai: chaves.openai || null, openrouter: chaves.openrouter || null, model: chaves.model || DEFAULT_SERVER_MODEL },
        promptDoAtendente(config, historico.slice(-MAX_TURNOS), (env.APP_URL || "").trim()),
        700, "minimal", "auto",
      )).trim().slice(0, 1500);
    } catch {
      resposta = "";
    }
    if (!resposta) {
      await kv.put(CHAVE_HUMANO(msg.de), "1", { expirationTtl: DIA_S });
      await avisarDono(kv, env, "atendimentoHumano", `O atendente automático não conseguiu responder (IA indisponível). ${msg.nome || "Um cliente"} (+${msg.de}): "${msg.texto.slice(0, 300)}"`);
      resposta = "Obrigado pela mensagem! Uma pessoa da equipe vai responder você aqui em breve.";
    }
    historico.push({ papel: "atendente", texto: resposta });
    await kv.put(CHAVE_CONVERSA(msg.de), JSON.stringify(historico.slice(-MAX_TURNOS)), { expirationTtl: DIA_S });
    const envio = await enviarTexto(env, msg.de, resposta);
    return { acao: "respondida", texto: resposta, envio };
  } catch {
    return { acao: "ignorada", motivo: "erro" };
  }
}
