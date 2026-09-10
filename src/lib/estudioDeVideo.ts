// A ponte entre uma imagem pronta e o Estúdio de Vídeo.
//
// POR QUE ISTO EXISTE, E POR QUE NÃO É UMA TELA NOVA:
//
// O Robô de Criativos gera a imagem do anúncio; animá-la é trabalho do
// Estúdio de Vídeo, que já faz imagem→vídeo no modo "Com IA" e já tem
// modelo, duração, proporção e aviso de custo no lugar. Construir um segundo
// lugar para configurar vídeo dentro do Criativos seria manter dois códigos
// que fazem a mesma coisa, e é assim que um dos dois envelhece.
//
// Então a ligação é um caminho, não uma tela: o Criativos manda a imagem
// para o Estúdio pela URL, e o Estúdio a recebe no campo de referência.
//
// O NOME DO PARÂMETRO MORA AQUI porque quem escreve e quem lê são arquivos
// diferentes. Foi exatamente uma discordância assim — "/plans" escrito num
// lado e "/planos" declarado no outro — que mandou um cliente pagante para
// uma página de erro. Uma constante só, e um teste que confere as duas
// pontas, tiram isso do campo do "alguém lembra".

/** O Estúdio de Vídeo, já no modo que anima uma imagem. */
export const CAMINHO_DO_ESTUDIO_DE_VIDEO = "/video-studio";

/** O modo do Estúdio que aceita foto de referência. */
export const MODO_COM_IA = "ai";

/** Onde a imagem viaja na URL. */
export const PARAMETRO_DA_IMAGEM = "imagem";

/**
 * Só http(s) atravessa.
 *
 * A URL chega pela barra de endereços, então qualquer pessoa pode escrevê-la
 * — inclusive um link mandado por outra. Ela vai parar num <img> e numa
 * chamada PAGA à API de vídeo, então o filtro é o mesmo do logo do kit de
 * marca: esquema conhecido, ou não entra.
 */
export function imagemAceitavel(url: string | null): url is string {
  return !!url && /^https?:\/\//i.test(url.trim());
}

/** O endereço que abre o Estúdio já com esta imagem carregada. */
export function caminhoParaAnimar(imagemUrl: string): string {
  const busca = new URLSearchParams({
    mode: MODO_COM_IA,
    [PARAMETRO_DA_IMAGEM]: imagemUrl,
  });
  return `${CAMINHO_DO_ESTUDIO_DE_VIDEO}?${busca}`;
}
