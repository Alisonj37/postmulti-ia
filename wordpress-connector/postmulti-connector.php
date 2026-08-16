<?php
/**
 * Plugin Name: PostMulti IA Connector
 * Description: Libera, para a REST API do WordPress, o que o PostMulti IA precisa para gestão completa do site: campos de SEO do Rank Math/Yoast (título, description, palavra-chave focal, URL canônica) e um endpoint de robots.txt. Sem isso instalado, o WordPress descarta esses campos silenciosamente e robots.txt não pode ser lido/gravado pela API.
 * Version: 1.0.0
 *
 * INSTALAÇÃO (2 minutos, sem precisar de FTP se seu host tiver Gerenciador de Arquivos):
 *   1. Copie este arquivo para wp-content/mu-plugins/postmulti-connector.php no site
 *      (crie a pasta "mu-plugins" dentro de wp-content se ela ainda não existir).
 *   2. Pronto — mu-plugins carregam sozinhos, não precisa "ativar" em Plugins.
 *
 * Requer um usuário Administrador com uma Application Password gerada em
 * Usuários → Perfil → Senhas de Aplicativo — é essa senha que o PostMulti IA
 * usa para autenticar todas as chamadas que passam por este conector.
 *
 * A parte de SEO (bloco 1) é a mesma coisa que create_article/publish_article
 * já pedem via rank_math_snippet quando faltam campos — instalar este arquivo
 * cobre os dois casos de uma vez.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// ---- 1. Libera os campos do Rank Math/Yoast para leitura/escrita via REST API ----
// (nenhum dos dois registra show_in_rest por padrão, então a REST API do
// WordPress descarta esses campos silenciosamente sem isso.)
add_action(
	'init',
	function () {
		$campos = array(
			'rank_math_title',
			'rank_math_description',
			'rank_math_focus_keyword',
			'rank_math_canonical_url',
			'_yoast_wpseo_title',
			'_yoast_wpseo_metadesc',
			'_yoast_wpseo_focuskw',
			'_yoast_wpseo_canonical',
		);
		foreach ( $campos as $campo ) {
			register_post_meta(
				'post',
				$campo,
				array(
					'type'          => 'string',
					'single'        => true,
					'show_in_rest'  => true,
					'auth_callback' => function () {
						return current_user_can( 'edit_posts' );
					},
				)
			);
		}
	}
);

// ---- 2. robots.txt custom via uma option do WP — sem depender de nenhum
// formato interno do Rank Math/Yoast, só do filtro nativo `robots_txt` do
// WordPress core, então funciona com ou sem plugin de SEO instalado.
const POSTMULTI_ROBOTS_OPTION = 'postmulti_custom_robots_txt';

add_filter(
	'robots_txt',
	function ( $output ) {
		$custom = get_option( POSTMULTI_ROBOTS_OPTION, '' );
		return $custom !== '' ? $custom : $output;
	},
	20 // depois de outros plugins de SEO que também mexem em robots_txt
);

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'postmulti/v1',
			'/robots-txt',
			array(
				array(
					'methods'             => 'GET',
					'permission_callback' => function () {
						return current_user_can( 'manage_options' );
					},
					'callback'            => function () {
						$custom = get_option( POSTMULTI_ROBOTS_OPTION, '' );
						return array(
							'content'   => $custom !== '' ? $custom : apply_filters( 'robots_txt', '', get_option( 'blog_public' ) ),
							'is_custom' => $custom !== '',
						);
					},
				),
				array(
					'methods'             => 'POST',
					'permission_callback' => function () {
						return current_user_can( 'manage_options' );
					},
					'args'                => array(
						'content' => array(
							'required' => true,
							'type'     => 'string',
						),
					),
					'callback'            => function ( WP_REST_Request $request ) {
						$content = (string) $request->get_param( 'content' );
						update_option( POSTMULTI_ROBOTS_OPTION, $content );
						return array( 'content' => $content );
					},
				),
			)
		);
	}
);
