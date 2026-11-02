// Compartilhamento MANUAL no perfil pessoal do Facebook.
//
// POR QUE ISTO É MANUAL, E NÃO UMA CHAMADA À API:
//
// A API oficial da Meta publica em Páginas, não em perfis pessoais. A
// permissão antiga que permitia postar na linha do tempo (`publish_actions`)
// foi descontinuada em 2018 e não tem substituto. Trocar o `pageId` de uma
// Página pelo id do perfil não funcionaria: a Meta recusaria do mesmo jeito.
//
// Este módulo, portanto, NÃO chama a Graph API, NÃO usa token nenhum e NÃO
// automatiza o Facebook. Ele só prepara o que o usuário já escreveu no
// PostMulti IA (legenda + mídias) e abre o Facebook para a própria pessoa
// colar, anexar e publicar. Publicar no perfil continua sendo um ato do
// usuário — que é exatamente o que a Meta permite.

export const FACEBOOK_URL = "https://www.facebook.com/";

export interface ManualShareMedia {
  url: string;
  type: "image" | "video";
}

/**
 * Tem algo para compartilhar? Sem texto e sem mídia, o passo manual não
 * faz sentido — a tela mostra isso em vez de abrir o Facebook à toa.
 */
export function manualShareHasContent(
  message: string,
  media: readonly ManualShareMedia[],
): boolean {
  return message.trim().length > 0 || media.length > 0;
}

/**
 * Copia a legenda para a área de transferência.
 *
 * O caminho principal é a Clipboard API. Sem ela (navegador antigo ou
 * permissão negada), cai para o truque do textarea temporário. Devolve
 * `false` em vez de lançar: quem chama mostra o aviso de copiar à mão.
 */
export async function copyManualShareText(text: string): Promise<boolean> {
  const value = text.trim();
  if (!value) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Cai para o fallback abaixo.
  }
  try {
    if (typeof document === "undefined") return false;
    const area = document.createElement("textarea");
    area.value = value;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Abre o Facebook numa aba nova. Não preenche nada no compositor: a Meta
 * não permite pré-preencher a mensagem de um post no perfil por URL, e
 * fingir que permite seria prometer um passo que não existe.
 */
export function openFacebook(): void {
  if (typeof window === "undefined") return;
  window.open(FACEBOOK_URL, "_blank", "noopener,noreferrer");
}
