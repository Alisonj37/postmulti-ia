// A trava: conta que não está liberada não usa o aplicativo.
//
// POR QUE AQUI, E NÃO EM CADA ROTA:
//
// São cinquenta rotas. Se a trava fosse copiada em cada uma, a rota número
// cinquenta e um nasceria destravada — e ninguém perceberia, porque destravado
// é o estado que FUNCIONA. Uma trava que depende de alguém lembrar não é trava.
//
// Então ela mora num lugar por onde toda requisição de /api/ passa antes de
// chegar na rota.
//
// ========================= O QUE NÃO PODE SER BLOQUEADO =========================
//
// A pessoa bloqueada precisa conseguir entrar e LER O MOTIVO. Se a trava
// pegasse a rota que conta o motivo, a tela mostraria um erro seco e o suporte
// viraria adivinhação. Por isso a lista de rotas sempre abertas — e é uma lista
// curta e explícita, não um padrão de nome, para ninguém abrir uma porta por
// acidente ao criar uma rota com nome parecido.
//
// ========================= SEM SESSÃO, A TRAVA NÃO OPINA =========================
//
// Requisição sem sessão válida passa por aqui intocada, e cada rota decide o
// que fazer com ela — é o que já acontece hoje. A trava só age quando SABE de
// quem é a requisição e sabe que essa conta não pode. Do contrário, ela
// quebraria as rotas públicas (o webhook do Instagram, a checagem de saúde) sem
// ter nada a ver com plano nenhum.

import { contasHabilitadas, identificar, type AcessoEnv } from "./acesso";

/**
 * Rotas que continuam respondendo mesmo com a conta bloqueada.
 *
 * Cada uma está aqui porque a pessoa bloqueada PRECISA dela para sair do
 * bloqueio ou para entender o que houve.
 */
export const ROTAS_SEMPRE_ABERTAS = [
  "/api/auth-status", // a tela pergunta antes de existir sessão
  "/api/login", // entrada do dono
  "/api/cadastrar", // criar conta
  "/api/entrar", // entrar na conta
  "/api/esqueci-senha", // pedir o link de nova senha — quem pede não tem sessão
  "/api/redefinir-senha", // usar o link
  "/api/minha-conta", // ler o motivo do bloqueio, trocar a senha
  "/api/health", // saúde da instalação
  "/api/status", // idem
  "/api/whatsapp-contato", // o botão de falar com o dono — inclusive quem está bloqueado

  // Pagar é COMO SE SAI do bloqueio. Quem chega nestas rotas é, quase sempre,
  // exatamente quem está bloqueado: a conta venceu ou nunca foi liberada. Se a
  // trava pegasse aqui, a tela diria "seu plano venceu, renove" e o botão de
  // renovar responderia 403 — o cliente não teria como pagar e o dono perderia
  // a venda sem nunca saber que ela existiu.
  "/api/pagamento/criar",

  // Os dois avisos de pagamento. Eles chegam SEM sessão (quem chama é o
  // provedor), e a trava já deixa passar requisição sem sessão — mas estão
  // listados porque a regra "webhook não pode ser bloqueado" precisa estar
  // escrita, e não depender de um detalhe de outra função continuar como está.
  "/api/pagamento/mercadopago",
  "/api/pagamento/stripe",
  // O webhook do WhatsApp também chega sem sessão (quem chama é a Meta).
  "/api/whatsapp-webhook",
];

/** O painel do dono: o dono nunca é bloqueado, mas a rota também não pode ser. */
const PREFIXO_DO_DONO = "/api/admin/";

export function rotaSempreAberta(caminho: string): boolean {
  return ROTAS_SEMPRE_ABERTAS.includes(caminho) || caminho.startsWith(PREFIXO_DO_DONO);
}

export interface RespostaDeBloqueio {
  bloqueado: true;
  motivo: string;
  texto: string;
  /** Para a tela decidir se mostra "renove" ou "aguarde". */
  estado?: string;
}

/**
 * Devolve a resposta de bloqueio, ou `null` quando a requisição pode seguir.
 *
 * 403 e não 402: "Payment Required" descreveria só um dos casos, e cliente
 * HTTP nenhum trata 402 de um jeito útil. O corpo diz o motivo em português,
 * que é o que a tela vai mostrar.
 */
export async function bloquearSeNaoLiberado(request: Request, env: AcessoEnv, caminho: string): Promise<Response | null> {
  if (!contasHabilitadas(env)) return null;
  if (!caminho.startsWith("/api/")) return null;
  if (rotaSempreAberta(caminho)) return null;

  const identidade = await identificar(request, env);
  // Sem sessão, quem decide é a rota — ver o comentário do topo.
  if (!identidade) return null;
  if (identidade.veredito.liberado) return null;

  const corpo: RespostaDeBloqueio = {
    bloqueado: true,
    motivo: identidade.veredito.motivo,
    texto: identidade.veredito.texto,
    estado: identidade.conta?.estado,
  };
  return new Response(JSON.stringify({ error: corpo.texto, ...corpo }), {
    status: 403,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
