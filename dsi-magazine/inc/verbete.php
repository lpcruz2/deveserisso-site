<?php
/**
 * Bloco do verbete no topo da critica (2026-12-15): veredito, tom, ocasiao,
 * para quem e, onde assistir e parecidos escolhidos a mao.
 *
 * Os campos ficam no meta _dsi_verbete (array). Post sem o meta nao muda nada.
 * Vocabulario: docs/decisoes/vocabulario-tom-e-ocasiao.md, na raiz do projeto.
 *
 * Tudo aqui e PHP puro (tests/VerbeteTest.php), menos dsi_verbete_do_post(),
 * unica funcao que fala com o WordPress.
 */

const DSI_VERBETE_TONS = [
	'Leve', 'Escrachado', 'Romântico', 'Comovente', 'Inspirador',
	'Eletrizante', 'Tenso', 'Assustador', 'Sombrio', 'Reflexivo',
];

const DSI_VERBETE_OCASIOES = [
	'A dois', 'Em família', 'Com amigos', 'Sozinho', 'Para desligar a cabeça', 'Para maratonar',
];

const DSI_VERBETE_CLASSIFICACOES = [
	'L'  => 'Livre',
	'10' => '10 anos',
	'12' => '12 anos',
	'14' => '14 anos',
	'16' => '16 anos',
	'18' => '18 anos',
];

/** Lista de textos sem vazios; com $permitidos, so o que esta no vocabulario. */
function dsi_verbete_lista( $valor, int $max, array $permitidos = [] ): array {
	$out = [];
	foreach ( is_array( $valor ) ? $valor : [] as $v ) {
		$v = is_scalar( $v ) ? trim( (string) $v ) : '';
		if ( $v !== '' && ( ! $permitidos || in_array( $v, $permitidos, true ) ) ) {
			$out[] = $v;
		}
	}
	return array_slice( array_values( array_unique( $out ) ), 0, $max );
}

/**
 * Meta cru -> verbete limpo, ou null se faltar o minimo (veredito e um tom).
 * Valor fora do vocabulario cai fora em vez de ir ao ar.
 */
function dsi_verbete_normalizar( $cru ): ?array {
	if ( ! is_array( $cru ) ) {
		return null;
	}
	$texto = fn( string $k ): string => is_string( $cru[ $k ] ?? null ) ? trim( $cru[ $k ] ) : '';
	$tom   = dsi_verbete_lista( $cru['tom'] ?? [], 2, DSI_VERBETE_TONS );
	if ( $texto( 'veredito' ) === '' || ! $tom ) {
		return null;
	}

	$onde = is_array( $cru['onde_assistir'] ?? null ) ? $cru['onde_assistir'] : [];
	$data = is_string( $onde['conferido_em'] ?? null ) ? $onde['conferido_em'] : '';
	$data = preg_match( '/^(\d{4})-(\d{2})-(\d{2})$/', $data, $m ) && checkdate( (int) $m[2], (int) $m[3], (int) $m[1] )
		? "{$m[3]}/{$m[2]}/{$m[1]}" : '';

	$parecidos = [];
	foreach ( is_array( $cru['parecidos'] ?? null ) ? $cru['parecidos'] : [] as $p ) {
		if ( is_array( $p ) && (int) ( $p['id'] ?? 0 ) > 0 && trim( (string) ( $p['titulo'] ?? '' ) ) !== '' ) {
			$parecidos[] = [
				'id'     => (int) $p['id'],
				'titulo' => trim( (string) $p['titulo'] ),
				'motivo' => rtrim( trim( (string) ( $p['motivo'] ?? '' ) ), '.' ),
				'url'    => '', // dsi_verbete_do_post() preenche com o endereco atual do post
			];
		}
	}

	return [
		'veredito'        => $texto( 'veredito' ),
		'discordancia'    => $texto( 'discordancia' ),
		'tom'             => $tom,
		'ocasiao'         => dsi_verbete_lista( $cru['ocasiao'] ?? [], 2, DSI_VERBETE_OCASIOES ),
		'para_quem_e'     => $texto( 'para_quem_e' ),
		'para_quem_nao_e' => $texto( 'para_quem_nao_e' ),
		// Sem data de conferencia o leitor nao sabe se a lista ainda vale: nao mostra.
		'assinatura'      => $data === '' ? [] : dsi_verbete_lista( $onde['assinatura'] ?? [], 8 ),
		'aluguel'         => $data === '' ? [] : dsi_verbete_lista( $onde['aluguel_ou_compra'] ?? [], 8 ),
		'conferido_em'    => $data,
		'classificacao'   => DSI_VERBETE_CLASSIFICACOES[ (string) ( is_scalar( $cru['classificacao'] ?? null ) ? $cru['classificacao'] : '' ) ] ?? '',
		'parecidos'       => array_slice( $parecidos, 0, 5 ),
	];
}

/** "Onde assistir" em pares rotulo => texto, iguais no HTML e no Markdown. */
function dsi_verbete_onde( array $v ): array {
	if ( $v['conferido_em'] === '' ) {
		return [];
	}
	$partes = [];
	if ( $v['assinatura'] ) {
		$partes['Na assinatura'] = implode( ', ', $v['assinatura'] ) . '.';
	}
	if ( $v['aluguel'] ) {
		$partes['Aluguel ou compra'] = implode( ', ', $v['aluguel'] ) . '.';
	}
	return $partes ?: [ '' => 'Não encontramos em nenhum serviço no Brasil.' ];
}

/** Verbete do post, com o endereco atual dos parecidos. null = post sem verbete. */
function dsi_verbete_do_post( int $post_id ): ?array {
	$v = dsi_verbete_normalizar( get_post_meta( $post_id, '_dsi_verbete', true ) );
	if ( $v === null ) {
		return null;
	}
	foreach ( $v['parecidos'] as $i => $p ) {
		if ( get_post_status( $p['id'] ) === 'publish' ) {
			$v['parecidos'][ $i ]['url'] = (string) get_permalink( $p['id'] );
		}
	}
	$v['parecidos'] = array_values( array_filter( $v['parecidos'], fn( array $p ): bool => $p['url'] !== '' ) );
	return $v;
}

/** HTML do bloco. Sem <h2>/<h3>: single.php conta os <h2> e o indice e feito deles. */
function dsi_verbete_html( ?array $v ): string {
	if ( $v === null ) {
		return '';
	}
	$e = fn( string $s ): string => htmlspecialchars( $s, ENT_QUOTES, 'UTF-8' );

	$tags = '';
	foreach ( array_merge( $v['tom'], $v['ocasiao'] ) as $t ) {
		$tags .= '<li>' . $e( $t ) . '</li>';
	}

	$linhas = [
		'Para quem é'     => $e( $v['para_quem_e'] ),
		'Para quem não é' => $e( $v['para_quem_nao_e'] ),
		'Onde assistir'   => '',
		'Classificação'   => $e( $v['classificacao'] ),
	];
	foreach ( dsi_verbete_onde( $v ) as $rotulo => $texto ) {
		$linhas['Onde assistir'] .= ( $rotulo !== '' ? '<b>' . $e( $rotulo ) . ':</b> ' : '' ) . $e( $texto ) . ' ';
	}
	if ( $linhas['Onde assistir'] !== '' ) {
		$linhas['Onde assistir'] .= '<small>Conferido em ' . $e( $v['conferido_em'] ) . ', com dados do JustWatch via TMDB.</small>';
	}
	$dl = '';
	foreach ( $linhas as $rotulo => $html ) {
		if ( $html !== '' ) {
			$dl .= '<dt' . ( 'Onde assistir' === $rotulo ? ' id="onde-assistir"' : '' ) . '>' . $rotulo . '</dt><dd>' . $html . '</dd>';
		}
	}

	$par = '';
	foreach ( $v['parecidos'] as $i => $p ) {
		$par .= '<li><a href="' . $e( $p['url'] ) . '" data-eng-pos="' . ( $i + 1 ) . '">' . $e( $p['titulo'] ) . '</a>'
			. ( $p['motivo'] !== '' ? ': ' . $e( $p['motivo'] ) : '' ) . '</li>';
	}

	return '<style>' . DSI_VERBETE_CSS . '</style>'
		. '<section class="dsi-verbete" aria-label="Veredito" data-eng-modulo="verbete">'
		. '<p class="dsi-verbete__veredito">' . $e( $v['veredito'] ) . '</p>'
		. ( $v['discordancia'] !== '' ? '<p>' . $e( $v['discordancia'] ) . '</p>' : '' )
		. '<ul class="dsi-verbete__tags" aria-label="Tom e ocasião">' . $tags . '</ul>'
		. ( $dl !== '' ? '<dl>' . $dl . '</dl>' : '' )
		. ( $par !== '' ? '<p class="dsi-verbete__rotulo">Se gostou, veja também</p><ul class="dsi-verbete__parecidos">' . $par . '</ul>' : '' )
		. '</section>';
}

/** Mesmo conteudo para a versao .md, com rotulos fixos para os agentes. */
function dsi_verbete_markdown( ?array $v ): string {
	if ( $v === null ) {
		return '';
	}
	$onde = '';
	foreach ( dsi_verbete_onde( $v ) as $rotulo => $texto ) {
		$onde .= ( $rotulo !== '' ? $rotulo . ': ' : '' ) . $texto . ' ';
	}
	if ( $onde !== '' ) {
		$onde .= 'Conferido em ' . $v['conferido_em'] . ', com dados do JustWatch via TMDB.';
	}
	$linhas = [
		'Veredito'        => trim( $v['veredito'] . ' ' . $v['discordancia'] ),
		'Tom'             => implode( ', ', $v['tom'] ),
		'Ocasião'         => implode( ', ', $v['ocasiao'] ),
		'Para quem é'     => $v['para_quem_e'],
		'Para quem não é' => $v['para_quem_nao_e'],
		'Onde assistir'   => $onde,
		'Classificação'   => $v['classificacao'],
	];
	$md = '';
	foreach ( $linhas as $rotulo => $texto ) {
		if ( $texto !== '' ) {
			$md .= "- **{$rotulo}:** {$texto}\n";
		}
	}
	if ( $v['parecidos'] ) {
		$md .= "\n**Se gostou, veja também:**\n\n";
		foreach ( $v['parecidos'] as $p ) {
			$md .= "- [{$p['titulo']}]({$p['url']})" . ( $p['motivo'] !== '' ? ': ' . $p['motivo'] : '' ) . "\n";
		}
	}
	return $md . "\n";
}

// Vai junto do bloco, e nao no main.css, para so pesar nas paginas com verbete.
const DSI_VERBETE_CSS = '.dsi-verbete{background:#fff;border-radius:10px;padding:20px 22px;margin:0 0 32px;font-family:"Manrope",system-ui,sans-serif;font-size:17px;line-height:1.55;color:#1d1a14}'
	. '.dsi-prose .dsi-verbete p{margin:0 0 12px;max-width:none}'
	. '.dsi-prose .dsi-verbete .dsi-verbete__veredito{font-size:21px;line-height:1.4;font-weight:700}'
	. '.dsi-prose .dsi-verbete ul{list-style:none;margin:0;padding:0}'
	. '.dsi-prose .dsi-verbete li{margin:0}'
	. '.dsi-prose .dsi-verbete .dsi-verbete__tags{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}'
	. '.dsi-prose .dsi-verbete .dsi-verbete__tags li{background:#f4eee2;border-radius:99px;padding:3px 12px;font-size:14px;line-height:1.5}'
	. '.dsi-verbete dl{display:grid;grid-template-columns:150px minmax(0,1fr);gap:8px 14px;margin:0}'
	. '.dsi-verbete dt,.dsi-verbete b{font-weight:700}'
	. '.dsi-verbete dd{margin:0}'
	. '.dsi-verbete small{display:block;font-size:14px;color:#5d5648}'
	. '.dsi-prose .dsi-verbete .dsi-verbete__rotulo{margin:18px 0 6px;font-weight:700}'
	. '.dsi-prose .dsi-verbete .dsi-verbete__parecidos li{margin:0 0 6px}'
	. '.dsi-prose .dsi-verbete a{color:#9c3f14;text-decoration:underline}'
	. '@media(max-width:560px){.dsi-verbete{padding:18px 16px}.dsi-verbete dl{grid-template-columns:minmax(0,1fr);gap:2px}.dsi-verbete dd{margin-bottom:10px}}';
