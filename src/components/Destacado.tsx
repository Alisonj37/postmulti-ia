// Negrito dentro de uma frase traduzida.
//
// O PROBLEMA QUE ISTO RESOLVE:
//
// As telas de conexão (Meta, YouTube, LinkedIn) são guias de configuração, e
// guia de configuração tem ênfase no meio da frase: "copie o **App ID** e a
// **Chave Secreta**". No JSX isso vira <strong> no meio do parágrafo.
//
// Traduzir um parágrafo assim dá três saídas, e duas são ruins:
//
//   1. quebrar em várias chaves, uma por pedaço entre os negritos — o tradutor
//      recebe fragmentos sem sujeito e sem verbo, e a ordem das palavras muda
//      entre idiomas, então os pedaços nem sempre encaixam na mesma sequência;
//   2. jogar o negrito fora — o guia perde a hierarquia justamente onde ela
//      serve para achar o campo certo na tela do Facebook;
//   3. deixar a ênfase DENTRO do texto traduzido, que é o que fazemos aqui.
//
// A terceira devolve ao tradutor a decisão de onde a ênfase cai, que é dele:
// a palavra que precisa de destaque em português não é a mesma em inglês.
//
// A marcação é `**assim**`, emprestada do Markdown por ser a que qualquer
// pessoa que já escreveu numa caixa de texto reconhece. Não é Markdown de
// verdade e não vira HTML: o texto vira <strong> e nada mais, então uma
// tradução não pode injetar marcação na página.

import { Fragment, type ReactNode } from "react";

/**
 * Quebra o texto em pedaços, transformando `**isto**` em <strong>isto</strong>.
 *
 * Asteriscos desemparelhados ficam como estão, literalmente — um texto com um
 * `**` solto tem que aparecer torto e não sumir da tela.
 */
function comDestaque(texto: string): ReactNode[] {
  const pedacos = texto.split("**");

  // Número par de pedaços = número ímpar de "**" = tem um solto. Nesse caso
  // não há como saber onde a ênfase abre e fecha, então não se adivinha:
  // devolve o texto como veio.
  if (pedacos.length % 2 === 0) return [texto];

  return pedacos.map((pedaco, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="text-foreground">
        {pedaco}
      </strong>
    ) : (
      <Fragment key={i}>{pedaco}</Fragment>
    ),
  );
}

/** O mesmo, pronto para usar no meio do JSX: <Destacado texto={t("...")} />. */
export function Destacado({ texto }: { texto: string }) {
  return <>{comDestaque(texto)}</>;
}
