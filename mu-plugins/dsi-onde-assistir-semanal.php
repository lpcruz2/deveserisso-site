<?php
/**
 * Plugin Name: DSI — Onde assistir conferido toda semana
 * Description: Uma vez por semana confere no TMDB onde cada título com crítica passa no Brasil (assinatura, aluguel, compra, grátis) e grava em dsi_tmdb_enriquecimento (watch_br e watch_em). Só toca nos títulos conferidos há mais de 6 dias, em lotes de 60 a cada 2 minutos. Os conectores MCP e o agente leem dali, então não consultam o TMDB a cada pedido.
 * Como desligar: apagar este arquivo. Os dados já gravados ficam como estão.
 */

defined( 'ABSPATH' ) || exit;

const DSI_OA_LOTE = 60;

add_action( 'init', static function (): void {
	if ( ! wp_next_scheduled( 'dsi_onde_assistir_semanal' ) ) {
		wp_schedule_event( time() + 3600, 'weekly_dsi', 'dsi_onde_assistir_semanal' );
	}
} );

add_filter( 'cron_schedules', static function ( array $s ): array {
	$s['weekly_dsi'] = [ 'interval' => 7 * DAY_IN_SECONDS, 'display' => 'Uma vez por semana' ];
	return $s;
} );

add_action( 'dsi_onde_assistir_semanal', 'dsi_oa_lote' );
add_action( 'dsi_onde_assistir_lote', 'dsi_oa_lote' );

function dsi_oa_lote(): void {
	global $wpdb;
	if ( ! defined( 'FILMBOX_TMDB_KEY' ) || ! FILMBOX_TMDB_KEY ) {
		return;
	}
	$t      = $wpdb->prefix . 'dsi_tmdb_enriquecimento';
	$limite = gmdate( 'Y-m-d H:i:s', time() - 6 * DAY_IN_SECONDS );
	$linhas = $wpdb->get_results( $wpdb->prepare( "SELECT tmdb_id, tipo FROM {$t} WHERE watch_em IS NULL OR watch_em < %s ORDER BY watch_em ASC LIMIT %d", $limite, DSI_OA_LOTE ), ARRAY_A );
	foreach ( (array) $linhas as $l ) {
		$tipo = 'serie' === $l['tipo'] ? 'tv' : 'movie';
		$r    = wp_remote_get( 'https://api.themoviedb.org/3/' . $tipo . '/' . (int) $l['tmdb_id'] . '/watch/providers?api_key=' . rawurlencode( FILMBOX_TMDB_KEY ), [ 'timeout' => 6 ] );
		if ( is_wp_error( $r ) || 200 !== (int) wp_remote_retrieve_response_code( $r ) ) {
			continue; // fica sem data e entra no próximo lote
		}
		$br  = json_decode( (string) wp_remote_retrieve_body( $r ), true )['results']['BR'] ?? [];
		$nom = static fn( string $k ): array => array_values( array_filter( array_map( static fn( $p ) => (string) ( $p['provider_name'] ?? '' ), (array) ( $br[ $k ] ?? [] ) ) ) );
		$wpdb->update(
			$t,
			[ 'watch_br' => wp_json_encode( [ 'assinatura' => $nom( 'flatrate' ), 'aluguel' => $nom( 'rent' ), 'compra' => $nom( 'buy' ), 'gratis' => $nom( 'free' ) ], JSON_UNESCAPED_UNICODE ), 'watch_em' => current_time( 'mysql', true ) ],
			[ 'tmdb_id' => (int) $l['tmdb_id'], 'tipo' => $l['tipo'] ]
		);
	}
	if ( count( (array) $linhas ) >= DSI_OA_LOTE && ! wp_next_scheduled( 'dsi_onde_assistir_lote' ) ) {
		wp_schedule_single_event( time() + 120, 'dsi_onde_assistir_lote' );
	}
}
