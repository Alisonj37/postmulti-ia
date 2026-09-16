// O envio de e-mail.
//
// ─────────────────────────── POR QUE RESEND, E NÃO SMTP ───────────────────────────
//
// O aplicativo roda em Cloudflare Workers, que NÃO abre conexão TCP para porta
// de SMTP. Qualquer biblioteca de e-mail tradicional é inútil aqui. O que
// funciona é uma API por HTTP, e o Resend é isso com plano gratuito de 3 mil
// mensagens por mês — folgado para o volume de avisos de assinatura.
//
// ──────────────── POR QUE O ENVIO NUNCA DERRUBA QUEM O CHAMOU ────────────────
//
// Esta é a decisão que mais importa no arquivo. O e-mail de compra confirmada
// sai DEPOIS de creditar o pagamento. Se uma falha de envio virasse exceção, o
// webhook responderia erro, o Mercado Pago reenviaria o aviso, e a trava de
// idempotência recusaria o segundo — resultado: o cliente pagou, recebeu os
// dias, e o painel do Mercado Pago fica vermelho para sempre por causa de um
// e-mail.
//
// Pior ainda seria creditar antes e falhar depois num ponto que desfizesse o
// crédito. Então: `enviarEmail` NUNCA lança. Devolve o que houve, e quem chamou
// decide se registra.
//
// Sem chave configurada ele também não reclama — a instalação que não quer
// e-mail simplesmente não define a variável, e tudo segue funcionando.

export interface EmailEnv {
  /** A chave da API do Resend. Ausente desliga o envio, sem quebrar nada. */
  RESEND_API_KEY?: string;
  /**
   * Quem assina os e-mails, no formato "Nome <conta@dominio>".
   *
   * O domínio precisa estar verificado no Resend. Sem isso o envio é recusado
   * com 403 — e é o erro mais comum na primeira configuração.
   */
  EMAIL_REMETENTE?: string;
  /** O endereço do aplicativo, para os links dentro da mensagem. */
  APP_URL?: string;
}

export interface Mensagem {
  para: string;
  assunto: string;
  html: string;
  /** A versão em texto puro. Sem ela, filtro de spam pontua pior. */
  texto: string;
}

export type ResultadoDoEnvio =
  | { enviado: true; id: string }
  | { enviado: false; motivo: "sem-chave" | "sem-remetente" | "sem-destinatario" | "recusado" | "erro"; detalhe?: string };

const API = "https://api.resend.com/emails";

/** Um endereço com cara de endereço. Não valida a existência — só o formato. */
export function emailPlausivel(valor: unknown): boolean {
  const texto = String(valor || "").trim();
  return texto.length >= 6 && texto.length <= 320 && /^[^\s@]+@[^\s@.]+\.[^\s@]+$/.test(texto);
}

/**
 * Manda a mensagem. NUNCA lança — ver o cabeçalho.
 */
export async function enviarEmail(env: EmailEnv, mensagem: Mensagem): Promise<ResultadoDoEnvio> {
  const chave = (env.RESEND_API_KEY || "").trim();
  if (!chave) return { enviado: false, motivo: "sem-chave" };

  const remetente = (env.EMAIL_REMETENTE || "").trim();
  if (!remetente) return { enviado: false, motivo: "sem-remetente" };

  if (!emailPlausivel(mensagem.para)) return { enviado: false, motivo: "sem-destinatario" };

  try {
    const resposta = await fetch(API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${chave}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: remetente,
        to: [mensagem.para],
        subject: mensagem.assunto,
        html: mensagem.html,
        text: mensagem.texto,
      }),
    });

    const corpo = (await resposta.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!resposta.ok) {
      // O motivo do Resend vai junto: "domain is not verified" é o que quase
      // sempre aparece na primeira tentativa, e adivinhar isso custa uma tarde.
      return { enviado: false, motivo: "recusado", detalhe: corpo.message || `HTTP ${resposta.status}` };
    }
    return { enviado: true, id: String(corpo.id || "") };
  } catch (erro) {
    return { enviado: false, motivo: "erro", detalhe: erro instanceof Error ? erro.message : "falha de rede" };
  }
}
