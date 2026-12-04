<?php
/**
 * page-o-que-assistir-hoje.php — app público "O que assistir hoje?"
 * Selecionado pela hierarquia de templates do WP para a página com slug
 * "o-que-assistir-hoje". Documento autônomo (CSS e JS próprios, sem
 * get_header()/wp_head()), para o tema e os plugins de otimização não
 * mexerem no app. A página consome /wp-json/dsi/v1/recomendar-filme e
 * /wp-json/webmcp/v1/tools/ e tem catálogo embutido (BAKED, RECENT, CATS)
 * como reserva. O HTML fica em inc/o-que-assistir-hoje.html.
 */
do_action( 'litespeed_control_set_ttl', 3 * HOUR_IN_SECONDS );
header( 'Content-Type: text/html; charset=utf-8' );
echo file_get_contents( __DIR__ . '/inc/o-que-assistir-hoje.html' ); // phpcs:ignore
exit;
