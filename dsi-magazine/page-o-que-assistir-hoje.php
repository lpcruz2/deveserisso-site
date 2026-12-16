<?php
/**
 * page-o-que-assistir-hoje.php — agente "O que assistir hoje?"
 * Selecionado pela hierarquia de templates do WP para a página com slug
 * "o-que-assistir-hoje". Documento autônomo (CSS e JS próprios, sem
 * get_header()/wp_head()), para o tema e os plugins de otimização não
 * mexerem no app. O HTML fica em inc/o-que-assistir-hoje.html; o agente, em
 * inc/agente-hoje.php, inc/agente-hoje-wp.php e assets/js/agente-hoje.js.
 * A página já sai do servidor com os cards do dia; o script só troca os cards.
 */
// Vence no maximo a meia-noite: os cards da abertura trocam todo dia.
do_action( 'litespeed_control_set_ttl', min( 3 * HOUR_IN_SECONDS, max( 60, ( new DateTimeImmutable( 'tomorrow', wp_timezone() ) )->getTimestamp() - time() ) ) );
header( 'Content-Type: text/html; charset=utf-8' );
echo strtr( file_get_contents( __DIR__ . '/inc/o-que-assistir-hoje.html' ), [ // phpcs:ignore
	'<!--CARDS-DO-DIA-->' => dsi_hoje_html_inicial(),
	'<!--RECENTES-->'     => dsi_hoje_recentes_html(),
	'/*AGENTE-HOJE-JS*/'  => file_get_contents( __DIR__ . '/assets/js/agente-hoje.js' ),
] );
exit;
