<?php
/**
 * Plugin Name: PostMulti IA Connector
 * Description: Libera, para a REST API do WordPress, o que o PostMulti IA precisa para gestão completa do site: campos de SEO do Rank Math/Yoast, robots.txt, opções gerais do Rank Math (organização, logo, perfis sociais, sitemap de notícias), IndexNow (indexação instantânea no Bing/Yandex a cada publicação) e leitura/gravação genérica de opções de plugin (para configurar plugins além do Rank Math, ex.: WP-Optimize, Akismet). Sem isso instalado, o WordPress descarta esses campos silenciosamente e os recursos acima não funcionam pela API.
 * Version: 1.3.0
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

// ---- 3. Opções gerais do Rank Math (organização/pessoa, logo, perfis sociais
// sameAs) — usadas para o schema de identidade (Knowledge Graph) do site.
// Faz merge nas opções existentes (nunca apaga o que já está configurado) e
// devolve o array completo salvo, para conferência sem precisar abrir o painel.
// Restrito a essas duas option names do Rank Math — nenhuma outra opção do
// WordPress pode ser lida/gravada por aqui.
add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'postmulti/v1',
			'/rank-math-options',
			array(
				array(
					'methods'             => 'GET',
					'permission_callback' => function () {
						return current_user_can( 'manage_options' );
					},
					'callback'            => function () {
						return array(
							'titles'  => get_option( 'rank-math-options-titles', array() ),
							'general' => get_option( 'rank-math-options-general', array() ),
							'sitemap' => get_option( 'rank-math-options-sitemap', array() ),
						);
					},
				),
				array(
					'methods'             => 'POST',
					'permission_callback' => function () {
						return current_user_can( 'manage_options' );
					},
					'args'                => array(
						'titles'  => array( 'required' => false, 'type' => 'object' ),
						'general' => array( 'required' => false, 'type' => 'object' ),
						'sitemap' => array( 'required' => false, 'type' => 'object' ),
					),
					'callback'            => function ( WP_REST_Request $request ) {
						$result = array();

						$titles_patch = $request->get_param( 'titles' );
						if ( is_array( $titles_patch ) ) {
							$current          = get_option( 'rank-math-options-titles', array() );
							$merged           = array_merge( $current, $titles_patch );
							update_option( 'rank-math-options-titles', $merged );
							$result['titles'] = $merged;
						}

						$general_patch = $request->get_param( 'general' );
						if ( is_array( $general_patch ) ) {
							$current           = get_option( 'rank-math-options-general', array() );
							$merged            = array_merge( $current, $general_patch );
							update_option( 'rank-math-options-general', $merged );
							$result['general'] = $merged;
						}

						$sitemap_patch = $request->get_param( 'sitemap' );
						if ( is_array( $sitemap_patch ) ) {
							$current           = get_option( 'rank-math-options-sitemap', array() );
							$merged            = array_merge( $current, $sitemap_patch );
							update_option( 'rank-math-options-sitemap', $merged );
							$result['sitemap'] = $merged;
						}

						return $result;
					},
				),
			)
		);
	}
);

// ---- 4. IndexNow — protocolo aberto (Bing, Yandex, Seznam, Naver) que avisa
// o motor de busca no instante da publicação, em vez de esperar o rastreador
// passar sozinho. O Google não participa do IndexNow; para o Google, o que
// funciona é sitemap atualizado + Search Console (já cobertos pelo Site Kit).
//
// A chave é gerada uma vez e guardada como option. O protocolo exige que ela
// fique acessível em https://SEU-SITE/<chave>.txt — por isso o template_redirect
// abaixo intercepta essa URL específica e devolve a chave em texto puro, sem
// precisar criar página nem mexer no tema.
const POSTMULTI_INDEXNOW_KEY_OPTION = 'postmulti_indexnow_key';

function postmulti_indexnow_key() {
	$key = get_option( POSTMULTI_INDEXNOW_KEY_OPTION, '' );
	if ( $key === '' ) {
		$key = wp_generate_password( 32, false, false );
		update_option( POSTMULTI_INDEXNOW_KEY_OPTION, $key );
	}
	return $key;
}

add_action(
	'template_redirect',
	function () {
		$key = postmulti_indexnow_key();
		$path = trim( (string) parse_url( $_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH ), '/' );
		if ( $path === "{$key}.txt" ) {
			header( 'Content-Type: text/plain; charset=utf-8' );
			echo esc_html( $key );
			exit;
		}
	},
	1
);

// ---- 5. Opções genéricas de plugin (wp_options) — para configurar qualquer
// plugin que guarde as configurações como uma option do WordPress (é o caso
// da maioria: WP-Optimize, Akismet, Wordfence, WP Super Cache etc.), sem
// precisar escrever uma rota nova pra cada plugin, do jeito que foi feito
// pro Rank Math no bloco 3 acima.
//
// Restrito por uma lista de bloqueio: nomes de option do NÚCLEO do
// WordPress (endereço do site, tema ativo, plugins ativos, permalinks,
// cron, banco de dados) nunca podem ser lidos/gravados por aqui, porque um
// valor errado nesses quebra o site inteiro ou tira o dono do ar. Qualquer
// outra option — inclusive as de plugin ainda não previstas — é liberada.
$postmulti_blocked_options = array(
	'siteurl', 'home', 'blogname', 'blogdescription', 'admin_email',
	'users_can_register', 'default_role', 'template', 'stylesheet',
	'current_theme', 'stylesheet_root', 'template_root', 'active_plugins',
	'db_version', 'db_upgraded', 'initial_db_version', 'permalink_structure',
	'rewrite_rules', 'cron', 'uninstall_plugins', 'allowedthemes',
	'recently_activated', 'WPLANG', 'timezone_string', 'sidebars_widgets',
	'auth_key', 'auth_salt', 'logged_in_key', 'logged_in_salt',
	'nonce_key', 'nonce_salt', 'secret_key',
);

function postmulti_option_is_blocked( $name ) {
	global $postmulti_blocked_options;
	$name = strtolower( (string) $name );
	if ( in_array( $name, $postmulti_blocked_options, true ) ) {
		return true;
	}
	// Options internas do WP (transients, caches) começam com "_" — não são
	// configuração de plugin, e mexer nelas não ajuda em nada.
	if ( strpos( $name, '_' ) === 0 ) {
		return true;
	}
	if ( strpos( $name, 'secret' ) !== false || strpos( $name, 'salt' ) !== false ) {
		return true;
	}
	return false;
}

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'postmulti/v1',
			'/plugin-options',
			array(
				array(
					'methods'             => 'GET',
					'permission_callback' => function () {
						return current_user_can( 'manage_options' );
					},
					'args'                => array(
						'names' => array( 'required' => true, 'type' => 'string' ),
					),
					'callback'            => function ( WP_REST_Request $request ) {
						$names  = array_filter( array_map( 'trim', explode( ',', (string) $request->get_param( 'names' ) ) ) );
						$result = array();
						foreach ( $names as $name ) {
							if ( postmulti_option_is_blocked( $name ) ) {
								$result[ $name ] = array( 'blocked' => true );
								continue;
							}
							$exists          = array_key_exists( $name, wp_load_alloptions() ) || get_option( $name, '__postmulti_missing__' ) !== '__postmulti_missing__';
							$result[ $name ] = array(
								'exists' => $exists,
								'value'  => $exists ? get_option( $name ) : null,
							);
						}
						return $result;
					},
				),
				array(
					'methods'             => 'POST',
					'permission_callback' => function () {
						return current_user_can( 'manage_options' );
					},
					'args'                => array(
						'options' => array( 'required' => true, 'type' => 'object' ),
						'merge'   => array( 'required' => false, 'type' => 'boolean', 'default' => true ),
					),
					'callback'            => function ( WP_REST_Request $request ) {
						$options = $request->get_param( 'options' );
						$merge   = (bool) $request->get_param( 'merge' );
						if ( ! is_array( $options ) ) {
							return new WP_Error( 'postmulti_invalid_options', 'Campo "options" precisa ser um objeto { nome: valor }.', array( 'status' => 400 ) );
						}
						$result = array();
						foreach ( $options as $name => $value ) {
							if ( postmulti_option_is_blocked( $name ) ) {
								$result[ $name ] = array( 'blocked' => true, 'saved' => false );
								continue;
							}
							$final = $value;
							if ( $merge && is_array( $value ) ) {
								$current = get_option( $name, array() );
								if ( is_array( $current ) ) {
									$final = array_merge( $current, $value );
								}
							}
							update_option( $name, $final );
							$result[ $name ] = array( 'saved' => true, 'value' => get_option( $name ) );
						}
						return $result;
					},
				),
			)
		);
	}
);

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'postmulti/v1',
			'/indexnow-key',
			array(
				'methods'             => 'GET',
				'permission_callback' => function () {
					return current_user_can( 'manage_options' );
				},
				'callback'            => function () {
					return array(
						'key'          => postmulti_indexnow_key(),
						'key_location' => home_url( postmulti_indexnow_key() . '.txt' ),
						'host'         => wp_parse_url( home_url(), PHP_URL_HOST ),
					);
				},
			)
		);
	}
);
