// A API oficial do WhatsApp (WhatsApp Cloud API, da Meta).
//
// ─────────────────────── O QUE MORA EM SEGREDO, E O QUE NÃO ───────────────────────
//
// As credenciais são variáveis de ambiente do Cloudflare (Settings → Variables
// and Secrets), nunca KV nem tela: quem tem o token manda mensagem em nome da
// empresa.
//
//   WHATSAPP_TOKEN            token de acesso permanente (usuário do sistema)
//   WHATSAPP_PHONE_NUMBER_ID  o "Phone number ID" do número da empresa
//   WHATSAPP_APP_SECRET       "App secret" do app Meta — assina o webhook
//   WHATSAPP_VERIFY_TOKEN     texto livre combinado com a Meta na verificação
//
// ─────────────────────── POR QUE O ENVIO NUNCA LANÇA ───────────────────────
//
// Mesma regra do e-mail (cf-shared/email.ts): o aviso sai DEPOIS de creditar
// um pagamento ou criar uma conta. Uma falha de WhatsApp virando exceção faria
// o webhook do pagamento responder erro e o provedor reenviar — por causa de
// uma mensagem. Então os envios devolvem o que houve e quem chamou decide.
//
// Sem as variáveis, nada é enviado e nada quebra: a instalação que não usa a
// API simplesmente não as define.

export interface WhatsappApiEnv {
  WHATSAPP_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_APP_SECRET?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  /** Versão da Graph API; padrão abaixo. */
  WHATSAPP_GRAPH_VERSION?: string;
}

const VERSAO_PADRAO = "v21.0";

export type ResultadoWhatsapp =
  | { enviado: true; id: string }
  | { enviado: false; motivo: "sem-credenciais" | "sem-destinatario" | "recusado" | "erro"; detalhe?: string };

/** O que falta configurar para ENVIAR (o webhook tem a sua própria conferência). */
export function faltaParaEnviar(env: WhatsappApiEnv): string[] {
  const falta: string[] = [];
  if (!(env.WHATSAPP_TOKEN || "").trim()) falta.push("WHATSAPP_TOKEN");
  if (!(env.WHATSAPP_PHONE_NUMBER_ID || "").trim()) falta.push("WHATSAPP_PHONE_NUMBER_ID");
  return falta;
}

/** O que falta para RECEBER mensagens (o atendente). */
export function faltaParaReceber(env: WhatsappApiEnv): string[] {
  const falta: string[] = [];
  if (!(env.WHATSAPP_APP_SECRET || "").trim()) falta.push("WHATSAPP_APP_SECRET");
  if (!(env.WHATSAPP_VERIFY_TOKEN || "").trim()) falta.push("WHATSAPP_VERIFY_TOKEN");
  return falta;
}

/** Só dígitos, 12 a 15 (E.164 com DDI). A API recusa o resto de qualquer jeito. */
export function numeroValido(numero: string | undefined | null): boolean {
  return /^\d{12,15}$/.test(String(numero || ""));
}

async function postar(env: WhatsappApiEnv, para: string, corpo: Record<string, unknown>): Promise<ResultadoWhatsapp> {
  if (faltaParaEnviar(env).length) return { enviado: false, motivo: "sem-credenciais" };
  if (!numeroValido(para)) return { enviado: false, motivo: "sem-destinatario" };
  const versao = (env.WHATSAPP_GRAPH_VERSION || VERSAO_PADRAO).trim();
  const url = `https://graph.facebook.com/${versao}/${encodeURIComponent(env.WHATSAPP_PHONE_NUMBER_ID!.trim())}/messages`;
  try {
    const resposta = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN!.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: para, ...corpo }),
    });
    const dados = (await resposta.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } };
    if (!resposta.ok) {
      // O motivo da Meta vai junto: "template name does not exist" e "outside
      // the 24h window" são os dois erros de toda primeira configuração.
      return { enviado: false, motivo: "recusado", detalhe: dados.error?.message || `HTTP ${resposta.status}` };
    }
    return { enviado: true, id: String(dados.messages?.[0]?.id || "") };
  } catch (erro) {
    return { enviado: false, motivo: "erro", detalhe: erro instanceof Error ? erro.message : "falha de rede" };
  }
}

/**
 * Mensagem de modelo (template) — a ÚNICA forma de iniciar conversa com
 * alguém. O modelo precisa estar aprovado na Meta, com o mesmo nome, idioma e
 * número de variáveis {{1}}, {{2}}… que `parametros`.
 */
export function enviarTemplate(
  env: WhatsappApiEnv, para: string, nome: string, idioma: string, parametros: string[] = [],
): Promise<ResultadoWhatsapp> {
  const template: Record<string, unknown> = { name: nome.trim(), language: { code: (idioma || "pt_BR").trim() } };
  if (parametros.length) {
    // Variável de modelo não aceita quebra de linha, tab nem 4+ espaços seguidos.
    const limpar = (texto: string) => texto.replace(/[\r\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim().slice(0, 1000) || "-";
    template.components = [{ type: "body", parameters: parametros.map((texto) => ({ type: "text", text: limpar(texto) })) }];
  }
  return postar(env, para, { type: "template", template });
}

/**
 * Texto livre — só vale dentro da janela de 24 h depois da última mensagem
 * que a PESSOA mandou. É o que o atendente usa para responder.
 */
export function enviarTexto(env: WhatsappApiEnv, para: string, texto: string): Promise<ResultadoWhatsapp> {
  return postar(env, para, { type: "text", text: { preview_url: false, body: texto.slice(0, 4000) } });
}

// ───────────────────────────── webhook ─────────────────────────────

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Confere o `X-Hub-Signature-256` (HMAC-SHA256 do corpo cru com o App Secret). */
export async function assinaturaValida(corpoCru: string, cabecalho: string | null, segredo: string): Promise<boolean> {
  if (!cabecalho?.startsWith("sha256=") || !segredo) return false;
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const assinatura = new Uint8Array(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(corpoCru)));
  const esperado = Array.from(assinatura, (b) => b.toString(16).padStart(2, "0")).join("");
  return timingSafeEqual(esperado, cabecalho.slice("sha256=".length));
}

export interface MensagemRecebida {
  id: string;
  /** Número de quem mandou, só dígitos. */
  de: string;
  /** Nome de perfil do WhatsApp, quando vem. */
  nome: string;
  tipo: string;
  /** Texto da mensagem (vazio quando não é texto). */
  texto: string;
}

interface PayloadWhatsapp {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: {
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        messages?: { id?: string; from?: string; type?: string; text?: { body?: string }; button?: { text?: string }; interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } } }[];
      };
    }[];
  }[];
}

/** Tira as mensagens de um evento do webhook. Status de entrega e o resto são ignorados. */
export function extrairMensagens(payload: unknown): MensagemRecebida[] {
  const dados = payload as PayloadWhatsapp;
  if (dados?.object !== "whatsapp_business_account") return [];
  const saida: MensagemRecebida[] = [];
  for (const entrada of dados.entry || []) {
    for (const mudanca of entrada.changes || []) {
      if (mudanca.field !== "messages") continue;
      const nomes = new Map((mudanca.value?.contacts || []).map((c) => [String(c.wa_id || ""), String(c.profile?.name || "")]));
      for (const m of mudanca.value?.messages || []) {
        const de = String(m.from || "").replace(/\D/g, "");
        if (!m.id || !de) continue;
        const texto = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "";
        saida.push({ id: m.id, de, nome: nomes.get(de) || "", tipo: String(m.type || ""), texto: String(texto).trim() });
      }
    }
  }
  return saida;
}
