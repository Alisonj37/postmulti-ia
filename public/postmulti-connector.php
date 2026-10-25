<?php
/**
 * Plugin Name: PostMulti IA Connector
 * Description: Libera, para a REST API do WordPress, o que o PostMulti IA precisa para gestão completa e clonagem integral do site: campos de SEO do Rank Math/Yoast ( em posts e páginas ), robots.txt, ads.txt, códigos Google AdSense (<head> e <footer>), opções gerais do Rank Math, IndexNow, leitura/gravação de opções de plugin, llms.txt, arquivos do tema ativo (com checagem de sintaxe PHP antes de gravar) e endpoint de Clone/Restauração Completa para qualquer hospedagem compartilhada.
 * Version: 1.6.0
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

// Nota para quem mexer neste arquivo: uma cópia dele fica em public/postmulti-connector.php
// para o usuário baixar direto do site (link em Configurações → Integração MCP). As duas
// precisam ficar idênticas — depois de editar aqui, copie de novo para public/.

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
		foreach ( array( 'post', 'page' ) as $post_type ) {
			foreach ( $campos as $campo ) {
				register_post_meta(
					$post_type,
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
	'new_admin_email', 'adminhash', 'users_can_register', 'default_role',
	'user_roles', 'wp_user_roles', 'template', 'stylesheet',
	'current_theme', 'stylesheet_root', 'template_root', 'active_plugins',
	'active_sitewide_plugins', 'db_version', 'db_upgraded', 'initial_db_version',
	'permalink_structure', 'rewrite_rules', 'cron', 'uninstall_plugins',
	'allowedthemes', 'recently_activated', 'wplang', 'timezone_string',
	'sidebars_widgets', 'upload_path', 'upload_url_path', 'fileupload_url',
	'mailserver_url', 'mailserver_login', 'mailserver_pass', 'mailserver_port',
	'illegal_names', 'registration', 'html_type',
	'auth_key', 'auth_salt', 'logged_in_key', 'logged_in_salt',
	'nonce_key', 'nonce_salt', 'secret_key',
);

function postmulti_option_is_blocked( $name ) {
	global $postmulti_blocked_options;
	$name = strtolower( trim( (string) $name ) );
	if ( $name === '' || in_array( $name, $postmulti_blocked_options, true ) ) {
		return true;
	}
	// Options internas do WP (transients, caches) começam com "_" — não são
	// configuração de plugin, e mexer nelas não ajuda em nada.
	if ( strpos( $name, '_' ) === 0 ) {
		return true;
	}
	// Papéis de usuário do WP levam o prefixo da tabela (<prefix>user_roles):
	// alterar essa option daria escalonamento de privilégio imediato.
	if ( substr( $name, -11 ) === '_user_roles' ) {
		return true;
	}
	$sensitive_fragments = array(
		'secret', 'salt', 'private_key', 'api_key', 'access_token',
		'refresh_token', 'client_secret', 'password', 'passwd',
	);
	foreach ( $sensitive_fragments as $frag ) {
		if ( strpos( $name, $frag ) !== false ) {
			return true;
		}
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

// ---- 6. Arquivos do tema ativo (list_theme_files / get_theme_file /
// update_theme_file) — o núcleo do WordPress não tem endpoint REST nenhum
// para isto; o mais perto é o Editor de Arquivos de Tema do wp-admin
// (Aparência → Editor de Arquivos de Tema), que não é REST. Restrito a
// extensões de código/texto do tema (php, css, js, txt) e ao diretório do
// tema ATIVO — nunca lê/escreve fora dele, e nunca mexe em wp-config.php,
// .htaccess ou qualquer coisa fora de wp-content/themes.
//
// Exige a capacidade edit_themes (mais restrita que manage_options) —
// mesma exigida pelo editor nativo, porque um erro aqui pode derrubar o
// site inteiro.
const POSTMULTI_THEME_FILE_EXTENSIONS = array( 'php', 'css', 'js', 'txt', 'json', 'html' );

function postmulti_theme_file_path( $relative ) {
	$relative = ltrim( str_replace( '\\', '/', (string) $relative ), '/' );
	if ( $relative === '' || strpos( $relative, "\0" ) !== false || strpos( $relative, '..' ) !== false || validate_file( $relative ) !== 0 ) {
		return new WP_Error( 'postmulti_invalid_path', 'Caminho de arquivo inválido.', array( 'status' => 400 ) );
	}
	$ext = strtolower( pathinfo( $relative, PATHINFO_EXTENSION ) );
	if ( ! in_array( $ext, POSTMULTI_THEME_FILE_EXTENSIONS, true ) ) {
		return new WP_Error(
			'postmulti_invalid_extension',
			'Só é permitido ler/gravar arquivos ' . implode( ', ', POSTMULTI_THEME_FILE_EXTENSIONS ) . ' do tema.',
			array( 'status' => 400 )
		);
	}
	$theme      = wp_get_theme();
	$theme_root = realpath( $theme->get_stylesheet_directory() );
	if ( ! $theme_root ) {
		return new WP_Error( 'postmulti_theme_error', 'Diretório do tema ativo não encontrado.', array( 'status' => 500 ) );
	}
	$full = $theme_root . '/' . $relative;
	if ( is_link( $full ) ) {
		return new WP_Error( 'postmulti_invalid_path', 'Links simbólicos não são permitidos.', array( 'status' => 400 ) );
	}
	$real_full = realpath( $full );
	if ( $real_full !== false && strpos( $real_full, $theme_root . DIRECTORY_SEPARATOR ) !== 0 ) {
		return new WP_Error( 'postmulti_invalid_path', 'Caminho fora do diretório do tema ativo.', array( 'status' => 400 ) );
	}
	$real_parent = realpath( dirname( $full ) );
	if ( $real_parent !== false && $real_parent !== $theme_root && strpos( $real_parent, $theme_root . DIRECTORY_SEPARATOR ) !== 0 ) {
		return new WP_Error( 'postmulti_invalid_path', 'Diretório fora do tema ativo.', array( 'status' => 400 ) );
	}
	return array( $relative, $full );
}

function postmulti_safe_write_theme_file( $relative, $new_content ) {
	$resolved = postmulti_theme_file_path( $relative );
	if ( is_wp_error( $resolved ) ) {
		return $resolved;
	}
	list( $rel, $full ) = $resolved;
	$previous = file_exists( $full ) ? @file_get_contents( $full ) : '';
	if ( $previous === false ) {
		$previous = '';
	}

	$syntax_checked = false;
	$ext            = strtolower( pathinfo( $rel, PATHINFO_EXTENSION ) );
	if ( $ext === 'php' && function_exists( 'shell_exec' ) ) {
		$tmp = wp_tempnam( 'postmulti-theme-lint' );
		if ( $tmp ) {
			file_put_contents( $tmp, $new_content );
			$output = @shell_exec( 'php -l ' . escapeshellarg( $tmp ) . ' 2>&1' );
			@unlink( $tmp );
			if ( is_string( $output ) && $output !== '' ) {
				$syntax_checked = true;
				if ( strpos( $output, 'No syntax errors detected' ) === false ) {
					return new WP_Error(
						'postmulti_syntax_error',
						'O PHP enviado tem erro de sintaxe — nada foi gravado, para não derrubar o site. Saída do "php -l": ' . trim( $output ),
						array( 'status' => 400 )
					);
				}
			}
		}
	}

	$dir = dirname( $full );
	if ( ! is_dir( $dir ) && ! wp_mkdir_p( $dir ) ) {
		return new WP_Error( 'postmulti_write_error', 'Não consegui criar a pasta do arquivo.', array( 'status' => 500 ) );
	}
	$written = @file_put_contents( $full, $new_content, LOCK_EX );
	if ( $written === false ) {
		return new WP_Error(
			'postmulti_write_error',
			'Não consegui gravar o arquivo — confira a permissão de escrita da pasta do tema nesta hospedagem.',
			array( 'status' => 500 )
		);
	}

	return array(
		'path'             => $rel,
		'saved'            => true,
		'previous_content' => $previous,
		'syntax_checked'   => $syntax_checked,
	);
}

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'postmulti/v1',
			'/theme-files',
			array(
				'methods'             => 'GET',
				'permission_callback' => function () {
					return current_user_can( 'edit_themes' );
				},
				'callback'            => function ( WP_REST_Request $request ) {
					$theme = wp_get_theme();
					if ( $theme->errors() ) {
						return new WP_Error( 'postmulti_theme_error', $theme->errors()->get_error_message(), array( 'status' => 500 ) );
					}
					$types_param = (string) $request->get_param( 'types' );
					$types       = $types_param !== '' ? array_map( 'trim', explode( ',', $types_param ) ) : array( 'php', 'css', 'js' );

					$files  = $theme->get_files( $types, 3, false );
					$result = array();
					foreach ( $files as $relative => $absolute ) {
						$result[] = array(
							'path'     => $relative,
							'bytes'    => file_exists( $absolute ) ? filesize( $absolute ) : 0,
							'modified' => file_exists( $absolute ) ? gmdate( 'c', filemtime( $absolute ) ) : null,
						);
					}
					return $result;
				},
			)
		);

		register_rest_route(
			'postmulti/v1',
			'/theme-file',
			array(
				array(
					'methods'             => 'GET',
					'permission_callback' => function () {
						return current_user_can( 'edit_themes' );
					},
					'args'                => array(
						'path' => array( 'required' => true, 'type' => 'string' ),
					),
					'callback'            => function ( WP_REST_Request $request ) {
						$resolved = postmulti_theme_file_path( $request->get_param( 'path' ) );
						if ( is_wp_error( $resolved ) ) {
							return $resolved;
						}
						list( $relative, $full ) = $resolved;
						if ( ! file_exists( $full ) ) {
							return new WP_Error( 'postmulti_not_found', 'Arquivo não encontrado no tema ativo.', array( 'status' => 404 ) );
						}
						$content = file_get_contents( $full );
						if ( $content === false ) {
							return new WP_Error( 'postmulti_read_error', 'Não consegui ler o arquivo.', array( 'status' => 500 ) );
						}
						return array( 'path' => $relative, 'content' => $content );
					},
				),
				array(
					'methods'             => 'POST',
					'permission_callback' => function () {
						return current_user_can( 'edit_themes' );
					},
					'args'                => array(
						'path'    => array( 'required' => true, 'type' => 'string' ),
						'content' => array( 'required' => true, 'type' => 'string' ),
					),
					'callback'            => function ( WP_REST_Request $request ) {
						return postmulti_safe_write_theme_file(
							$request->get_param( 'path' ),
							(string) $request->get_param( 'content' )
						);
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


// ---- 9. llms.txt — resumo editorial para mecanismos de resposta e agentes.
// O arquivo é servido na raiz sem criar uma Página WordPress e pode ser
// atualizado pelo Content Studio. É texto puro; nenhuma marcação é executada.
const POSTMULTI_LLMS_OPTION = 'postmulti_llms_txt';

add_action(
	'template_redirect',
	function () {
		$path = trim( (string) parse_url( $_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH ), '/' );
		if ( $path === 'llms.txt' ) {
			$content = (string) get_option( POSTMULTI_LLMS_OPTION, '' );
			if ( $content === '' ) {
				status_header( 404 );
				$content = 'llms.txt ainda não configurado.';
			}
			header( 'Content-Type: text/plain; charset=utf-8' );
			header( 'X-Content-Type-Options: nosniff' );
			echo $content; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- resposta text/plain.
			exit;
		}
	},
	1
);

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'postmulti/v1',
			'/llms-txt',
			array(
				array(
					'methods'             => 'GET',
					'permission_callback' => function () {
						return current_user_can( 'manage_options' );
					},
					'callback'            => function () {
						return array( 'content' => (string) get_option( POSTMULTI_LLMS_OPTION, '' ) );
					},
				),
				array(
					'methods'             => 'POST',
					'permission_callback' => function () {
						return current_user_can( 'manage_options' );
					},
					'args'                => array(
						'content' => array( 'required' => true, 'type' => 'string' ),
					),
					'callback'            => function ( WP_REST_Request $request ) {
						$content = sanitize_textarea_field( (string) $request->get_param( 'content' ) );
						update_option( POSTMULTI_LLMS_OPTION, $content );
						return array( 'content' => $content, 'url' => home_url( '/llms.txt' ) );
					},
				),
			)
		);
	}
);

// ---- 10. Google AdSense, ads.txt e Códigos <head> / <footer> ----
// Preserva 100% da aprovação do Google AdSense, tags de verificação e scripts
// de monetização ao clonar ou restaurar o site em qualquer hospedagem compartilhada.
const POSTMULTI_ADS_TXT_OPTION     = 'postmulti_custom_ads_txt';
const POSTMULTI_HEAD_CODE_OPTION   = 'postmulti_custom_head_code';
const POSTMULTI_FOOTER_CODE_OPTION = 'postmulti_custom_footer_code';

function postmulti_read_ads_txt() {
	$custom = (string) get_option( POSTMULTI_ADS_TXT_OPTION, '' );
	if ( $custom !== '' ) {
		return $custom;
	}
	$physical = ABSPATH . 'ads.txt';
	if ( file_exists( $physical ) && is_readable( $physical ) ) {
		$content = @file_get_contents( $physical );
		if ( is_string( $content ) && trim( $content ) !== '' ) {
			return $content;
		}
	}
	$ads_txt_plugin_post = get_posts(
		array(
			'post_type'      => 'ads_txt',
			'posts_per_page' => 1,
			'post_status'    => 'any',
		)
	);
	if ( ! empty( $ads_txt_plugin_post ) && isset( $ads_txt_plugin_post[0]->post_content ) ) {
		return (string) $ads_txt_plugin_post[0]->post_content;
	}
	return '';
}

function postmulti_write_ads_txt( $content ) {
	$content = trim( (string) $content );
	update_option( POSTMULTI_ADS_TXT_OPTION, $content );
	$physical = ABSPATH . 'ads.txt';
	if ( $content !== '' && ( is_writable( ABSPATH ) || ( file_exists( $physical ) && is_writable( $physical ) ) ) ) {
		@file_put_contents( $physical, $content . "\n", LOCK_EX );
	}
}

add_action(
	'template_redirect',
	function () {
		$path = trim( (string) parse_url( $_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH ), '/' );
		if ( $path === 'ads.txt' ) {
			$content = postmulti_read_ads_txt();
			if ( $content !== '' ) {
				header( 'Content-Type: text/plain; charset=utf-8' );
				header( 'X-Content-Type-Options: nosniff' );
				echo $content; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- ads.txt text/plain
				exit;
			}
		}
	},
	1
);

add_action(
	'wp_head',
	function () {
		$head_code = (string) get_option( POSTMULTI_HEAD_CODE_OPTION, '' );
		if ( trim( $head_code ) !== '' ) {
			echo "\n<!-- PostMulti IA: Preserved Head / AdSense Code -->\n" . $head_code . "\n<!-- /PostMulti IA -->\n"; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		}
	},
	1
);

add_action(
	'wp_footer',
	function () {
		$footer_code = (string) get_option( POSTMULTI_FOOTER_CODE_OPTION, '' );
		if ( trim( $footer_code ) !== '' ) {
			echo "\n<!-- PostMulti IA: Preserved Footer Code -->\n" . $footer_code . "\n<!-- /PostMulti IA -->\n"; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		}
	},
	99
);

// ---- 11. Clone & Restauração Completa do Site (/postmulti/v1/site-clone) ----
// Exporta e restaura configurações completas do WordPress, Tema Ativo + arquivos,
// Widgets, Menus, Opções de Plugins, Rank Math/Yoast, ads.txt e Códigos do Google AdSense.
function postmulti_collect_adsense_and_scripts() {
	$known_script_options = array(
		'ihaf_insert_header',
		'ihaf_insert_footer',
		'ihaf_insert_body',
		'wpcode_snippets',
		'wpcode_settings',
		'googlesitekit_adsense_settings',
		'googlesitekit_analytics-4_settings',
		'googlesitekit_tagmanager_settings',
		'adsense_id',
		'advanced-ads',
		'ad_inserter',
		'quads_settings',
		'header_footer_code_manager',
	);
	$captured_options = array();
	foreach ( $known_script_options as $opt_name ) {
		$val = get_option( $opt_name, null );
		if ( $val !== null && $val !== false && $val !== '' ) {
			$captured_options[ $opt_name ] = $val;
		}
	}

	// Também verifica todas as opções de widgets (widget_custom_html, widget_text, widget_block)
	$all_options      = wp_load_alloptions();
	$widget_instances = array();
	foreach ( $all_options as $opt_key => $opt_val ) {
		if ( strpos( $opt_key, 'widget_' ) === 0 ) {
			$widget_instances[ $opt_key ] = get_option( $opt_key );
		}
	}

	// Extrai todos os códigos ca-pub-XXXXXXXXXXXXXXX encontrados no tema, widgets ou options
	$publisher_ids = array();
	$scan_blobs    = array(
		postmulti_read_ads_txt(),
		(string) get_option( POSTMULTI_HEAD_CODE_OPTION, '' ),
		(string) get_option( POSTMULTI_FOOTER_CODE_OPTION, '' ),
		wp_json_encode( $captured_options ),
		wp_json_encode( $widget_instances ),
	);

	$theme = wp_get_theme();
	$theme_root = realpath( $theme->get_stylesheet_directory() );
	if ( $theme_root ) {
		foreach ( array( 'header.php', 'footer.php', 'functions.php' ) as $tfile ) {
			$tpath = $theme_root . '/' . $tfile;
			if ( file_exists( $tpath ) && is_readable( $tpath ) ) {
				$scan_blobs[] = (string) @file_get_contents( $tpath );
			}
		}
	}

	foreach ( $scan_blobs as $blob ) {
		if ( is_string( $blob ) && preg_match_all( '/(?:ca-)?pub-\d{10,20}/i', $blob, $matches ) ) {
			foreach ( $matches[0] as $raw_id ) {
				$normalized = strtolower( $raw_id );
				if ( strpos( $normalized, 'ca-' ) !== 0 ) {
					$normalized = 'ca-' . $normalized;
				}
				$publisher_ids[ $normalized ] = true;
			}
		}
	}

	return array(
		'ads_txt'           => postmulti_read_ads_txt(),
		'head_code'         => (string) get_option( POSTMULTI_HEAD_CODE_OPTION, '' ),
		'footer_code'       => (string) get_option( POSTMULTI_FOOTER_CODE_OPTION, '' ),
		'publisher_ids'     => array_keys( $publisher_ids ),
		'script_options'    => $captured_options,
		'sidebars_widgets'  => get_option( 'sidebars_widgets', array() ),
		'widget_instances'  => $widget_instances,
	);
}

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'postmulti/v1',
			'/site-clone',
			array(
				array(
					'methods'             => 'GET',
					'permission_callback' => function () {
						return current_user_can( 'manage_options' );
					},
					'callback'            => function () {
						$theme      = wp_get_theme();
						$stylesheet = (string) $theme->get_stylesheet();
						$template   = (string) $theme->get_template();

						$theme_files_data = array();
						if ( ! $theme->errors() ) {
							$files = $theme->get_files( array( 'php', 'css', 'js', 'txt', 'json', 'html' ), 3, false );
							foreach ( $files as $rel => $abs ) {
								if ( file_exists( $abs ) && is_readable( $abs ) && filesize( $abs ) <= 350000 ) {
									$content = @file_get_contents( $abs );
									if ( is_string( $content ) ) {
										$theme_files_data[ $rel ] = $content;
									}
								}
							}
						}

						if ( ! function_exists( 'get_plugins' ) ) {
							require_once ABSPATH . 'wp-admin/includes/plugin.php';
						}
						$all_plugins    = function_exists( 'get_plugins' ) ? get_plugins() : array();
						$active_plugins = (array) get_option( 'active_plugins', array() );
						$plugins_list   = array();
						foreach ( $all_plugins as $plugin_file => $plugin_meta ) {
							$slug_parts     = explode( '/', $plugin_file );
							$plugins_list[] = array(
								'plugin'      => $plugin_file,
								'slug'        => $slug_parts[0],
								'name'        => $plugin_meta['Name'] ?? $plugin_file,
								'version'     => $plugin_meta['Version'] ?? '',
								'status'      => in_array( $plugin_file, $active_plugins, true ) ? 'active' : 'inactive',
								'description' => $plugin_meta['Description'] ?? '',
							);
						}

						$front_page_id = (int) get_option( 'page_on_front', 0 );
						$posts_page_id = (int) get_option( 'page_for_posts', 0 );

						return array(
							'connector_version' => '1.6.0',
							'exported_at'       => gmdate( 'c' ),
							'site_meta'         => array(
								'blogname'            => (string) get_option( 'blogname', '' ),
								'blogdescription'     => (string) get_option( 'blogdescription', '' ),
								'timezone_string'     => (string) get_option( 'timezone_string', '' ),
								'wplang'              => (string) get_option( 'WPLANG', '' ),
								'permalink_structure' => (string) get_option( 'permalink_structure', '' ),
								'show_on_front'       => (string) get_option( 'show_on_front', 'posts' ),
								'page_on_front_slug'  => $front_page_id > 0 ? get_post_field( 'post_name', $front_page_id ) : '',
								'page_for_posts_slug' => $posts_page_id > 0 ? get_post_field( 'post_name', $posts_page_id ) : '',
							),
							'active_theme'      => array(
								'name'       => (string) $theme->get( 'Name' ),
								'version'    => (string) $theme->get( 'Version' ),
								'stylesheet' => $stylesheet,
								'template'   => $template,
								'theme_mods' => get_option( 'theme_mods_' . $stylesheet, array() ),
								'files'      => $theme_files_data,
							),
							'adsense_and_scripts' => postmulti_collect_adsense_and_scripts(),
							'seo_options'         => array(
								'robots_txt' => (string) get_option( POSTMULTI_ROBOTS_OPTION, '' ),
								'llms_txt'   => (string) get_option( POSTMULTI_LLMS_OPTION, '' ),
								'rank_math'  => array(
									'titles'  => get_option( 'rank-math-options-titles', array() ),
									'general' => get_option( 'rank-math-options-general', array() ),
									'sitemap' => get_option( 'rank-math-options-sitemap', array() ),
								),
								'yoast'      => array(
									'wpseo'        => get_option( 'wpseo', array() ),
									'wpseo_titles' => get_option( 'wpseo_titles', array() ),
									'wpseo_social' => get_option( 'wpseo_social', array() ),
								),
							),
							'plugins'           => $plugins_list,
						);
					},
				),
				array(
					'methods'             => 'POST',
					'permission_callback' => function () {
						return current_user_can( 'manage_options' );
					},
					'callback'            => function ( WP_REST_Request $request ) {
						$payload = $request->get_json_params();
						if ( ! is_array( $payload ) ) {
							return new WP_Error( 'postmulti_invalid_clone_payload', 'Payload JSON inválido.', array( 'status' => 400 ) );
						}

						$report = array(
							'site_meta_restored'   => false,
							'adsense_restored'     => false,
							'seo_options_restored' => false,
							'widgets_restored'     => false,
							'theme_mods_restored'  => false,
							'theme_files_saved'    => 0,
							'theme_files_skipped'  => array(),
						);

						// 1. Metadados básicos do site
						if ( isset( $payload['site_meta'] ) && is_array( $payload['site_meta'] ) ) {
							$sm = $payload['site_meta'];
							if ( ! empty( $sm['blogname'] ) ) {
								update_option( 'blogname', sanitize_text_field( (string) $sm['blogname'] ) );
							}
							if ( isset( $sm['blogdescription'] ) ) {
								update_option( 'blogdescription', sanitize_text_field( (string) $sm['blogdescription'] ) );
							}
							if ( ! empty( $sm['timezone_string'] ) ) {
								update_option( 'timezone_string', sanitize_text_field( (string) $sm['timezone_string'] ) );
							}
							if ( ! empty( $sm['permalink_structure'] ) ) {
								update_option( 'permalink_structure', sanitize_text_field( (string) $sm['permalink_structure'] ) );
								flush_rewrite_rules();
							}
							$report['site_meta_restored'] = true;
						}

						// 2. Google AdSense, ads.txt, Head/Footer scripts e Widgets
						if ( isset( $payload['adsense_and_scripts'] ) && is_array( $payload['adsense_and_scripts'] ) ) {
							$ads = $payload['adsense_and_scripts'];
							if ( isset( $ads['ads_txt'] ) && is_string( $ads['ads_txt'] ) && trim( $ads['ads_txt'] ) !== '' ) {
								postmulti_write_ads_txt( $ads['ads_txt'] );
							}
							if ( isset( $ads['head_code'] ) && is_string( $ads['head_code'] ) ) {
								update_option( POSTMULTI_HEAD_CODE_OPTION, $ads['head_code'] );
							}
							if ( isset( $ads['footer_code'] ) && is_string( $ads['footer_code'] ) ) {
								update_option( POSTMULTI_FOOTER_CODE_OPTION, $ads['footer_code'] );
							}
							if ( isset( $ads['script_options'] ) && is_array( $ads['script_options'] ) ) {
								foreach ( $ads['script_options'] as $opt_name => $opt_val ) {
									if ( ! postmulti_option_is_blocked( $opt_name ) ) {
										update_option( $opt_name, $opt_val );
									}
								}
							}
							if ( isset( $ads['widget_instances'] ) && is_array( $ads['widget_instances'] ) ) {
								foreach ( $ads['widget_instances'] as $w_key => $w_val ) {
									if ( strpos( (string) $w_key, 'widget_' ) === 0 ) {
										update_option( $w_key, $w_val );
									}
								}
							}
							if ( isset( $ads['sidebars_widgets'] ) && is_array( $ads['sidebars_widgets'] ) ) {
								update_option( 'sidebars_widgets', $ads['sidebars_widgets'] );
								$report['widgets_restored'] = true;
							}
							$report['adsense_restored'] = true;
						}

						// 3. Opções de SEO (robots.txt, llms.txt, Rank Math e Yoast)
						if ( isset( $payload['seo_options'] ) && is_array( $payload['seo_options'] ) ) {
							$seo = $payload['seo_options'];
							if ( isset( $seo['robots_txt'] ) && is_string( $seo['robots_txt'] ) && $seo['robots_txt'] !== '' ) {
								update_option( POSTMULTI_ROBOTS_OPTION, $seo['robots_txt'] );
							}
							if ( isset( $seo['llms_txt'] ) && is_string( $seo['llms_txt'] ) && $seo['llms_txt'] !== '' ) {
								update_option( POSTMULTI_LLMS_OPTION, $seo['llms_txt'] );
							}
							if ( isset( $seo['rank_math'] ) && is_array( $seo['rank_math'] ) ) {
								foreach ( array( 'titles', 'general', 'sitemap' ) as $rm_key ) {
									if ( ! empty( $seo['rank_math'][ $rm_key ] ) && is_array( $seo['rank_math'][ $rm_key ] ) ) {
										update_option( 'rank-math-options-' . $rm_key, $seo['rank_math'][ $rm_key ] );
									}
								}
							}
							if ( isset( $seo['yoast'] ) && is_array( $seo['yoast'] ) ) {
								foreach ( array( 'wpseo', 'wpseo_titles', 'wpseo_social' ) as $y_key ) {
									if ( ! empty( $seo['yoast'][ $y_key ] ) && is_array( $seo['yoast'][ $y_key ] ) ) {
										update_option( $y_key, $seo['yoast'][ $y_key ] );
									}
								}
							}
							$report['seo_options_restored'] = true;
						}

						// 4. Tema ativo (theme_mods e arquivos do tema com validação PHP)
						if ( isset( $payload['active_theme'] ) && is_array( $payload['active_theme'] ) && current_user_can( 'edit_themes' ) ) {
							$at           = $payload['active_theme'];
							$current_slug = (string) wp_get_theme()->get_stylesheet();
							if ( ! empty( $at['theme_mods'] ) && is_array( $at['theme_mods'] ) ) {
								update_option( 'theme_mods_' . $current_slug, $at['theme_mods'] );
								$report['theme_mods_restored'] = true;
							}
							$restore_files = ! empty( $payload['restore_theme_files'] );
							if ( $restore_files && ! empty( $at['files'] ) && is_array( $at['files'] ) ) {
								foreach ( $at['files'] as $rel_path => $file_content ) {
									if ( ! is_string( $file_content ) ) {
										continue;
									}
									$write_res = postmulti_safe_write_theme_file( $rel_path, $file_content );
									if ( is_wp_error( $write_res ) ) {
										$report['theme_files_skipped'][] = $rel_path . ': ' . $write_res->get_error_message();
									} else {
										$report['theme_files_saved']++;
									}
								}
							}
						}

						return $report;
					},
				),
			)
		);
	}
);
