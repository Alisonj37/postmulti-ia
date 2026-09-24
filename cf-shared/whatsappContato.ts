// O botão "Falar no WhatsApp" da landing page e do checkout.
//
// É um link wa.me — abre a conversa no WhatsApp de quem clica, com uma
// mensagem já escrita. Não usa a API do WhatsApp, não custa nada e não depende
// de conta Meta. O número é o do DONO, configurado no painel de clientes; ele
// fica numa chave global do KV (fora do `c:<id>:` de qualquer cliente), porque
// é da instalação e não de uma conta.

export const CHAVE_WHATSAPP_CONTATO = "whatsapp_contato";
/** Disparado na janela quando o dono salva — o botão flutuante se atualiza. */
export const EVENTO_WHATSAPP_ATUALIZADO = "pmia:whatsapp-contato";

export interface WhatsappContato {
  ativo: boolean;
  /** Só dígitos, com DDI: 5511999998888. */
  numero: string;
  /** Mensagem que já vem escrita na conversa. */
  mensagem: string;
}

export const WHATSAPP_CONTATO_PADRAO: WhatsappContato = {
  ativo: false,
  numero: "",
  mensagem: "Olá! Vim pelo site do PostMulti IA e tenho uma dúvida.",
};

const MAX_MENSAGEM = 500;

/**
 * Deixa só os dígitos e confere o tamanho de um número internacional (E.164:
 * até 15 dígitos, com DDI). Número brasileiro sem DDI (10 ou 11 dígitos) ganha
 * o 55 — é o erro mais comum de quem digita o próprio número.
 */
export function normalizarNumero(entrada: string): string {
  const digitos = String(entrada || "").replace(/\D/g, "");
  const comDdi = digitos.length === 10 || digitos.length === 11 ? `55${digitos}` : digitos;
  if (comDdi.length < 12 || comDdi.length > 15) {
    throw new Error("Número inválido. Use DDI + DDD + número, por exemplo 55 11 99999-8888.");
  }
  return comDdi;
}

export function validarContato(entrada: unknown): WhatsappContato {
  const dados = (entrada && typeof entrada === "object" ? entrada : {}) as Record<string, unknown>;
  const ativo = dados.ativo === true;
  const mensagem = String(dados.mensagem ?? "").trim().slice(0, MAX_MENSAGEM);
  const bruto = String(dados.numero ?? "").trim();
  // Desligado pode ficar sem número; ligado, não.
  if (!ativo && !bruto) return { ativo, numero: "", mensagem };
  return { ativo, numero: normalizarNumero(bruto), mensagem };
}

/** Link que abre a conversa. `origem` diz de qual página a pessoa veio. */
export function linkDoWhatsapp(contato: Pick<WhatsappContato, "numero" | "mensagem">, origem?: string): string {
  const texto = [contato.mensagem.trim(), origem ? `(${origem})` : ""].filter(Boolean).join(" ");
  const base = `https://wa.me/${contato.numero}`;
  return texto ? `${base}?text=${encodeURIComponent(texto)}` : base;
}
