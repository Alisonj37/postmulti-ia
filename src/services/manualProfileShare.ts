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
  /**
   * Arquivo original do dispositivo, quando a mídia veio dele. É OBRIGATÓRIO
   * usar este File para baixar/compartilhar, e NÃO a URL: no Criar Post, um
   * vídeo do aparelho chega como link `blob:` de prévia, que pode já estar
   * revogado (ou ser inacessível na aba nova) na hora do clique — o erro
   * "Não foi possível acessar seu arquivo" / ERR_UPLOAD_FILE_CHANGED que a
   * usuária viu. O File, em memória, não morre assim.
   */
  file?: File;
}

/**
 * Abre uma mídia local (File) numa aba nova, criando o link blob NA HORA
 * do clique — nunca guardando um blob antigo para abrir depois.
 */
export function openLocalMedia(file: File): void {
  if (typeof window === "undefined") return;
  const objectUrl = URL.createObjectURL(file);
  window.open(objectUrl, "_blank", "noopener,noreferrer");
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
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
 *
 * Por isso, abrir o Facebook SOZINHO nunca leva a mídia junto: o vídeo
 * só chega ao Facebook se estiver no dispositivo (baixado) ou se for
 * entregue pelo compartilhamento do sistema (ver `shareManualShareMedia`).
 * No Facebook, a própria pessoa escolhe o formato — Feed, Reels ou Story —
 * e anexa o arquivo baixado; nenhum link consegue escolher isso por ela.
 */
export function openFacebook(): void {
  if (typeof window === "undefined") return;
  window.open(FACEBOOK_URL, "_blank", "noopener,noreferrer");
}

/**
 * Nome de arquivo a partir da URL da mídia, para o download. URLs com
 * query string (Cloudinary e afins) não viram nome de arquivo.
 */
export function mediaFileName(url: string, type: "image" | "video", index: number): string {
  try {
    const path = new URL(url).pathname;
    const base = path.split("/").filter(Boolean).pop() ?? "";
    if (base && base.includes(".")) return base;
  } catch {
    // URL relativa ou blob: cai para o nome genérico abaixo.
  }
  return type === "video" ? `video-${index + 1}.mp4` : `midia-${index + 1}.jpg`;
}

async function fetchMediaBlob(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    // CORS ou rede: sem blob, não dá para baixar nem compartilhar o arquivo.
    return null;
  }
}

/**
 * Baixa a mídia para o dispositivo. É este passo que torna o Reels, o
 * Story e o Feed possíveis no perfil: o Facebook só anexa o que já está
 * na galeria/downloads do celular, e "abrir a mídia" numa aba só a exibe,
 * sem salvá-la.
 *
 * Devolve `true` quando o download foi disparado, `false` quando só
 * conseguiu abrir o link (aí a pessoa salva à mão, com toque longo no
 * vídeo/imagem, e depois anexa no Facebook).
 */
export async function downloadManualShareMedia(
  media: ManualShareMedia,
  index: number,
): Promise<boolean> {
  if (typeof document === "undefined") return false;
  // Arquivo local: baixa direto dele, sem fetch — fetch de um blob antigo
  // é justamente o que falhava e abria a página de erro.
  const blob = media.file ?? (await fetchMediaBlob(media.url));
  if (!blob) {
    // Só abre o link quando ele é remoto de verdade. Abrir um blob morto
    // numa aba nova só mostra a página "Não foi possível acessar seu arquivo".
    if (typeof window !== "undefined" && !media.url.startsWith("blob:")) {
      window.open(media.url, "_blank", "noopener,noreferrer");
    }
    return false;
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = media.file?.name || mediaFileName(media.url, media.type, index);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

/**
 * Entrega a mídia (e a legenda, quando houver) ao compartilhamento do
 * sistema do celular — a folha de compartilhamento onde aparece o app do
 * Facebook. Escolhendo o Facebook ali, o arquivo VAI junto para o
 * compositor, e é lá que a pessoa escolhe Feed, Reels ou Story.
 *
 * Devolve "shared" (a pessoa concluiu o envio), "cancelled" (fechou a
 * folha sem escolher nada), "unsupported" (o navegador/dispositivo não
 * compartilha arquivos — aí vale baixar a mídia e abrir o Facebook) ou
 * "failed" (o envio falhou; baixar continua sendo o caminho).
 */
export async function shareManualShareMedia(
  message: string,
  media: readonly ManualShareMedia[],
): Promise<"shared" | "cancelled" | "unsupported" | "failed"> {
  if (typeof navigator === "undefined" || !("share" in navigator)) return "unsupported";
  try {
    const files: File[] = [];
    for (let i = 0; i < media.length; i++) {
      const item = media[i];
      if (item.file) {
        files.push(item.file);
        continue;
      }
      const blob = await fetchMediaBlob(item.url);
      // Uma mídia que não baixa não pode cancelar as outras: compartilha
      // o que conseguiu, em vez de falhar tudo (era o comportamento
      // anterior, que mostrava só o erro).
      if (!blob) continue;
      files.push(new File([blob], mediaFileName(item.url, item.type, i), { type: blob.type }));
    }
    if (media.length > 0 && files.length === 0) return "failed";
    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[] }) => boolean;
    };
    if (files.length > 0 && nav.canShare && !nav.canShare({ files })) return "unsupported";
    await navigator.share({
      files: files.length > 0 ? files : undefined,
      text: message.trim() || undefined,
    });
    return "shared";
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
    return "failed";
  }
}
