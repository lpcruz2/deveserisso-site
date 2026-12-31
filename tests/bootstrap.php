<?php
/**
 * Bootstrap dos testes de logica pura do bilheteiro (2026-09-22). NAO
 * carrega um WordPress inteiro de proposito -- so fornece a UNICA funcao
 * do WP de que dsi-magazine/inc/bilheteiro-logica.php depende, com
 * comportamento real (nao um mock vazio), pra testar a logica isolada
 * rapido, sem banco de dados nem servidor.
 */

define( 'DSI_BILHETEIRO_LOGICA_TESTE', true );

if ( ! function_exists( 'wp_strip_all_tags' ) ) {
	function wp_strip_all_tags( $string, $remove_breaks = false ) {
		$string = preg_replace( '@<(script|style)[^>]*?>.*?</\\1>@si', '', (string) $string );
		$string = strip_tags( $string );
		if ( $remove_breaks ) {
			$string = preg_replace( '/[\r\n\t ]+/', ' ', $string );
		}
		return trim( $string );
	}
}

require_once __DIR__ . '/../dsi-magazine/inc/bilheteiro-logica.php';
require_once __DIR__ . '/../dsi-magazine/inc/onde-assistir.php';
require_once __DIR__ . '/../dsi-magazine/inc/filtros-catalogo.php';
require_once __DIR__ . '/../dsi-magazine/inc/verbete.php';
require_once __DIR__ . '/../dsi-magazine/inc/agente-hoje.php';

// Perfil de gosto (2026-09-28): PHP puro por premissa (site pode sair do WP),
// nao precisa de nenhuma funcao do WordPress.
require_once __DIR__ . '/../dsi-magazine/inc/perfil/repositorio.php';
require_once __DIR__ . '/../dsi-magazine/inc/perfil/auth.php';

// Engajamento (2026-12-06): base propria de cliques, PHP puro como o perfil.
require_once __DIR__ . '/../dsi-magazine/inc/engajamento/repositorio.php';

// 410 para slugs antigos (2026-11-20): a lógica pura vive no próprio mu-plugin; a constante
// libera o arquivo fora do WordPress.
define( 'DSI_GONE410_TESTE', true );
require_once __DIR__ . '/../mu-plugins/dsi-gone-410.php';

// Tabelas e categorias da versao Markdown: funcoes puras, sem WordPress.
define( 'DSI_AGENTMD_TESTE', true );
require_once __DIR__ . '/../mu-plugins/dsi-ai-markdown-blocos.php';
