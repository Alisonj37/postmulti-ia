// O desfazer/refazer ligado no React.
//
// A lógica de verdade mora em `src/lib/historico.ts`, sem React, porque é lá
// que estão as decisões que precisam de teste: agrupar a digitação, o teto da
// pilha, e quando o refazer morre. Aqui só há a amarração.
//
// A ASSINATURA É A DO `useState` DE PROPÓSITO: `definir` aceita valor ou
// função, igual a um setter comum. É o que permite trocar um `useState` por
// este hook sem tocar em nenhuma das treze chamadas que já mexiam no estado —
// e mexer em treze lugares seria a chance de esquecer um.

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  acaoDoTeclado,
  desfazer as desfazerPuro,
  ehAtalhoNosso,
  empilhar,
  iniciar,
  podeDesfazer,
  podeRefazer,
  refazer as refazerPuro,
  type Historico,
} from "@/lib/historico";

export interface EstadoComHistorico<T> {
  valor: T;
  definir: Dispatch<SetStateAction<T>>;
  /** Registra sem criar passo — para carregar dado de fora sem poluir o histórico. */
  substituir: (valor: T) => void;
  desfazer: () => void;
  refazer: () => void;
  podeDesfazer: boolean;
  podeRefazer: boolean;
}

export function useHistorico<T>(inicial: T, opcoes: { agrupavel?: boolean } = {}): EstadoComHistorico<T> {
  const [historico, setHistorico] = useState<Historico<T>>(() => iniciar(inicial));
  const agrupavel = opcoes.agrupavel ?? true;

  // O valor mais recente, para o `definir` funcional não depender do estado
  // capturado no render — é o mesmo motivo pelo qual `useState` aceita função.
  const presente = useRef(historico.presente);
  presente.current = historico.presente;

  // `agrupavel` num ref, e a lista de dependências VAZIA, para `definir` ter
  // identidade estável como a de um setter de `useState`. Isso importa porque
  // ele entra na lista de dependências de vários `useCallback` da tela: um
  // setter que muda de identidade recriaria todos eles a cada render.
  const agrupavelRef = useRef(agrupavel);
  agrupavelRef.current = agrupavel;

  const definir = useCallback<Dispatch<SetStateAction<T>>>((proximo) => {
    setHistorico((atual) => {
      const valor = typeof proximo === "function" ? (proximo as (anterior: T) => T)(atual.presente) : proximo;
      return empilhar(atual, valor, { agrupavel: agrupavelRef.current });
    });
  }, []);

  const substituir = useCallback((valor: T) => {
    setHistorico(() => iniciar(valor));
  }, []);

  const desfazer = useCallback(() => setHistorico(desfazerPuro), []);
  const refazer = useCallback(() => setHistorico(refazerPuro), []);

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, e no Mac com Cmd.
  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent) => {
      const acao = acaoDoTeclado(evento);
      if (!acao) return;
      // Dentro de um campo, o desfazer é do navegador — ver historico.ts.
      if (!ehAtalhoNosso(evento.target)) return;
      evento.preventDefault();
      setHistorico(acao === "desfazer" ? desfazerPuro : refazerPuro);
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, []);

  return useMemo(
    () => ({
      valor: historico.presente,
      definir,
      substituir,
      desfazer,
      refazer,
      podeDesfazer: podeDesfazer(historico),
      podeRefazer: podeRefazer(historico),
    }),
    [historico, definir, substituir, desfazer, refazer],
  );
}
