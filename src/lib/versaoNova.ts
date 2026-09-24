// Depois de cada deploy, os arquivos das páginas mudam de nome (o nome carrega
// um hash do conteúdo) e os antigos deixam de existir no servidor. Quem estava
// com o aplicativo aberto ainda tem a lista VELHA na memória: ao abrir outra
// página, o navegador pede um arquivo que não existe mais e a importação falha.
// Sem tratamento, isso vira tela branca.
//
// A saída é recarregar a página uma vez — o index.html novo traz a lista nova.
// "Uma vez" é a parte importante: se o arquivo sumiu por outro motivo (rede,
// servidor fora), recarregar em loop deixaria a pessoa presa numa tela piscando.

const CHAVE = "pmia_recarga_versao";
/** Dentro desta janela, uma segunda falha não recarrega de novo: mostra a tela de erro. */
const JANELA_MS = 60_000;

/** O erro é de arquivo de página que não existe mais (deploy novo)? */
export function ehErroDeVersaoVelha(erro: unknown): boolean {
  const texto = erro instanceof Error ? `${erro.name} ${erro.message}` : String(erro ?? "");
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Loading (CSS )?chunk .* failed/i.test(
    texto,
  );
}

/**
 * Recarrega a página, a não ser que já tenha recarregado por isto há pouco.
 * Devolve `true` quando recarregou.
 */
export function recarregarUmaVez(agora = Date.now(), recarregar = () => window.location.reload()): boolean {
  let ultima = 0;
  try {
    ultima = Number(sessionStorage.getItem(CHAVE)) || 0;
  } catch {
    // Armazenamento bloqueado: sem como lembrar, não arrisca o loop.
    return false;
  }
  if (agora - ultima < JANELA_MS) return false;
  try {
    sessionStorage.setItem(CHAVE, String(agora));
  } catch {
    return false;
  }
  recarregar();
  return true;
}
