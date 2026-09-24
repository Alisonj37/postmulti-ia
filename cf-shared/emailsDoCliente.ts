// O que o cliente recebe por e-mail.
//
// ──────────────────────── POR QUE SÓ DOIS E-MAILS ────────────────────────
//
// O de COMPRA CONFIRMADA existe porque pagar e não receber nada é a hora em
// que o cliente duvida se deu certo — e quem duvida abre chamado ou pede
// estorno. O recibo é o que fecha a compra na cabeça dele.
//
// O de VENCIMENTO PRÓXIMO existe porque o acesso aqui vence sozinho, sem
// renovação automática no Mercado Pago. Sem aviso, o cliente descobre que
// venceu ao tentar usar — e a essa altura ele já parou de contar com o
// produto. É o único e-mail que traz dinheiro de volta.
//
// Nenhum outro: cada mensagem a mais é uma a mais para o cliente marcar como
// spam, e aí as duas que importam param de chegar.
//
// ───────────────────── POR QUE O HTML É POBRE DE PROPÓSITO ─────────────────────
//
// Cliente de e-mail não é navegador. Gmail corta <style> do topo, Outlook
// renderiza com motor do Word, e nada disso aceita flexbox nem grid. O que
// funciona em todos é o que está aqui: tabela nenhuma, estilo em atributo, uma
// coluna, largura máxima em pixel. Feio no código, certo na caixa de entrada.

import { type Mensagem } from "./email";

const CINZA = "#4a5662";
const ESCURO = "#111820";
const VERDE = "#0a6b5d";

/** Data como brasileiro lê. */
export function dataBR(segundos: number): string {
  return new Date(segundos * 1000).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  });
}

function moldura(conteudo: string, rodape: string): string {
  return `<div style="margin:0;padding:24px 12px;background:#f4f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #dde3e9;border-radius:6px;padding:28px 24px;">
    ${conteudo}
  </div>
  <p style="max-width:520px;margin:16px auto 0;color:#79848f;font-size:12px;line-height:1.5;text-align:center;">${rodape}</p>
</div>`;
}

function botao(url: string, texto: string): string {
  return `<a href="${url}" style="display:inline-block;background:${VERDE};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:11px 22px;border-radius:4px;">${texto}</a>`;
}

export interface DadosDaCompra {
  nome: string;
  plano: string;
  ciclo: string;
  dias: number;
  expiraEm: number;
  appUrl: string;
}

/**
 * O recibo.
 *
 * Diz o que foi comprado, por quanto tempo, e ATÉ QUANDO vale — essa última é a
 * informação que o cliente volta para procurar, e não tê-la aqui é o que gera
 * a pergunta "quando vence?" no suporte.
 */
export function emailDeCompraConfirmada(dados: DadosDaCompra): Mensagem {
  const ate = dataBR(dados.expiraEm);
  const periodo = dados.ciclo === "anual" ? "um ano" : "um mês";

  const html = moldura(
    `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:${ESCURO};">Pagamento confirmado</h1>
     <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${CINZA};">Olá, ${dados.nome}. Recebemos o seu pagamento e a sua conta já está liberada — não precisa esperar nada.</p>
     <p style="margin:0 0 6px;font-size:15px;line-height:1.6;color:${CINZA};">Plano <strong style="color:${ESCURO};">${dados.plano}</strong>, ${periodo} de acesso.</p>
     <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:${CINZA};">Vale até <strong style="color:${ESCURO};">${ate}</strong>.</p>
     <p style="margin:0 0 20px;">${botao(dados.appUrl, "Abrir o PostMulti IA")}</p>
     <p style="margin:0;font-size:14px;line-height:1.6;color:${CINZA};">Se precisar de alguma coisa, é só responder este e-mail.</p>`,
    "PostMulti IA — você recebeu este e-mail porque comprou um plano.",
  );

  const texto = [
    `Olá, ${dados.nome}.`,
    ``,
    `Recebemos o seu pagamento e a sua conta já está liberada.`,
    ``,
    `Plano: ${dados.plano} (${periodo} de acesso)`,
    `Vale até: ${ate}`,
    ``,
    `Abra o PostMulti IA: ${dados.appUrl}`,
    ``,
    `Se precisar de alguma coisa, é só responder este e-mail.`,
  ].join("\n");

  return { para: "", assunto: `Pagamento confirmado — PostMulti IA ${dados.plano}`, html, texto };
}

export interface DadosDoVencimento {
  nome: string;
  diasRestantes: number;
  expiraEm: number;
  appUrl: string;
  /** A tela onde se renova. */
  urlDosPlanos: string;
}

/**
 * O aviso de que está para vencer.
 *
 * O assunto diz o prazo em número, porque é o que faz alguém abrir hoje em vez
 * de deixar para depois. E o texto não ameaça: quem está prestes a vencer é
 * cliente, não devedor.
 */
export function emailDeVencimentoProximo(dados: DadosDoVencimento): Mensagem {
  const ate = dataBR(dados.expiraEm);
  const prazo = dados.diasRestantes === 1 ? "amanhã" : `em ${dados.diasRestantes} dias`;

  const html = moldura(
    `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:${ESCURO};">Seu acesso vence ${prazo}</h1>
     <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${CINZA};">Olá, ${dados.nome}. O seu plano do PostMulti IA vale até <strong style="color:${ESCURO};">${ate}</strong>.</p>
     <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:${CINZA};">Renovando antes disso, os dias novos somam ao que ainda resta — você não perde o que já pagou.</p>
     <p style="margin:0 0 20px;">${botao(dados.urlDosPlanos, "Renovar agora")}</p>
     <p style="margin:0;font-size:14px;line-height:1.6;color:${CINZA};">Suas contas conectadas, agendamentos e acervo continuam guardados. Se deixar vencer e renovar depois, tudo volta como estava.</p>`,
    "PostMulti IA — você recebeu este e-mail porque tem um plano ativo.",
  );

  const texto = [
    `Olá, ${dados.nome}.`,
    ``,
    `O seu plano do PostMulti IA vence ${prazo}, em ${ate}.`,
    ``,
    `Renovando antes disso, os dias novos somam ao que ainda resta — você não perde o que já pagou.`,
    ``,
    `Renovar: ${dados.urlDosPlanos}`,
    ``,
    `Suas contas conectadas, agendamentos e acervo continuam guardados.`,
  ].join("\n");

  return { para: "", assunto: `Seu acesso ao PostMulti IA vence ${prazo}`, html, texto };
}

export interface DadosDaRedefinicao {
  nome: string;
  /** O link com o token. Vale uma vez. */
  link: string;
  minutos: number;
}

function escaparHtml(texto: string): string {
  return String(texto || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * O link de "esqueci minha senha".
 *
 * É o terceiro e-mail, e o único que o próprio cliente pede — não conta para o
 * limite de mensagens que o cabeçalho defende. Diz o prazo e diz o que fazer se
 * não foi ele quem pediu: nada. A senha só muda se alguém abrir o link.
 */
export function emailDeRedefinicaoDeSenha(dados: DadosDaRedefinicao): Mensagem {
  const nome = escaparHtml(dados.nome);
  const html = moldura(
    `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:${ESCURO};">Redefinir a senha</h1>
     <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${CINZA};">Olá, ${nome}. Recebemos um pedido para redefinir a senha da sua conta no PostMulti IA.</p>
     <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:${CINZA};">O link vale por <strong style="color:${ESCURO};">${dados.minutos} minutos</strong> e funciona uma vez só.</p>
     <p style="margin:0 0 20px;">${botao(escaparHtml(dados.link), "Criar nova senha")}</p>
     <p style="margin:0;font-size:14px;line-height:1.6;color:${CINZA};">Não foi você? Ignore este e-mail — a senha atual continua valendo.</p>`,
    "PostMulti IA — você recebeu este e-mail porque alguém pediu para redefinir a senha desta conta.",
  );

  const texto = [
    `Olá, ${dados.nome}.`,
    ``,
    `Recebemos um pedido para redefinir a senha da sua conta no PostMulti IA.`,
    `O link vale por ${dados.minutos} minutos e funciona uma vez só:`,
    ``,
    dados.link,
    ``,
    `Não foi você? Ignore este e-mail — a senha atual continua valendo.`,
  ].join("\n");

  return { para: "", assunto: "Redefinir a senha — PostMulti IA", html, texto };
}
