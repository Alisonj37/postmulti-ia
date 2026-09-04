// Sessão de verdade para os testes de rota.
//
// POR QUE ISTO PASSOU A SER NECESSÁRIO:
//
// Antes, `requireSession` devolvia `true` quando APP_PASSWORD não estava
// definida. Os testes se aproveitavam disso sem perceber: montavam a
// requisição sem autenticação nenhuma e a rota deixava passar. Isso testava um
// aplicativo que não existe mais — e, pior, teria continuado verde se alguém
// removesse a autenticação da rota por engano.
//
// Agora cada teste de rota protegida assina uma sessão real. O teste ficou mais
// fiel ao que roda em produção, e um endpoint que perca a proteção passa a
// falhar aqui.

import { signSession } from "../../../cf-shared/session";

/** A senha da instalação de teste. Não é segredo: só existe dentro da suíte. */
export const SENHA_DE_TESTE = "senha-da-instalacao-de-teste";

/** Env mínimo de uma instalação configurada, mais o que a rota pedir. */
export function envAutenticado<T extends Record<string, unknown>>(extra?: T) {
  return { APP_PASSWORD: SENHA_DE_TESTE, ...(extra || {}) };
}

/** Requisição já assinada, como a tela manda depois do login. */
export async function pedidoAutenticado(url: string, init: RequestInit = {}): Promise<Request> {
  const token = await signSession(SENHA_DE_TESTE, 3600);
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  return new Request(url, { ...init, headers });
}
