import { createContext, useContext, type ReactNode } from "react";
import { useConta, type EstadoDaConta } from "@/hooks/useConta";

// A conta de quem está usando fica num contexto porque três lugares diferentes
// precisam dela — a trava das páginas, o menu do dono e a tela de bloqueio — e
// cada um perguntando ao servidor por conta própria daria três chamadas para
// responder a mesma coisa.

const ContaContext = createContext<EstadoDaConta>({
  contas: false,
  conta: null,
  dono: false,
  veredito: null,
  carregando: true,
  recarregar: async () => {},
});

export function ContaProvider({ children }: { children: ReactNode }) {
  const estado = useConta();
  return <ContaContext.Provider value={estado}>{children}</ContaContext.Provider>;
}

export function useContaContext() {
  return useContext(ContaContext);
}
