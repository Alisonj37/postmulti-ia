// Os campos de SEO do artigo chegando ao plugin do site (Rank Math / Yoast).
//
// POR QUE ISTO EXISTE:
//
// O motor já gerava META_TITLE, META_DESCRIPTION e a palavra-chave — e jogava
// tudo fora. Só a descrição chegava ao WordPress, como `excerpt`, que NÃO é o
// campo que o Rank Math lê. Resultado: artigo publicado com os campos de SEO
// vazios no painel, e o Rank Math inventando título e descrição a partir do
// conteúdo.
//
// A ARMADILHA QUE PRECISA SER DITA EM VOZ ALTA:
//
// O Rank Math guarda esses dados em post meta (`rank_math_title`,
// `rank_math_description`, `rank_math_focus_keyword`, `rank_math_canonical_url`),
// e o WordPress IGNORA meta desconhecida vinda pela REST API. Meta só é
// gravável por REST quando foi registrada com `show_in_rest => true`, e o Rank
// Math não registra. Ou seja: mandar os campos não basta — o WordPress aceita a
// requisição, responde 201, e descarta a meta em silêncio.
//
// Por isso este módulo tem duas metades:
// 1. montar a meta (para os dois plugins, já que o campo certo depende de qual
//    está instalado);
// 2. CONFERIR, relendo o post, o que de fato foi gravado — e, quando nada
//    grudou, devolver o trecho de PHP que resolve. Um aviso com o conserto vale
//    mais do que uma falha silenciosa que ninguém descobre.

export interface SeoFields {
  metaTitle?: string;
  metaDescription?: string;
  focusKeyword?: string;
  canonicalUrl?: string;
}

/** Campos do Rank Math que aceitam escrita depois de registrados no REST. */
export const RANK_MATH_KEYS = {
  title: "rank_math_title",
  description: "rank_math_description",
  focusKeyword: "rank_math_focus_keyword",
  canonical: "rank_math_canonical_url",
} as const;

/** Equivalentes do Yoast, para quem usa o outro plugin. */
export const YOAST_KEYS = {
  title: "_yoast_wpseo_title",
  description: "_yoast_wpseo_metadesc",
  focusKeyword: "_yoast_wpseo_focuskw",
  canonical: "_yoast_wpseo_canonical",
} as const;

/**
 * Monta a meta para os dois plugins de uma vez.
 *
 * Mandar as duas famílias não é desperdício: o site tem um plugin ou outro, e
 * a meta que não pertence a nenhum plugin instalado simplesmente não é
 * registrada — ou seja, é descartada sem efeito colateral. Perguntar antes qual
 * plugin está ativo custaria uma requisição a mais em toda publicação.
 */
export function buildSeoMeta(fields: SeoFields): Record<string, string> {
  const meta: Record<string, string> = {};
  const put = (rank: string, yoast: string, value: string | undefined) => {
    const v = (value || "").trim();
    if (!v) return;
    meta[rank] = v;
    meta[yoast] = v;
  };

  put(RANK_MATH_KEYS.title, YOAST_KEYS.title, fields.metaTitle);
  put(RANK_MATH_KEYS.description, YOAST_KEYS.description, fields.metaDescription);
  put(RANK_MATH_KEYS.focusKeyword, YOAST_KEYS.focusKeyword, fields.focusKeyword);
  put(RANK_MATH_KEYS.canonical, YOAST_KEYS.canonical, fields.canonicalUrl);
  return meta;
}

/**
 * Compara o que foi enviado com o que o post devolveu.
 *
 * Só olha as chaves do Rank Math: cobrar as do Yoast num site com Rank Math
 * geraria um aviso falso a cada publicação.
 */
export function rankMathMetaMissing(sent: Record<string, string>, returned: unknown): string[] {
  const enviadas = Object.keys(sent).filter((k) => k.startsWith("rank_math_"));
  if (enviadas.length === 0) return [];

  const meta = (returned && typeof returned === "object" ? (returned as Record<string, unknown>) : {}) as Record<
    string,
    unknown
  >;
  return enviadas.filter((k) => {
    const value = meta[k];
    return value === undefined || value === null || String(value).trim() === "";
  });
}

/** O conserto, pronto para colar — sem isso o aviso seria só uma reclamação. */
export const REGISTER_META_SNIPPET = `<?php
/**
 * Plugin Name: Rank Math via REST (PostMulti IA)
 * Description: Libera os campos de SEO do Rank Math para escrita pela REST API.
 */
add_action( 'init', function () {
	$campos = array(
		'rank_math_title',
		'rank_math_description',
		'rank_math_focus_keyword',
		'rank_math_canonical_url',
	);
	foreach ( $campos as $campo ) {
		register_post_meta( 'post', $campo, array(
			'type'          => 'string',
			'single'        => true,
			'show_in_rest'  => true,
			'auth_callback' => function () { return current_user_can( 'edit_posts' ); },
		) );
	}
} );`;

export const REGISTER_META_HELP = [
  "O WordPress aceitou o artigo mas DESCARTOU os campos de SEO: meta só é gravável pela REST API depois de registrada com show_in_rest.",
  "Conserto de uma vez só: crie o arquivo wp-content/mu-plugins/rank-math-rest.php no seu site com o conteúdo indicado em rank_math_snippet e publique de novo.",
].join(" ");
