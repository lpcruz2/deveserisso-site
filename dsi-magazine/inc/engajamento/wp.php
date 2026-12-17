<?php
/**
 * Engajamento -- cola com o WordPress (2026-12-06). E a UNICA parte do modulo
 * que usa funcoes do WP; regras, esquema e repositorio (mesma pasta) sao PHP
 * puro.
 *
 * Aqui: conexao PDO preguicosa, criacao da tabela por versao, endpoint
 * POST /wp-json/dsi/v1/engajamento (recebe o lote do navegador por
 * sendBeacon) e o carregamento do script nas paginas do tema.
 *
 * Staging e producao dividem o MESMO banco: o prefixo sai do ABSPATH
 * (mesma regra do perfil de gosto), pra o teste no staging nao cair no
 * ranking de producao.
 */

require_once __DIR__ . '/repositorio.php';

function dsi_eng_prefixo(): string {
	if ( defined( 'DSI_ENG_PREFIXO' ) ) {
		return DSI_ENG_PREFIXO;
	}
	return strpos( str_replace( '\\', '/', ABSPATH ), '/staging/' ) !== false ? 'stg_eng_' : 'eng_';
}

function dsi_eng_repo(): DSI_Eng_Repositorio {
	static $repo = null;
	if ( $repo === null ) {
		$host  = DB_HOST;
		$extra = '';
		if ( strpos( $host, ':' ) !== false ) {
			[ $host, $resto ] = explode( ':', $host, 2 );
			$extra = ctype_digit( $resto ) ? ';port=' . $resto : ';unix_socket=' . $resto;
		}
		$pdo  = new PDO( 'mysql:host=' . $host . $extra . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASSWORD, [ PDO::ATTR_TIMEOUT => 5 ] );
		$repo = new DSI_Eng_Repositorio( $pdo, dsi_eng_prefixo() );
	}
	return $repo;
}

// Cria a tabela uma vez por versao de esquema. A opcao leva o prefixo no nome
// porque staging e producao dividem o wp_options. Depois de falha, espera 1 h.
add_action( 'init', function (): void {
	$opcao = 'dsi_eng_esquema_' . dsi_eng_prefixo();
	if ( get_option( $opcao ) === DSI_ENG_ESQUEMA_VERSAO ) {
		return;
	}
	if ( get_transient( $opcao . '_falhou' ) ) {
		return;
	}
	try {
		dsi_eng_repo()->criarEsquema( 'mysql' );
		update_option( $opcao, DSI_ENG_ESQUEMA_VERSAO, true );
	} catch ( Throwable $e ) {
		set_transient( $opcao . '_falhou', 1, HOUR_IN_SECONDS );
		error_log( '[dsi-eng] esquema: ' . $e->getMessage() );
	}
} );

// ------------------------------------------------------------------ endpoint

add_action( 'rest_api_init', function (): void {
	register_rest_route( 'dsi/v1', '/engajamento', [
		'methods'             => 'POST',
		'callback'            => 'dsi_eng_receber',
		'permission_callback' => '__return_true',
	] );
} );

/**
 * Teto de eventos por rede e por minuto (janela fixa). Separado do limitador
 * do Curador, que e apertado de proposito (10/min) e travaria uma pessoa
 * navegando. Guarda so o hash do IP, e so por 60 s.
 */
function dsi_eng_limite_excedido(): bool {
	$ip    = sanitize_text_field( wp_unslash( $_SERVER['HTTP_CF_CONNECTING_IP'] ?? $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0' ) );
	$chave = 'dsi_eng_rl_' . md5( $ip );
	$agora = time();
	$j     = get_transient( $chave );
	// Janela fixa: guarda [contagem, fim da janela] e regrava com o prazo que
	// sobra, pra a contagem nao renovar o tempo a cada chamada.
	if ( ! is_array( $j ) || ! isset( $j[0], $j[1] ) || $j[1] <= $agora ) {
		$j = [ 0, $agora + 60 ];
	}
	if ( $j[0] >= 120 ) {
		return true;
	}
	set_transient( $chave, [ $j[0] + 1, $j[1] ], max( 1, $j[1] - $agora ) );
	return false;
}

function dsi_eng_receber( WP_REST_Request $req ): WP_REST_Response {
	nocache_headers();

	// sendBeacon manda text/plain (pedido simples, sem preflight): le o corpo cru.
	$corpo = json_decode( (string) $req->get_body(), true );
	if ( ! is_array( $corpo ) ) {
		$corpo = $req->get_json_params();
	}
	$eventos = dsi_eng_validar_lote( $corpo );
	if ( ! $eventos ) {
		return new WP_REST_Response( null, 204 );
	}
	if ( dsi_eng_limite_excedido() ) {
		return new WP_REST_Response( null, 204 );
	}
	$ua  = (string) ( $_SERVER['HTTP_USER_AGENT'] ?? '' );
	$bot = dsi_eng_e_robo( $ua );
	try {
		dsi_eng_repo()->gravar( $eventos, $bot );
	} catch ( Throwable $e ) {
		error_log( '[dsi-eng] gravar: ' . $e->getMessage() );
	}
	return new WP_REST_Response( null, 204 );
}

// ------------------------------------------------------------------- front-end

add_action( 'wp_enqueue_scripts', function (): void {
	if ( is_admin() || is_feed() || is_preview() ) {
		return;
	}
	wp_enqueue_script(
		'dsi-engajamento',
		get_stylesheet_directory_uri() . '/assets/js/engajamento.js',
		[],
		'1.5.0', // 1.5.0: envio por fetch (TikTok)
		[ 'strategy' => 'defer', 'in_footer' => true ]
	);
	$cfg = [
		'url'  => esc_url_raw( rest_url( 'dsi/v1/engajamento' ) ),
		'post' => is_singular( 'post' ) ? (int) get_queried_object_id() : 0,
		// Titulo da pagina so em critica (um filme por pagina): vira o filme dos
		// botoes de plataforma que nao trazem o titulo no proprio link.
		'filme' => is_singular( 'post' ) ? wp_strip_all_tags( get_the_title( get_queried_object_id() ) ) : '',
	];
	wp_add_inline_script( 'dsi-engajamento', 'window.dsiEng=' . wp_json_encode( $cfg ) . ';', 'before' );
} );
