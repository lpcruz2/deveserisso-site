<?php
// Base local dos 3 mil filmes mais votados (2026-12-12). Responde "que filme e
// esse que a pessoa citou?" sem consultar a TMDB nem a DeepSeek quando o titulo
// ainda nao esta na tabela do catalogo. Entrega so genero e elenco.
//
// O arquivo de dados fica fora do repo, em wp-content/dsi-dados/, porque parte
// dele veio da TMDB e tem prazo de 6 meses ('v'). Vencida, a entrada e
// ignorada e o caminho volta a ser a TMDB ao vivo. Sem o arquivo, nada muda.
// Gerado por experimentos/catalogo-wikidata-2026-12/gerar_base.py.
defined( 'ABSPATH' ) || exit;

function dsi_base_filmes(): array {
	static $base = null;
	if ( $base === null ) {
		$arquivo = WP_CONTENT_DIR . '/dsi-dados/base_filmes.php';
		$lido    = is_readable( $arquivo ) ? include $arquivo : [];
		$base    = is_array( $lido ) ? $lido : [];
	}
	return $base;
}

// $obra = escolha exata do chat (['tipo','id']). Sem ela, so aceita titulo
// igual e unico: dois filmes com o mesmo nome ficam para a TMDB decidir.
function dsi_base_filmes_achar( array $base, string $chave, ?array $obra, string $hoje ): ?array {
	$valida = fn( array $f ) => $f['v'] === '' || $f['v'] >= $hoje;
	if ( $obra ) {
		$f = $obra['tipo'] === 'filme' ? ( $base[ $obra['id'] ] ?? null ) : null;
		return $f && $valida( $f ) ? $f : null;
	}
	$achados = [];
	foreach ( $base as $f ) {
		if ( dsi_dt_normalize_key( $f['t'] ) === $chave && $valida( $f ) ) {
			$achados[] = $f;
		}
	}
	return count( $achados ) === 1 ? $achados[0] : null;
}

// Mesmo formato de linha que dsi_recomendar_filme le da tabela do catalogo.
// Sem 'id': o filme nao vira linha nem candidato de recomendacao (nao tem
// poster, sinopse nem nota).
function dsi_base_filmes_buscar( string $chave, ?array $obra ): ?array {
	$f = dsi_base_filmes_achar( dsi_base_filmes(), $chave, $obra, current_time( 'Y-m-d' ) );
	if ( ! $f ) {
		return null;
	}
	return [
		'generos'        => wp_json_encode( $f['g'] ),
		'temas'          => '[]',
		'subtemas'       => '[]',
		'atores'         => wp_json_encode( $f['a'] ),
		'post_id_gerado' => dsi_catalogo_localizar_post_existente( $f['t'], dsi_dt_normalize_key( $f['t'] ) ),
	];
}
