// O estado da conta de quem está usando o aplicativo agora.
//
// Fica separado do useAuth de propósito: o useAuth responde "entrou?", e este
// responde "pode usar?". São perguntas diferentes — quem está com o plano
// vencido ENTROU, e é justamente por isso que consegue ler o aviso e renovar.

import { useCallback, useEffect, useState } from "react";
import { lerMinhaConta, type EstadoDaMinhaConta } from "@/lib/contasClient";

export interface EstadoDaConta extends EstadoDaMinhaConta {
  carregando: boolean;
  /** Recarrega depois de entrar, cadastrar ou o dono liberar. */
  recarregar: () => Promise<void>;
}

const VAZIO: EstadoDaMinhaConta = { contas: false, conta: null, dono: false, veredito: null };

export function useConta(): EstadoDaConta {
  const [estado, setEstado] = useState<EstadoDaMinhaConta>(VAZIO);
  const [carregando, setCarregando] = useState(true);

  const recarregar = useCallback(async () => {
    const novo = await lerMinhaConta();
    setEstado(novo);
    setCarregando(false);
  }, []);

  useEffect(() => {
    recarregar();
  }, [recarregar]);

  return { ...estado, carregando, recarregar };
}

/**
 * Pode usar o aplicativo?
 *
 * Fora do regime de contas a resposta é sim — é a instalação de dono único, que
 * nunca teve plano. Enquanto carrega também é sim, senão a tela piscaria o
 * aviso de bloqueio a cada abertura antes de a resposta chegar.
 */
export function podeUsar(estado: EstadoDaConta): boolean {
  if (estado.carregando || !estado.contas) return true;
  return estado.veredito?.liberado !== false;
}

/**
 * Esta sessão precisa criar uma conta?
 *
 * O caso é o do DONO no dia em que o regime de contas é ligado: ele já está
 * dentro pela senha antiga (APP_PASSWORD), e essa sessão não pertence a conta
 * nenhuma. Sem isto, a tela de login o manda direto para o painel por já estar
 * autenticado — e ele nunca chega no "Criar conta", que é justamente o passo
 * que faz os dados antigos passarem a ser da conta dele.
 */
export function precisaCriarConta(estado: EstadoDaConta): boolean {
  return !estado.carregando && estado.contas && !estado.conta;
}
