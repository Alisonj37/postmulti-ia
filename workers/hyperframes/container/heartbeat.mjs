// Sinal de vida do render.
//
// O PROBLEMA QUE ISTO RESOLVE:
//
// O percentual do render vem de `progressFromOutput`, que só entende as linhas
// "Capturing frame N/M" impressas pelo HyperFrames. Quando o binário sai da
// captura e entra na codificação, ele PARA de imprimi-las — e o aviso de
// progresso para junto, no último valor visto, por até os catorze minutos do
// prazo de render. A barra fica muda.
//
// De fora, um render saudável nessa fase é idêntico a um container morto: o
// mesmo percentual, parado, sem nada acontecendo. E um vertical de 60s leva
// mais de dez minutos — tempo de sobra para alguém concluir que quebrou e
// recomeçar do zero, ou para um diagnóstico apontar "travado" sem estar.
//
// A COMBINAÇÃO COM O ENDPOINT:
//
// `/jobs/:id/progress` preserva o percentual quando o campo `progress` não é
// número, e grava `updatedAt` de qualquer jeito. Por isso o batimento avisa
// SEM mandar `progress`: assim existe sinal de vida sem a barra mentir que
// andou. Quem lê o job passa a distinguir os dois casos pela idade do
// `updatedAt`, não pelo percentual.

export const HEARTBEAT_MS = 15_000;

/** "45s", "2min07" — o suficiente para ver que o número muda. */
export function decorridoLegivel(segundos) {
  const inteiro = Math.max(0, Math.round(Number(segundos) || 0));
  if (inteiro < 60) return `${inteiro}s`;
  return `${Math.floor(inteiro / 60)}min${String(inteiro % 60).padStart(2, "0")}`;
}

/**
 * Liga o batimento e devolve como falar com ele.
 *
 * `avisar` existe aqui, e não no chamador, porque o batimento precisa repetir
 * o ÚLTIMO texto de etapa — mantê-lo em dois lugares era garantia de um deles
 * ficar para trás.
 *
 * Os parâmetros de relógio e agendador existem para o teste: sem eles, provar
 * o comportamento exigiria esperar quinze segundos de verdade.
 */
export function criarBatimento(aoProgredir, opcoes = {}) {
  const intervaloMs = opcoes.intervaloMs ?? HEARTBEAT_MS;
  const relogio = opcoes.relogio ?? (() => Date.now());
  const agendar = opcoes.agendar ?? setInterval;
  const cancelar = opcoes.cancelar ?? clearInterval;

  const inicio = relogio();
  let textoDaEtapa = "preparando";

  const temporizador = agendar(() => {
    aoProgredir?.(`${textoDaEtapa} · ${decorridoLegivel((relogio() - inicio) / 1000)}`, "rendering");
  }, intervaloMs);
  // Um intervalo pendurado seguraria o processo vivo depois da resposta.
  temporizador?.unref?.();

  return {
    avisar(texto, status, progresso) {
      textoDaEtapa = texto;
      aoProgredir?.(texto, status, progresso);
    },
    parar() {
      cancelar(temporizador);
    },
  };
}
