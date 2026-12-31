<?php
/**
 * Plugin Name: DSI — Rótulo do botão de vídeo em português
 * Description: O WP YouTube Lyte escreve aria-label="Play video" no botão. Troca por "Reproduzir vídeo: <título>" pelo filtro do próprio plugin (WCAG 2.2, 3.1.2).
 */

defined( 'ABSPATH' ) || exit;

add_filter( 'lyte_match_postparse_template', 'dsi_lyte_rotulo', 10, 3 );

function dsi_lyte_rotulo( $html, $tipo = '', $dados = array() ) {
	$rotulo = 'Reproduzir vídeo';
	$titulo = is_array( $dados ) && ! empty( $dados['title'] ) ? wp_strip_all_tags( html_entity_decode( $dados['title'], ENT_QUOTES, 'UTF-8' ) ) : '';
	if ( '' !== $titulo ) {
		$rotulo .= ': ' . $titulo;
	}

	// Callback em vez de texto de troca: um título com "$" ou "\" não vira referência de regex.
	return preg_replace_callback(
		'/aria-label="Play video"/i',
		function () use ( $rotulo ) {
			return 'aria-label="' . esc_attr( $rotulo ) . '"';
		},
		$html
	);
}
