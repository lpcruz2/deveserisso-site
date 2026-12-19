<?php
/**
 * Plugin Name: DSI — Campo "Onde assistir" no editor do post
 * Description: Caixa no editor com um link por serviço de streaming ("Serviço | https://..."). O conector MCP junta esses links às plataformas que o TMDB informa para o título. Serviço sem link continua só com o nome.
 * Como desligar: apagar este arquivo. Os links já gravados (meta _dsi_onde_assistir_links) ficam.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'add_meta_boxes', static function (): void {
	add_meta_box( 'dsi_onde_assistir', 'Onde assistir (links)', static function ( WP_Post $p ): void {
		wp_nonce_field( 'dsi_onde_assistir', 'dsi_onde_assistir_nonce' );
		echo '<p style="margin-top:0">Um serviço por linha: <code>Netflix | https://...</code>. O nome precisa ser o mesmo que aparece em "Onde assistir" do conector (Netflix, Amazon Prime Video, Globoplay, Disney Plus, HBO Max...). Sem link, o serviço aparece só com o nome.</p>';
		echo '<textarea name="dsi_onde_assistir_links" rows="5" style="width:100%;font-family:monospace">' . esc_textarea( (string) get_post_meta( $p->ID, '_dsi_onde_assistir_links', true ) ) . '</textarea>';
	}, 'post', 'normal', 'default' );
} );

add_action( 'save_post_post', static function ( int $id ): void {
	if ( ! isset( $_POST['dsi_onde_assistir_nonce'] ) || ! wp_verify_nonce( sanitize_text_field( wp_unslash( $_POST['dsi_onde_assistir_nonce'] ) ), 'dsi_onde_assistir' ) || ! current_user_can( 'edit_post', $id ) || wp_is_post_autosave( $id ) ) {
		return;
	}
	$linhas = [];
	foreach ( preg_split( '/\R/', (string) wp_unslash( $_POST['dsi_onde_assistir_links'] ?? '' ) ) as $l ) {
		$partes = array_map( 'trim', explode( '|', $l, 2 ) );
		$url    = esc_url_raw( $partes[1] ?? '', [ 'https' ] );
		if ( '' !== $partes[0] && '' !== $url ) {
			$linhas[] = sanitize_text_field( $partes[0] ) . ' | ' . $url;
		}
	}
	update_post_meta( $id, '_dsi_onde_assistir_links', implode( "\n", $linhas ) );
} );
