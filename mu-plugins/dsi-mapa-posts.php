<?php
/**
 * Plugin Name: DSI — Mapa do site: matérias por categoria
 * Description: Shortcode [dsi_mapa_posts]. Lista todas as matérias publicadas em blocos que abrem e fecham (<details>), um por categoria. Os links ficam no HTML mesmo com o bloco fechado. O cache de página (LiteSpeed) guarda o resultado.
 */

defined( 'ABSPATH' ) || exit;

add_shortcode( 'dsi_mapa_posts', 'dsi_mapa_posts' );

function dsi_mapa_posts(): string {
	$posts = get_posts(
		array(
			'post_type'              => 'post',
			'post_status'            => 'publish',
			'has_password'           => false,
			'numberposts'            => -1,
			'orderby'                => 'title',
			'order'                  => 'ASC',
			'update_post_meta_cache' => true,
			'update_post_term_cache' => true,
		)
	);

	// Ordem alfabética sem contar acento nem o artigo inicial: "O Poderoso Chefão" fica no P.
	$chaves = array();
	foreach ( $posts as $post ) {
		$titulo               = strtolower( remove_accents( html_entity_decode( $post->post_title, ENT_QUOTES, 'UTF-8' ) ) );
		$chaves[ $post->ID ] = preg_replace( '/^(o|a|os|as|um|uma|the)\s+/', '', trim( $titulo ) );
	}
	usort(
		$posts,
		function ( $x, $y ) use ( $chaves ) {
			return strnatcmp( $chaves[ $x->ID ], $chaves[ $y->ID ] );
		}
	);

	$grupos = array();
	foreach ( $posts as $post ) {
		// Matéria marcada como noindex no Yoast fica de fora.
		if ( '1' === get_post_meta( $post->ID, '_yoast_wpseo_meta-robots-noindex', true ) ) {
			continue;
		}

		// Cada matéria entra uma vez só: na categoria principal do Yoast, ou na primeira.
		$categorias = get_the_category( $post->ID );
		$principal  = (int) get_post_meta( $post->ID, '_yoast_wpseo_primary_category', true );
		$categoria  = $categorias ? $categorias[0] : null;
		foreach ( $categorias as $c ) {
			if ( (int) $c->term_id === $principal ) {
				$categoria = $c;
				break;
			}
		}
		$nome = ( $categoria && 'uncategorized' !== $categoria->slug ) ? $categoria->name : 'Outros';

		$grupos[ $nome ][] = '<li><a href="' . esc_url( get_permalink( $post ) ) . '">' . esc_html( get_the_title( $post ) ) . '</a></li>';
	}

	// Maiores primeiro; "Outros" sempre no fim.
	uasort(
		$grupos,
		function ( $a, $b ) {
			return count( $b ) <=> count( $a );
		}
	);
	if ( isset( $grupos['Outros'] ) ) {
		$outros = $grupos['Outros'];
		unset( $grupos['Outros'] );
		$grupos['Outros'] = $outros;
	}

	$html = '<style>.dsi-mapa details{border-bottom:1px solid #d9d0bf}.dsi-mapa summary{cursor:pointer;min-height:44px;padding:10px 0;font-weight:700}</style>';
	foreach ( $grupos as $nome => $itens ) {
		$html .= '<details><summary>' . esc_html( $nome ) . ' (' . count( $itens ) . ')</summary><ul>' . implode( '', $itens ) . '</ul></details>';
	}

	return $html;
}
