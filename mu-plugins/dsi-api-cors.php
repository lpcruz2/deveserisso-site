<?php
/**
 * Plugin Name: DSI — CORS fixo na API pública
 * Description: /wp-json/webmcp/v1/* e /wp-json/dsi/v1/* são dados públicos e somente leitura. O WordPress devolve Access-Control-Allow-Origin igual ao Origin da requisição, e o cache do LiteSpeed guarda a resposta com o Origin de quem chamou primeiro (ou sem cabeçalho, se foi uma chamada sem Origin) e a serve a todos. Origem diferente da guardada falha no navegador. Aqui o cabeçalho é fixo (*), então a resposta cacheada vale para qualquer origem.
 */

defined( 'ABSPATH' ) || exit;

add_filter( 'rest_pre_serve_request', 'dsi_apicors_fixa', 20, 4 );

function dsi_apicors_fixa( $servido, $resultado, $request ) {
	$rota = $request instanceof WP_REST_Request ? $request->get_route() : '';
	if ( strpos( $rota, '/webmcp/v1/' ) !== 0 && strpos( $rota, '/dsi/v1/' ) !== 0 ) {
		return $servido;
	}
	if ( headers_sent() ) {
		return $servido;
	}
	// '*' não combina com credenciais: remove o que o core colocou.
	header_remove( 'Access-Control-Allow-Credentials' );
	header( 'Access-Control-Allow-Origin: *', true );
	header( 'Access-Control-Allow-Methods: GET, POST, OPTIONS', true );
	header( 'Access-Control-Allow-Headers: Content-Type, Accept', true );
	return $servido;
}
