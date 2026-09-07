// A casca comum das telas: cabeçalho, carregando e erro.
//
// POR QUE ISTO É UMA ENTREGA, E NÃO ARRUMAÇÃO:
//
// As 32 telas cresceram uma a uma, e cada uma resolveu o próprio cabeçalho: o
// título ora é `text-2xl`, ora `text-2xl sm:text-3xl`; o ícone ora tem 24px,
// ora 28; algumas têm subtítulo, outras não; o espaçamento até o conteúdo muda
// de tela para tela.
//
// Nenhuma dessas diferenças é uma decisão — são acidentes de terem sido
// escritas em dias diferentes. E é exatamente isso que o olho lê como "amador"
// antes de ler qualquer funcionalidade: não é a falta de um recurso, é o
// produto não parecer uma coisa só.
//
// O objetivo aqui não é um design novo. É UM padrão, aplicado igual — que é o
// que separa um aplicativo de uma coleção de telas.

import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface CabecalhoProps {
  titulo: string;
  /** Uma frase dizendo para que serve a tela. Vale a pena em toda tela. */
  subtitulo?: string;
  Icone?: LucideIcon;
  /** Botões da tela: ficam à direita no desktop, embaixo no celular. */
  acoes?: ReactNode;
}

/**
 * O cabeçalho de uma tela.
 *
 * O tamanho do título cresce no desktop e o ícone NÃO — um ícone que cresce
 * junto some do lado do texto e vira ruído; parado, ele funciona como marca da
 * tela em qualquer largura.
 */
export function CabecalhoDaPagina({ titulo, subtitulo, Icone, acoes }: CabecalhoProps) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground sm:text-3xl">
          {Icone && <Icone className="h-6 w-6 shrink-0 text-primary" />}
          <span className="truncate">{titulo}</span>
        </h1>
        {subtitulo && <p className="mt-1 text-sm text-muted-foreground">{subtitulo}</p>}
      </div>
      {/* shrink-0 para os botões não serem espremidos por um título comprido —
          foi assim que o cabeçalho quebrou no celular antes. */}
      {acoes && <div className="flex shrink-0 flex-wrap gap-2">{acoes}</div>}
    </div>
  );
}

/**
 * Carregando.
 *
 * Com um texto, e não só o giro: "carregando" e "travou" são visualmente
 * idênticos para quem espera, e a diferença entre os dois é o que decide se a
 * pessoa espera mais dez segundos ou recarrega a página.
 */
export function EstadoDeCarregando({ texto }: { texto?: string }) {
  return (
    <div
      className="flex min-h-56 flex-col items-center justify-center gap-3 py-12"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      {texto && <p className="text-sm text-muted-foreground">{texto}</p>}
    </div>
  );
}

interface ErroProps {
  titulo: string;
  /** O que deu errado, na linguagem de quem lê. */
  detalhe?: string;
  aoTentarDeNovo?: () => void;
  rotuloTentarDeNovo?: string;
}

/**
 * Erro.
 *
 * Com botão de tentar de novo SEMPRE que houver como: a maior parte das falhas
 * aqui é rede, e recarregar a página inteira para refazer uma chamada é o que
 * ensina a pessoa a desconfiar do aplicativo.
 *
 * `role="alert"` porque isto interrompe o que a pessoa ia fazer — é uma das
 * poucas coisas na tela que merecem ser anunciadas de imediato por um leitor
 * de tela.
 */
export function EstadoDeErro({ titulo, detalhe, aoTentarDeNovo, rotuloTentarDeNovo }: ErroProps) {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center gap-3 py-12 text-center" role="alert">
      <AlertTriangle className="h-7 w-7 text-amber-500" />
      <p className="font-semibold text-foreground">{titulo}</p>
      {detalhe && <p className="max-w-md text-sm text-muted-foreground">{detalhe}</p>}
      {aoTentarDeNovo && (
        <button
          type="button"
          onClick={aoTentarDeNovo}
          className="mt-1 inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] px-3 py-1.5 text-sm text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {rotuloTentarDeNovo}
        </button>
      )}
    </div>
  );
}
