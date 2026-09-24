// Markdown carregado só quando alguém precisa dele.
//
// O react-markdown (com micromark, mdast, unified, vfile…) é uma das maiores
// peças do pacote, e o chat flutuante do Max — que monta o Markdown — está em
// TODAS as telas do aplicativo. Importado direto, ele ia no pacote principal
// para todo mundo, inclusive para quem nunca abre o chat. Aqui ele só é
// baixado na primeira mensagem que precisa ser mostrada.
//
// Enquanto carrega, o texto aparece cru (com quebras de linha): a pessoa lê na
// hora, e a formatação chega em seguida.

import { lazy, Suspense } from "react";

const ReactMarkdown = lazy(() => import("react-markdown"));

export default function MarkdownSobDemanda({ children }: { children: string }) {
  return (
    <Suspense fallback={<span className="whitespace-pre-wrap">{children}</span>}>
      <ReactMarkdown>{children}</ReactMarkdown>
    </Suspense>
  );
}
