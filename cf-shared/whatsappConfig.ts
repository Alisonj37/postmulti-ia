// Configuração da automação de WhatsApp — só dados e validação, sem nada de
// servidor, para a tela do dono poder importar sem arrastar contas, IA e
// envio para o pacote do navegador. A lógica mora em whatsappAutomacao.ts.

export const CHAVE_WHATSAPP_AUTOMACAO = "whatsapp_automacao";

export interface WhatsappAutomacao {
  /** Número que recebe os avisos do dono (só dígitos, com DDI). */
  donoNumero: string;
  /** Código de idioma dos modelos na Meta. */
  idioma: string;
  avisosDono: {
    ativo: boolean;
    template: string;
    cadastro: boolean;
    pagamento: boolean;
    vencimento: boolean;
    atendimentoHumano: boolean;
  };
  clientes: {
    ativo: boolean;
    boasVindas: string;
    pagamento: string;
    vencimento: string;
  };
  atendente: {
    ativo: boolean;
    /** O que o atendente sabe e como deve falar. Vai inteiro no prompt. */
    instrucoes: string;
    /** Respostas de IA por dia, somando todos os contatos. Protege o crédito. */
    limiteDiario: number;
  };
}

export const WHATSAPP_AUTOMACAO_PADRAO: WhatsappAutomacao = {
  donoNumero: "",
  idioma: "pt_BR",
  avisosDono: { ativo: false, template: "aviso_dono", cadastro: true, pagamento: true, vencimento: true, atendimentoHumano: true },
  clientes: { ativo: false, boasVindas: "", pagamento: "", vencimento: "" },
  atendente: {
    ativo: false,
    instrucoes:
      "O PostMulti IA é uma plataforma para criar conteúdo com IA e publicar em várias redes sociais (Instagram, Facebook, TikTok, LinkedIn, YouTube, X e Pinterest) de um lugar só, com agenda, vídeos e artigos. Os planos e preços estão na página de planos do site.",
    limiteDiario: 100,
  },
};

const MAX_INSTRUCOES = 6000;
// Nome de modelo na Meta: minúsculas, números e sublinhado. "Aviso Dono" vira "aviso_dono".
const nomeDeModelo = (valor: unknown) => String(valor ?? "").trim().toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "").slice(0, 512);

/** Valida e completa o que veio da tela. Número inválido é erro — calado, o aviso sumiria. */
export function validarAutomacao(entrada: unknown, normalizarNumero: (n: string) => string): WhatsappAutomacao {
  const d = (entrada && typeof entrada === "object" ? entrada : {}) as Partial<WhatsappAutomacao>;
  const p = WHATSAPP_AUTOMACAO_PADRAO;
  const bool = (v: unknown, padrao: boolean) => (typeof v === "boolean" ? v : padrao);
  const bruto = String(d.donoNumero ?? "").trim();
  const avisos = { ...p.avisosDono, ...(d.avisosDono || {}) };
  const clientes = { ...p.clientes, ...(d.clientes || {}) };
  const atendente = { ...p.atendente, ...(d.atendente || {}) };
  const config: WhatsappAutomacao = {
    donoNumero: bruto ? normalizarNumero(bruto) : "",
    idioma: String(d.idioma || p.idioma).trim().replace(/[^A-Za-z_]/g, "").slice(0, 10) || p.idioma,
    avisosDono: {
      ativo: bool(avisos.ativo, false),
      template: nomeDeModelo(avisos.template),
      cadastro: bool(avisos.cadastro, true),
      pagamento: bool(avisos.pagamento, true),
      vencimento: bool(avisos.vencimento, true),
      atendimentoHumano: bool(avisos.atendimentoHumano, true),
    },
    clientes: {
      ativo: bool(clientes.ativo, false),
      boasVindas: nomeDeModelo(clientes.boasVindas),
      pagamento: nomeDeModelo(clientes.pagamento),
      vencimento: nomeDeModelo(clientes.vencimento),
    },
    atendente: {
      ativo: bool(atendente.ativo, false),
      instrucoes: String(atendente.instrucoes ?? "").trim().slice(0, MAX_INSTRUCOES),
      limiteDiario: Math.max(1, Math.min(2000, Math.round(Number(atendente.limiteDiario) || p.atendente.limiteDiario))),
    },
  };
  if (config.avisosDono.ativo && !config.donoNumero) throw new Error("Informe o número que recebe os avisos.");
  if (config.avisosDono.ativo && !config.avisosDono.template) throw new Error("Informe o nome do modelo de aviso aprovado na Meta.");
  return config;
}
