<?php
/**
 * Engajamento -- regras puras (2026-12-06): validar o evento que chega do
 * navegador, descobrir a plataforma pelo host e reconhecer robo. Sem WordPress.
 *
 * O que NUNCA entra na base: IP, URL completa de destino (so o host, porque a
 * busca na Netflix leva o titulo na query), texto digitado pela pessoa.
 */

const DSI_ENG_TIPOS = [ 'clique_saida', 'clique_interno', 'exibicao', 'acao' ];

/** Host (sem www.) -> plataforma. Subdominios casam pelo sufixo. */
function dsi_eng_mapa_plataformas(): array {
	return [
		'netflix.com'          => 'netflix',
		'primevideo.com'       => 'prime',
		'disneyplus.com'       => 'disney',
		'globoplay.globo.com'  => 'globoplay',
		'max.com'              => 'max',
		'hbomax.com'           => 'max',
		'telecineplay.com.br'  => 'telecine',
		'telecine.com.br'      => 'telecine',
		'apple.com'            => 'apple',
		'paramountplus.com'    => 'paramount',
		'mubi.com'             => 'mubi',
		'youtube.com'          => 'youtube',
		'youtu.be'             => 'youtube',
		'justwatch.com'        => 'justwatch',
		'themoviedb.org'       => 'tmdb',
		'imdb.com'             => 'imdb',
		'letterboxd.com'       => 'letterboxd',
		'amazon.com.br'        => 'amazon',
		'amzn.to'              => 'amazon',
		'instagram.com'        => 'instagram',
		'facebook.com'         => 'facebook',
		'x.com'                => 'x',
		'twitter.com'          => 'x',
		'tiktok.com'           => 'tiktok',
		'whatsapp.com'         => 'whatsapp',
		'wa.me'                => 'whatsapp',
	];
}

/** Plataforma do host; '' quando nao e uma conhecida. */
function dsi_eng_plataforma_do_host( string $host ): string {
	$host = preg_replace( '/^www\./', '', strtolower( trim( $host ) ) );
	if ( $host === '' ) {
		return '';
	}
	foreach ( dsi_eng_mapa_plataformas() as $dominio => $slug ) {
		if ( $host === $dominio || substr( $host, -( strlen( $dominio ) + 1 ) ) === '.' . $dominio ) {
			return $slug;
		}
	}
	return '';
}

/** Robo pelo user-agent: lista curta e conservadora, vazio conta como robo. */
function dsi_eng_e_robo( string $ua ): bool {
	$ua = strtolower( trim( $ua ) );
	if ( $ua === '' ) {
		return true;
	}
	return (bool) preg_match( '/bot|crawl|spider|slurp|headless|lighthouse|pagespeed|gtmetrix|curl\/|wget|python|node-fetch|axios|go-http|java\/|httpclient|playwright|puppeteer|phantom|monitor|preview|facebookexternalhit|bytespider|gptbot|claude|perplexity|ahrefs|semrush|mj12/', $ua );
}

/** Texto curto e limpo: sem tags, espaco unico, corte por caracteres. */
function dsi_eng_texto( $v, int $max ): string {
	$v = is_scalar( $v ) ? (string) $v : '';
	$v = strip_tags( $v );
	$v = preg_replace( '/[\x00-\x1F\x7F]+/u', ' ', $v ) ?? '';
	$v = trim( preg_replace( '/\s+/u', ' ', $v ) ?? '' );
	return function_exists( 'mb_substr' ) ? mb_substr( $v, 0, $max ) : substr( $v, 0, $max );
}

/** Identificador em minusculas/numeros/_/-; invalido vira ''. */
function dsi_eng_slug( $v, int $max ): string {
	$v = is_scalar( $v ) ? strtolower( (string) $v ) : '';
	return preg_match( '/^[a-z0-9_-]{1,' . $max . '}$/', $v ) ? $v : '';
}

/**
 * Valida um evento do navegador e devolve a linha pronta pra gravar, ou null
 * se a forma estiver errada. O servidor decide a plataforma (o navegador so
 * manda o host), pra ter uma unica fonte da verdade.
 *
 * @return array<string,mixed>|null
 */
function dsi_eng_validar_evento( $in ): ?array {
	if ( ! is_array( $in ) ) {
		return null;
	}
	$tipo = dsi_eng_slug( $in['tipo'] ?? '', 16 );
	if ( ! in_array( $tipo, DSI_ENG_TIPOS, true ) ) {
		return null;
	}
	$host = strtolower( dsi_eng_texto( $in['host'] ?? '', 80 ) );
	if ( $host !== '' && ! preg_match( '/^[a-z0-9.-]+$/', $host ) ) {
		$host = '';
	}
	if ( $tipo === 'clique_saida' && $host === '' ) {
		return null;
	}
	$pos = isset( $in['posicao'] ) && is_numeric( $in['posicao'] ) ? (int) $in['posicao'] : null;
	if ( $pos !== null && ( $pos < 0 || $pos > 999 ) ) {
		$pos = null;
	}
	$id = static function ( $v ): ?int {
		$n = is_numeric( $v ) ? (int) $v : 0;
		return $n > 0 ? $n : null;
	};
	$pagina = dsi_eng_texto( $in['pagina'] ?? '', 190 );
	if ( $pagina !== '' && $pagina[0] !== '/' ) {
		$pagina = '';
	}
	// Caminho sem query: nao guardar parametro de busca nem de campanha.
	$pagina = (string) strtok( $pagina, '?#' );
	// Na coluna destino: dominio nos cliques de saida; nos internos, o caminho do
	// link; nos botoes, o rotulo.
	$destino = $host;
	if ( $tipo !== 'clique_saida' ) {
		$alvo = dsi_eng_texto( $in['alvo'] ?? '', 80 );
		if ( $alvo !== '' && $alvo[0] === '/' ) {
			$alvo = (string) strtok( $alvo, '?' );
		}
		if ( $alvo !== '' ) {
			$destino = $alvo;
		}
	}

	return [
		'tipo'      => $tipo,
		'modulo'    => dsi_eng_slug( $in['modulo'] ?? '', 40 ),
		'post_id'   => $id( $in['post_id'] ?? null ),
		'tmdb_id'   => $id( $in['tmdb_id'] ?? null ),
		'filme'     => dsi_eng_texto( $in['filme'] ?? '', 160 ),
		'plataforma' => $host !== '' ? dsi_eng_plataforma_do_host( $host ) : '',
		'destino'   => $destino,
		'posicao'   => $pos,
		'variante'  => dsi_eng_slug( $in['variante'] ?? '', 24 ),
		'pagina'    => $pagina,
		'sessao'    => dsi_eng_slug( $in['sessao'] ?? '', 32 ) ?: null,
		'visitante' => dsi_eng_slug( $in['visitante'] ?? '', 32 ) ?: null,
	];
}

/**
 * Valida o corpo inteiro ({"eventos":[...]}), no maximo $teto eventos por
 * chamada. Evento invalido e descartado; o resto passa.
 *
 * @return array<int,array<string,mixed>>
 */
function dsi_eng_validar_lote( $corpo, int $teto = 20 ): array {
	$lista = is_array( $corpo ) && isset( $corpo['eventos'] ) && is_array( $corpo['eventos'] ) ? $corpo['eventos'] : [];
	$ok    = [];
	foreach ( array_slice( array_values( $lista ), 0, $teto ) as $e ) {
		$v = dsi_eng_validar_evento( $e );
		if ( $v !== null ) {
			$ok[] = $v;
		}
	}
	return $ok;
}
