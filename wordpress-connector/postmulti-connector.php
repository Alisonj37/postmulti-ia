<?php
/**
 * Plugin Name: PostMulti IA Connector
 * Description: Libera, para a REST API do WordPress, o que o PostMulti IA precisa para gestão completa do site: campos de SEO do Rank Math/Yoast, robots.txt, opções gerais do Rank Math (organização, logo, perfis sociais, sitemap de notícias), IndexNow (indexação instantânea no Bing/Yandex a cada publicação), leitura/gravação genérica de opções de plugin (para configurar plugins além do Rank Math, ex.: WP-Optimize, Akismet) llms.txt e leitura/gravação de arquivos do tema ativo (functions.php, style.css etc., com checagem de sintaxe PHP antes de gravar). Sem isso instalado, o WordPress descarta esses campos silenciosamente e os recursos acima não funcionam pela API.
 * Version: 1.5.0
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
const POSTMULTI_THEME_FILE_EXTENSIONS = array( 'php', 'css', 'js', 'txt' );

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
						$resolved = postmulti_theme_file_path( $request->get_param( 'path' ) );
						if ( is_wp_error( $resolved ) ) {
							return $resolved;
						}
						list( $relative, $full ) = $resolved;
						$new_content = (string) $request->get_param( 'content' );

						$previous = file_exists( $full ) ? @file_get_contents( $full ) : '';
						if ( $previous === false ) {
							$previous = '';
						}

						// Checagem de sintaxe antes de gravar — só para PHP, e só quando
						// shell_exec estiver disponível (muita hospedagem gerenciada
						// desativa por segurança; nesse caso a gravação segue, mas o
						// retorno avisa que não foi possível checar).
						$syntax_checked = false;
						$ext = strtolower( pathinfo( $relative, PATHINFO_EXTENSION ) );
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
							'path'             => $relative,
							'saved'            => true,
							'previous_content' => $previous,
							'syntax_checked'   => $syntax_checked,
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
