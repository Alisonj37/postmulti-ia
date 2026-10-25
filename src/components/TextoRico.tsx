import { Fragment } from "react";
import { Link } from "react-router-dom";

// Texto traduzido com ênfase, código e LINK dentro da frase.
//
// O Destacado resolve o negrito, e resolve bem. O FAQ precisa de mais duas
// coisas que ele não faz: nomes técnicos em <code> (`youtube.upload`) e links
// para outras páginas no meio da resposta ("explicado na Política de
// Privacidade").
//
// A alternativa seria quebrar a resposta em três chaves e costurar o JSX em
// volta — mas aí o tradutor recebe fragmentos sem sujeito, e a ordem das
// palavras muda entre idiomas: em português o link cai no fim da frase, em
// inglês costuma cair no meio. Deixando a marcação DENTRO do texto traduzido,
// quem traduz decide onde cada pedaço fica, que é a decisão dele.
//
// A marcação é a do Markdown porque é a que qualquer tradutor reconhece sem
// precisar aprender nada: **negrito**, `código`, [rótulo](/rota).
//
// Marcação malformada é devolvida como texto puro, igual ao Destacado: um
// asterisco solto vira um asterisco na tela, nunca HTML.

const PADRAO = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;

export function TextoRico({ texto }: { texto: string }) {
  const pedacos = texto.split(PADRAO).filter((p) => p !== "");

  return (
    <>
      {pedacos.map((pedaco, i) => {
        if (pedaco.startsWith("**") && pedaco.endsWith("**")) {
          return (
            <strong key={i} className="text-[var(--text-primary)]">
              {pedaco.slice(2, -2)}
            </strong>
          );
        }
        if (pedaco.startsWith("`") && pedaco.endsWith("`")) {
          return <code key={i}>{pedaco.slice(1, -1)}</code>;
        }
        const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(pedaco);
        if (link) {
          const [, rotulo, destinoBruto] = link;
          const destino = destinoBruto.trim();
          // Rota interna vai de <Link> para não recarregar a página inteira
          // (bloqueando URLs relativas a protocolo como "//evil.com" ou "/\evil.com");
          // endereço externo só aceita https://, http:// ou mailto:.
          if (destino.startsWith("/") && !destino.startsWith("//") && !destino.startsWith("/\\")) {
            return (
              <Link key={i} to={destino} className="text-[var(--accent-primary)] hover:underline">
                {rotulo}
              </Link>
            );
          }
          if (/^(?:https?:\/\/|mailto:)/i.test(destino)) {
            return (
              <a
                key={i}
                href={destino}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--accent-primary)] hover:underline"
              >
                {rotulo}
              </a>
            );
          }
          return <Fragment key={i}>{rotulo}</Fragment>;
        }
        return <Fragment key={i}>{pedaco}</Fragment>;
      })}
    </>
  );
}
