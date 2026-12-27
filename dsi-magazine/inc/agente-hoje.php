<?php
/**
 * Agente de /o-que-assistir-hoje/ (2026-12-16).
 *
 * 1. O modelo le o pedido em texto livre e devolve criterios (nunca titulos).
 * 2. O codigo pontua as criticas do site e separa candidatas por ID.
 * 3. O modelo escolhe entre as candidatas, pelo numero, e escreve o motivo de cada uma.
 * 4. O codigo monta os cards em A2UI v0.9; titulo, veredito, imagem e link vem do site.
 *
 * Sem o modelo (erro, demora, saldo), os passos 1 e 3 tem versao em codigo: a pessoa
 * recebe os cards do mesmo jeito, com o "para quem e" da critica no lugar do motivo.
 *
 * Esta e a parte pura (tests/AgenteHojeTest.php). A que fala com o WordPress e com a
 * DeepSeek fica em inc/agente-hoje-wp.php.
 */

const DSI_HOJE_CATALOGO   = 'https://deveserisso.com.br/a2ui/hoje/v1';
const DSI_HOJE_MAX_CARDS  = 13; // 1 destaque + 12 na grade
const DSI_HOJE_CANDIDATOS = 24;
const DSI_HOJE_MINIMO     = 3;
// Quantos cards cada formato mostra. Poucos, para a pergunta do agente caber na mesma tela.
const DSI_HOJE_FORMATOS   = [ 'grade' => 12, 'destaque' => 4, 'comparacao' => 3 ];

// O que ainda vale perguntar, em ordem. Serve de pista para o modelo e de pergunta pronta quando ele falha.
const DSI_HOJE_PERGUNTAS  = [
	'ocasioes'    => [ 'com quem vai assistir', 'Vai ver com quem?', [ 'Sozinho', 'A dois', 'Com amigos', 'Em família' ] ],
	'tipo'        => [ 'se quer filme ou série', 'Prefere filme ou série?', [ 'Filme', 'Série', 'Tanto faz' ] ],
	'tons'        => [ 'o clima que procura', 'Que clima combina com hoje?', [ 'Leve', 'Tenso', 'Comovente', 'Eletrizante' ] ],
	'plataformas' => [ 'em qual serviço vai assistir', 'Em qual serviço você vai assistir?', [ 'Netflix', 'Prime Video', 'Disney+', 'Tanto faz' ] ],
];

const DSI_HOJE_GENEROS = [
	'Ação', 'Animação', 'Aventura', 'Biografia', 'Comédia', 'Crime', 'Documentário', 'Drama', 'Família', 'Fantasia',
	'Ficção Científica', 'Guerra', 'História', 'Mistério', 'Musical', 'Romance', 'Suspense', 'Terror', 'Faroeste',
];

// Generos da abertura, do mais raro ao mais comum no site: um titulo de cada por dia.
/** Botao que abre a busca => criterios que ele solta. Clicado, o codigo solta direto, sem o modelo. */
const DSI_HOJE_ABRIR = [
	'De qualquer época'   => [ 'ano_min', 'ano_max' ],
	'De qualquer duração' => [ 'duracao_max' ],
	'Em qualquer serviço' => [ 'plataformas' ],
	'Filme ou série'      => [ 'tipo' ],
	'De qualquer país'    => [ 'pais' ],
	'Com outros atores'   => [ 'pessoas' ],
	'Com qualquer letra'  => [ 'letra' ],
];

const DSI_HOJE_GENEROS_DO_DIA = [ 'Terror', 'Ficção Científica', 'Suspense', 'Romance', 'Ação', 'Comédia', 'Drama' ];

const DSI_HOJE_PLATAFORMAS = [
	'netflix'      => 'Netflix',
	'amazon-prime' => 'Prime Video',
	'disney'       => 'Disney+',
	'globoplay'    => 'Globoplay',
	'telecine'     => 'Telecine',
	'max'          => 'HBO Max',
	'apple'        => 'Apple TV',
	'paramount'    => 'Paramount+',
];

// Critica ainda sem a caixa do verbete: o tom sai da emocao ja classificada, valendo menos.
const DSI_HOJE_EMOCAO_TONS = [
	'rir'        => [ 'Leve', 'Escrachado' ],
	'medo'       => [ 'Assustador', 'Tenso' ],
	'chorar'     => [ 'Comovente' ],
	'adrenalina' => [ 'Eletrizante' ],
	'paixao'     => [ 'Romântico' ],
];

// Entendimento de reserva, sem o modelo: palavra do pedido -> criterio.
const DSI_HOJE_PALAVRAS = [
	'tons'     => [
		'Leve'        => 'rir|risada|leve|engracad[oa]|divertid[oa]|comedia|descontraid[oa]',
		'Escrachado'  => 'besteirol|escrachad[oa]|pastelao',
		'Romântico'   => 'romance|romantic[oa]|amor|apaixonar',
		'Comovente'   => 'chorar|emocionante|comovente|triste|lagrimas?',
		'Inspirador'  => 'inspirador|inspiradora|motivador|superacao',
		'Eletrizante' => 'adrenalina|acao|eletrizante|agitad[oa]',
		'Tenso'       => 'tensao|tens[oa]|suspense|thriller',
		'Assustador'  => 'terror|medo|susto|assustador',
		'Sombrio'     => 'sombri[oa]|pesad[oa]|dark',
		'Reflexivo'   => 'reflexiv[oa]|pensar|refletir|profund[oa]|cabeca',
	],
	'ocasioes' => [
		'A dois'                 => 'a dois|namorad[oa]|marido|esposa|casal|mozao',
		'Em família'             => 'familia|filh[oa]s?|criancas?|mae|pai|avos?',
		'Com amigos'             => 'amig[oa]s|galera|turma',
		'Sozinho'                => 'sozinh[oa]',
		'Para desligar a cabeça' => 'desligar|relaxar|cansad[oa]|sem pensar',
		'Para maratonar'         => 'maratonar|maratona',
	],
	'generos'  => [
		'Comédia'           => 'comedias?',
		'Terror'            => 'terror',
		'Romance'           => 'romances?',
		'Ação'              => 'acao',
		'Drama'             => 'dramas?',
		'Suspense'          => 'suspenses?|thriller',
		'Ficção Científica' => 'ficcao cientifica|sci fi',
		'Animação'          => 'animacao|animacoes|animes?|desenhos?',
		'Documentário'      => 'documentarios?',
		'Fantasia'          => 'fantasia',
		'Crime'             => 'crimes?|policial',
		'Guerra'            => 'guerra',
		'Musical'           => 'musical|musicais',
	],
];

/** Plataforma escrita de qualquer jeito -> chave de DSI_HOJE_PLATAFORMAS ('' = nao conhecida). */
function dsi_hoje_plataforma( string $nome ): string {
	$n = dsi_filtros_normalizar( str_replace( '-', ' ', $nome ) );
	foreach ( [
		'netflix' => 'netflix', 'prime' => 'amazon-prime', 'amazon' => 'amazon-prime', 'disney' => 'disney', 'globoplay' => 'globoplay',
		'telecine' => 'telecine', 'hbo' => 'max', 'max' => 'max', 'apple' => 'apple', 'paramount' => 'paramount',
	] as $parte => $chave ) {
		if ( preg_match( '/\b' . $parte . '\b/', $n ) ) {
			return $chave;
		}
	}
	return '';
}

/** Chave de genero para comparar ("Ação" x "Acao", "Ficcao" x "Ficção Científica"). */
function dsi_hoje_genero_bate( array $generos_item, string $genero ): bool {
	$chaves = dsi_generos_chaves_busca( dsi_filtros_normalizar( $genero ) );
	foreach ( $generos_item as $g ) {
		if ( dsi_genero_bate( dsi_filtros_normalizar( (string) $g ), $chaves ) ) {
			return true;
		}
	}
	return false;
}

/** Criterios vindos do modelo, do navegador ou de um agente externo: so passa o que esta no vocabulario. */
function dsi_hoje_criterios( $cru ): array {
	$cru    = is_array( $cru ) ? $cru : [];
	$texto  = fn( string $k, int $max = 80 ): string => is_string( $cru[ $k ] ?? null ) ? mb_substr( trim( preg_replace( '/\s+/u', ' ', strip_tags( $cru[ $k ] ) ) ), 0, $max ) : '';
	$livres = function ( string $k, int $max ) use ( $cru ): array {
		$out = [];
		foreach ( is_array( $cru[ $k ] ?? null ) ? $cru[ $k ] : [] as $v ) {
			$v = is_scalar( $v ) ? trim( mb_substr( strip_tags( (string) $v ), 0, 60 ) ) : '';
			if ( $v !== '' ) {
				$out[] = $v;
			}
		}
		return array_slice( array_values( array_unique( $out ) ), 0, $max );
	};
	$ano    = function ( string $k ) use ( $cru ): ?int {
		$a = is_numeric( $cru[ $k ] ?? null ) ? (int) $cru[ $k ] : 0;
		return $a >= 1900 && $a <= 2100 ? $a : null;
	};
	$idade  = is_numeric( $cru['idade_max'] ?? null ) ? (int) $cru['idade_max'] : null;
	$plats  = array_values( array_unique( array_filter( array_map( 'dsi_hoje_plataforma', $livres( 'plataformas', 6 ) ) ) ) );
	$int    = $cru['intencao'] ?? '';

	return [
		'intencao'      => in_array( $int, [ 'recomendar', 'sobre_titulo', 'sobre_lista', 'fora_do_tema' ], true ) ? $int : 'recomendar',
		'tipo'          => in_array( $cru['tipo'] ?? '', [ 'filme', 'serie' ], true ) ? $cru['tipo'] : '',
		'generos'       => dsi_verbete_lista( $cru['generos'] ?? [], 3, DSI_HOJE_GENEROS ),
		'sem_generos'   => dsi_verbete_lista( $cru['sem_generos'] ?? [], 5, DSI_HOJE_GENEROS ),
		'tons'          => dsi_verbete_lista( $cru['tons'] ?? [], 3, DSI_VERBETE_TONS ),
		'sem_tons'      => dsi_verbete_lista( $cru['sem_tons'] ?? [], 4, DSI_VERBETE_TONS ),
		'ocasioes'      => dsi_verbete_lista( $cru['ocasioes'] ?? [], 2, DSI_VERBETE_OCASIOES ),
		'plataformas'   => $plats,
		'pessoas'       => $livres( 'pessoas', 3 ),
		'temas'         => $livres( 'temas', 6 ),
		'referencia'    => $texto( 'referencia' ),
		'referencia_id' => max( 0, (int) ( is_numeric( $cru['referencia_id'] ?? null ) ? $cru['referencia_id'] : 0 ) ),
		'ano_min'       => $ano( 'ano_min' ),
		'ano_max'       => $ano( 'ano_max' ),
		'idade_max'     => in_array( $idade, [ 0, 10, 12, 14, 16 ], true ) ? $idade : null,
		'letra'         => preg_match( '/^[a-z]$/', dsi_filtros_normalizar( $texto( 'letra', 2 ) ), $m ) ? $m[0] : '',
		'pais'          => preg_match( '/^[A-Z]{2}$/', strtoupper( $texto( 'pais', 2 ) ), $m ) ? $m[0] : '',
		'duracao_max'   => is_numeric( $cru['duracao_max'] ?? null ) && $cru['duracao_max'] >= 40 && $cru['duracao_max'] <= 240 ? (int) $cru['duracao_max'] : null,
		'sem_dado'      => $texto( 'sem_dado', 70 ), // pedido que as criticas nao respondem: vira aviso, nunca promessa
	];
}

/** Entendimento por palavras, para quando o modelo nao responde. $antes = criterios do turno anterior. */
function dsi_hoje_criterios_por_palavras( string $pedido, array $antes = [] ): array {
	$q   = dsi_filtros_normalizar( $pedido );
	$cru = $antes;
	foreach ( DSI_HOJE_PALAVRAS as $campo => $mapa ) {
		$achou = [];
		foreach ( $mapa as $valor => $regex ) {
			if ( preg_match( '/\b(?:' . $regex . ')\b/', $q, $m, PREG_OFFSET_CAPTURE ) ) {
				$negado = preg_match( '/\b(?:sem|nada de|nao quero|menos)\s*(?:\w+\s)?$/', substr( $q, 0, $m[0][1] ) );
				if ( ! $negado ) {
					$achou[] = $valor;
				} elseif ( $campo !== 'ocasioes' ) {
					$cru[ 'sem_' . $campo ] = array_merge( (array) ( $cru[ 'sem_' . $campo ] ?? [] ), [ $valor ] );
				}
			}
		}
		if ( $achou ) {
			$cru[ $campo ] = $achou;
		}
	}
	if ( preg_match( '/\b(series?|minisseries?)\b/', $q ) ) {
		$cru['tipo'] = 'serie';
	} elseif ( preg_match( '/\bfilmes?\b/', $q ) ) {
		$cru['tipo'] = 'filme';
	}
	$plats = [];
	foreach ( [ 'netflix', 'prime', 'amazon', 'disney', 'globoplay', 'telecine', 'hbo', 'apple', 'paramount' ] as $p ) {
		if ( preg_match( '/\b' . $p . '\b/', $q ) ) {
			$plats[] = $p;
		}
	}
	if ( $plats ) {
		$cru['plataformas'] = $plats;
	}
	if ( preg_match( '/\b(criancas?|infantil)\b/', $q ) ) {
		$cru['idade_max'] = 10;
	}
	return dsi_hoje_criterios( $cru );
}

/** Critica do site com o titulo citado (igual, sem acento nem caixa). */
function dsi_hoje_achar_titulo( array $indice, string $titulo ): ?array {
	$alvo = dsi_filtros_normalizar( $titulo );
	if ( $alvo === '' ) {
		return null;
	}
	foreach ( $indice as $linha ) {
		if ( dsi_filtros_normalizar( $linha['t'] ) === $alvo || ( $linha['to'] !== '' && dsi_filtros_normalizar( $linha['to'] ) === $alvo ) ) {
			return $linha;
		}
	}
	return null;
}

function dsi_hoje_tem_pessoa( array $linha, array $pessoas ): bool {
	$nomes = ' ' . implode( ' | ', array_map( 'dsi_filtros_normalizar', array_merge( $linha['el'], $linha['dir'] ) ) ) . ' ';
	foreach ( $pessoas as $p ) {
		$p = dsi_filtros_normalizar( $p );
		if ( $p !== '' && strpos( $nomes, ' ' . $p . ' ' ) !== false ) {
			return true;
		}
	}
	return false;
}

/**
 * Pontua o indice e devolve [ 'linhas' => melhores, 'afrouxou' => criterios soltos por falta de critica ].
 *
 * Nunca se solta: tipo, o que a pessoa disse que nao quer e a idade maxima (sem classificacao conhecida,
 * fica de fora). Os demais valem enquanto houver uma critica que sirva: quem pede um ator nao recebe filme sem ele
 * para completar a tela. So o genero, que varia de ficha para ficha, exige DSI_HOJE_MINIMO.
 * $vistos (ja apareceram na conversa) perdem pontos: a lista muda a cada resposta, mas um titulo muito certeiro ainda volta.
 */
function dsi_hoje_escolher( array $indice, array $c, array $excluir = [], string $semente = '', int $limite = DSI_HOJE_CANDIDATOS, array $vistos = [] ): array {
	$vistos    = array_flip( $vistos );
	$ref       = $c['referencia_id'] ? ( $indice[ $c['referencia_id'] ] ?? null ) : dsi_hoje_achar_titulo( $indice, $c['referencia'] );
	$parecidos = $ref ? array_flip( array_values( $ref['par'] ) ) : [];
	if ( $ref ) {
		$excluir[] = $ref['id'];
	}
	$excluir      = array_flip( array_map( 'intval', $excluir ) );
	$quer_animado = in_array( 'Animação', $c['generos'], true ) || in_array( 'Em família', $c['ocasioes'], true ) || $c['idade_max'] !== null || $c['pessoas']
		|| $c['pais'] === 'JP' // quase todo o cinema japones do site e animacao
		|| ( $ref && dsi_hoje_genero_bate( $ref['g'], 'Animação' ) );
	$temas        = array_unique( array_filter( array_map( 'dsi_filtros_normalizar', array_merge( $c['temas'], $ref['tm'] ?? [] ) ) ) );

	$linhas = [];
	foreach ( $indice as $l ) {
		if ( isset( $excluir[ $l['id'] ] ) || ( $c['tipo'] !== '' && $l['tipo'] !== $c['tipo'] ) ) {
			continue;
		}
		if ( $c['idade_max'] !== null && ( $l['cl'] === null || $l['cl'] > $c['idade_max'] ) ) {
			continue;
		}
		foreach ( $c['sem_generos'] as $g ) {
			if ( dsi_hoje_genero_bate( $l['g'], $g ) ) {
				continue 2;
			}
		}
		$tons = $l['tom'];
		$peso = 1.0;
		if ( ! $tons ) {
			$peso = 0.6;
			foreach ( $l['emo'] as $e ) {
				$tons = array_merge( $tons, DSI_HOJE_EMOCAO_TONS[ $e ] ?? [] );
			}
		}
		if ( array_intersect( $c['sem_tons'], $tons ) ) {
			continue;
		}
		if ( ! $quer_animado && dsi_hoje_genero_bate( $l['g'], 'Animação' ) ) {
			continue;
		}

		$bate = [
			'pessoas'     => ! $c['pessoas'] || dsi_hoje_tem_pessoa( $l, $c['pessoas'] ),
			'plataformas' => ! $c['plataformas'] || (bool) array_intersect( $c['plataformas'], $l['pl'] ),
			'epoca'       => ( $c['ano_min'] === null || $l['ano'] >= $c['ano_min'] ) && ( $c['ano_max'] === null || ( $l['ano'] > 0 && $l['ano'] <= $c['ano_max'] ) ),
			'pais'        => $c['pais'] === '' || in_array( $c['pais'], $l['pa'], true ),
			'duracao'     => $c['duracao_max'] === null || ( $l['min'] > 0 && $l['min'] <= $c['duracao_max'] ),
			'generos'     => ! $c['generos'],
			'letra'       => $c['letra'] === '' || strpos( dsi_filtros_normalizar( $l['t'] ), $c['letra'] ) === 0,
		];

		$s = 0.0;
		foreach ( $c['generos'] as $g ) {
			// A caixa da critica tambem responde: romance sem o genero na ficha, mas com o tom Romantico.
			$tom_do_genero = [ 'Romance' => 'Romântico', 'Terror' => 'Assustador' ][ $g ] ?? '';
			if ( dsi_hoje_genero_bate( $l['g'], $g ) || in_array( $tom_do_genero, $l['tom'], true ) ) {
				$s              += 30;
				$bate['generos'] = true;
			}
		}
		$s += $peso * 24 * count( array_intersect( $c['tons'], $tons ) );
		$s += 16 * count( array_intersect( $c['ocasioes'], $l['oc'] ) );
		$s += $c['pessoas'] && $bate['pessoas'] ? 40 : 0;
		$s += $c['duracao_max'] !== null && $bate['duracao'] ? 15 : 0;
		$s += $c['plataformas'] && $bate['plataformas'] ? 20 : 0;
		if ( $temas ) {
			$s += 8 * min( 4, count( array_intersect( $temas, array_map( 'dsi_filtros_normalizar', $l['tm'] ) ) ) );
		}
		if ( $ref ) {
			$s += isset( $parecidos[ $l['id'] ] ) ? 90 - 5 * $parecidos[ $l['id'] ] : 0;
			$s += 18 * count( array_intersect( $ref['tom'], $tons ) );
			foreach ( $ref['g'] as $g ) {
				$s += dsi_hoje_genero_bate( $l['g'], (string) $g ) ? 10 : 0;
			}
			$s += $l['tipo'] === $ref['tipo'] ? 6 : 0;
		}
		$s -= isset( $vistos[ $l['id'] ] ) ? 26 : 0;
		$s += $l['verb'] ? 8 : 0; // tem opiniao do site, entao o card tem o que dizer
		$s += max( 0, min( 10, $l['nota'] ) ) * 0.6;
		$s += ( crc32( $semente . '|' . $l['id'] ) % 600 ) / 100; // varia a ordem entre dias sem passar na frente de um criterio

		$linhas[] = [ 's' => $s, 'bate' => $bate, 'l' => $l ];
	}

	$afrouxou = [];
	foreach ( [ 'letra', 'pais', 'pessoas', 'plataformas', 'duracao', 'epoca', 'generos' ] as $criterio ) {
		$ficam = array_values( array_filter( $linhas, fn( array $x ): bool => $x['bate'][ $criterio ] ) );
		if ( count( $ficam ) >= ( $criterio === 'generos' ? DSI_HOJE_MINIMO : 1 ) ) {
			$linhas = $ficam;
		} elseif ( count( $ficam ) < count( $linhas ) ) {
			$afrouxou[] = $criterio;
		}
	}
	usort( $linhas, fn( array $a, array $b ): int => $b['s'] <=> $a['s'] );
	return [
		'linhas'   => array_map( fn( array $x ): array => $x['l'], array_slice( $linhas, 0, $limite ) ),
		'afrouxou' => $afrouxou,
		'ref'      => $ref,
	];
}

/** Em coproducao, so ficam os paises cujo idioma e o original da obra: filme espanhol com dinheiro japones nao e filme japones. */
function dsi_hoje_paises( array $paises, string $idioma ): array {
	$fala = [ 'JP' => 'ja', 'KR' => 'ko', 'BR' => 'pt', 'PT' => 'pt', 'FR' => 'fr', 'IT' => 'it', 'DE' => 'de', 'TR' => 'tr', 'CN' => 'zh', 'HK' => 'zh cn', 'TW' => 'zh',
		'ES' => 'es ca eu gl', 'MX' => 'es', 'AR' => 'es', 'UY' => 'es', 'CO' => 'es' ];
	$ficam = array_values( array_filter( $paises, fn( string $p ): bool => ! isset( $fala[ $p ] ) || in_array( $idioma, explode( ' ', $fala[ $p ] ), true ) ) );
	return count( $paises ) > 1 && $idioma !== '' && $ficam ? $ficam : $paises;
}

/** Criterios sem o que o botao de abrir a busca solta; null quando o texto nao e um desses botoes. */
function dsi_hoje_soltar( array $c, string $botao ): ?array {
	$campos = DSI_HOJE_ABRIR[ $botao ] ?? null;
	return $campos ? array_merge( $c, array_intersect_key( dsi_hoje_criterios( [] ), array_flip( $campos ) ) ) : null;
}

/** Botoes que de fato aumentam a lista quando sobraram menos de DSI_HOJE_MINIMO criticas. */
function dsi_hoje_aberturas( array $indice, array $c, array $excluir = [] ): array {
	$botoes = [];
	foreach ( array_keys( DSI_HOJE_ABRIR ) as $botao ) {
		$solto = dsi_hoje_soltar( $c, $botao );
		if ( $solto != $c && count( dsi_hoje_escolher( $indice, $solto, $excluir, '', DSI_HOJE_MINIMO )['linhas'] ) >= DSI_HOJE_MINIMO ) {
			$botoes[] = $botao;
		}
	}
	return array_slice( $botoes, 0, 3 );
}

/**
 * Abertura da pagina: um titulo de cada genero, trocando todo dia, sem modelo.
 * Cada critica entra em um genero so (os mais raros escolhem primeiro) e a fila de cada um anda uma casa por dia:
 * nada se repete no dia, nem de um dia para o outro, ate a fila do genero dar a volta.
 */
function dsi_hoje_do_dia( array $indice, string $data, array $fora = [] ): array {
	$filas = array_fill_keys( DSI_HOJE_GENEROS_DO_DIA, [] );
	foreach ( $indice as $l ) {
		if ( ! $l['verb'] || in_array( $l['id'], $fora, true ) || dsi_hoje_genero_bate( $l['g'], 'Animação' ) ) {
			continue;
		}
		foreach ( DSI_HOJE_GENEROS_DO_DIA as $g ) {
			if ( dsi_hoje_genero_bate( array_slice( $l['g'], 0, 2 ), $g ) ) { // os dois que aparecem no card
				if ( ! dsi_hoje_genero_bate( [ $l['g'][0] ], $g ) ) {
					[ $l['g'][0], $l['g'][1] ] = [ $l['g'][1], $l['g'][0] ]; // o card mostra primeiro o genero que ele representa
				}
				$filas[ $g ][] = $l;
				break;
			}
		}
	}
	$dia = intdiv( (int) strtotime( $data . ' 00:00:00 UTC' ), 86400 );
	$out = [];
	foreach ( $filas as $fila ) {
		// So as bem avaliadas; em genero com poucas, as sete melhores.
		usort( $fila, fn( array $a, array $b ): int => $b['nota'] <=> $a['nota'] ?: $a['id'] <=> $b['id'] );
		$boas = count( array_filter( $fila, fn( array $l ): bool => $l['nota'] >= 7 ) );
		$fila = array_slice( $fila, 0, max( 7, $boas ) );
		usort( $fila, fn( array $a, array $b ): int => crc32( 'dia' . $a['id'] ) <=> crc32( 'dia' . $b['id'] ) );
		if ( $fila ) {
			$out[] = $fila[ $dia % count( $fila ) ];
		}
	}
	// O card grande tambem passa de genero em genero.
	$corte = $out ? $dia % count( $out ) : 0;
	return array_merge( array_slice( $out, $corte ), array_slice( $out, 0, $corte ) );
}

/** Texto do modelo para a tela: sem endereco, sem marcacao, com tamanho maximo na fronteira de palavra. */
function dsi_hoje_texto( $t, int $max ): string {
	$t = is_string( $t ) ? trim( (string) preg_replace( '/\s+/u', ' ', strip_tags( $t ) ) ) : '';
	if ( $t === '' || preg_match( '#https?://|www\.#i', $t ) ) {
		return '';
	}
	$t = str_replace( [ '**', '__', '`' ], '', $t );
	$t = (string) preg_replace( '/\bdorama(s?)\b/iu', 'k-drama$1', $t ); // termo da casa
	if ( mb_strlen( $t ) <= $max ) {
		return $t;
	}
	// Com uma frase inteira dentro do limite, para nela: fala cortada no meio parece defeito.
	if ( preg_match( '/^.{40,}[.!?](?=\s)/us', mb_substr( $t, 0, $max ), $m ) ) {
		return $m[0];
	}
	return rtrim( (string) preg_replace( '/\s+\S*$/u', '', mb_substr( $t, 0, $max ) ), ' ,;:' ) . '…';
}

/** Numeros da lista na tela ("ja vi o primeiro") -> ids das criticas. */
function dsi_hoje_numeros( $numeros, array $ids ): array {
	$out = [];
	foreach ( is_array( $numeros ) ? $numeros : [] as $n ) {
		if ( is_numeric( $n ) && isset( $ids[ (int) $n - 1 ] ) ) {
			$out[] = $ids[ (int) $n - 1 ];
		}
	}
	return array_values( array_unique( $out ) );
}

/** Lista de que "o segundo" fala no proximo pedido: detalhar um titulo da lista nao apaga os outros. */
function dsi_hoje_lista_ativa( array $mostrados, array $antes ): array {
	return ! $mostrados || ! array_diff( $mostrados, $antes ) ? $antes : $mostrados;
}

/** O que falta saber -> [ pistas para o modelo, pergunta pronta, respostas ]. Pergunta ja feita na conversa nao volta. */
function dsi_hoje_falta( array $c, array $falas = [] ): array {
	$feitas = implode( "\n", $falas );
	$pistas = [];
	$pronta = [ 'Algum desses serve para hoje?', [ 'Já vi todos', 'Algo mais curto', 'Algo mais leve' ] ];
	foreach ( array_reverse( DSI_HOJE_PERGUNTAS, true ) as $campo => [ $pista, $pergunta, $opcoes ] ) {
		if ( ! $c[ $campo ] && strpos( $feitas, $pergunta ) === false ) {
			array_unshift( $pistas, $pista );
			$pronta = [ $pergunta, $opcoes ];
		}
	}
	return [ $pistas, $pronta[0], $pronta[1] ];
}

/**
 * Escolha do modelo -> [ 'abertura', 'formato', 'escolhas' => [ indice da candidata => motivo ], 'pergunta', 'refinos' ].
 * Numero fora da lista ou repetido cai fora; com menos que $minimo, completa na ordem da pontuacao.
 */
function dsi_hoje_interpretar_curadoria( $json, int $n, int $minimo = DSI_HOJE_MINIMO ): array {
	$json     = is_array( $json ) ? $json : [];
	$formato  = is_string( $json['formato'] ?? null ) && isset( DSI_HOJE_FORMATOS[ $json['formato'] ] ) ? $json['formato'] : 'grade';
	$escolhas = [];
	foreach ( is_array( $json['escolhas'] ?? null ) ? $json['escolhas'] : [] as $e ) {
		$i = is_array( $e ) && is_numeric( $e['n'] ?? null ) ? (int) $e['n'] - 1 : -1;
		if ( $i >= 0 && $i < $n && ! isset( $escolhas[ $i ] ) && count( $escolhas ) < DSI_HOJE_FORMATOS[ $formato ] ) {
			$escolhas[ $i ] = dsi_hoje_texto( $e['motivo'] ?? '', 200 );
		}
	}
	for ( $i = 0; $i < $n && count( $escolhas ) < $minimo; $i++ ) {
		$escolhas[ $i ] = $escolhas[ $i ] ?? '';
	}
	$refinos = [];
	foreach ( is_array( $json['opcoes'] ?? null ) ? $json['opcoes'] : [] as $r ) {
		$r = dsi_hoje_texto( $r, 40 );
		// Numero da lista interna nao diz nada a pessoa, e "outras opcoes" ja tem botao fixo.
		if ( $r !== '' && count( $refinos ) < 4 && ! preg_match( '/^([oa]s? )?\d+$|\boutras? op/iu', $r ) ) {
			$refinos[] = $r;
		}
	}
	return [
		'abertura' => dsi_hoje_texto( $json['abertura'] ?? '', 360 ),
		'formato'  => $formato,
		'escolhas' => $escolhas,
		'pergunta' => dsi_hoje_texto( $json['pergunta'] ?? '', 120 ),
		'refinos'  => array_values( array_unique( $refinos ) ),
	];
}

/** Aviso honesto quando faltou critica para um criterio. */
function dsi_hoje_aviso( array $afrouxou, array $c ): string {
	$partes = [];
	if ( in_array( 'pessoas', $afrouxou, true ) ) {
		$partes[] = 'Não tenho crítica com ' . implode( ' e ', $c['pessoas'] );
	}
	if ( in_array( 'plataformas', $afrouxou, true ) ) {
		$partes[] = 'não tenho crítica assim ' . implode( ' nem ', array_map( fn( string $p ): string => ( in_array( $p, [ 'netflix', 'max', 'apple' ], true ) ? 'na ' : 'no ' ) . DSI_HOJE_PLATAFORMAS[ $p ], $c['plataformas'] ) );
	}
	if ( in_array( 'epoca', $afrouxou, true ) ) {
		$partes[] = 'não tenho crítica assim desse período';
	}
	if ( in_array( 'generos', $afrouxou, true ) ) {
		$partes[] = 'tenho poucas críticas de ' . mb_strtolower( implode( ' e ', $c['generos'] ) ) . ' com o resto do pedido';
	}
	if ( in_array( 'letra', $afrouxou, true ) ) {
		$partes[] = 'não tenho crítica de título com ' . strtoupper( $c['letra'] );
	}
	if ( in_array( 'pais', $afrouxou, true ) ) {
		$partes[] = 'não tenho crítica assim desse país';
	}
	if ( in_array( 'duracao', $afrouxou, true ) ) {
		$partes[] = 'não tenho crítica assim de até ' . $c['duracao_max'] . ' minutos';
	}
	$aviso = '';
	if ( $partes ) {
		$t     = implode( ', e ', $partes );
		$aviso = mb_strtoupper( mb_substr( $t, 0, 1 ) ) . mb_substr( $t, 1 ) . '. Estas são as mais próximas. ';
	}
	if ( $c['sem_dado'] !== '' ) {
		$aviso .= 'Não consigo garantir “' . $c['sem_dado'] . '”, porque as críticas não trazem esse dado.';
	}
	return trim( $aviso );
}

/**
 * Superficie A2UI v0.9 com os cards: createSurface, updateComponents e updateDataModel.
 * A grade e os refinos usam um modelo de componente repetido sobre a lista de dados.
 *
 * $topo: abertura, aviso, pergunta e formato. O formato muda a composicao: "grade" (opcoes iguais), "destaque"
 * (o primeiro grande) ou "comparacao" (lado a lado, com para quem e e para quem nao e).
 * $itens: cards prontos (id, titulo, meta, motivo, veredito, tags, onde, link, imagem, sim, nao).
 */
function dsi_hoje_superficie( string $surface_id, array $topo, array $itens, array $refinos ): array {
	$p      = fn( string $c ): array => [ 'path' => $c ];
	$itens  = array_values( array_map( function ( array $i ): array {
		$i['imagem'] = dsi_a2ui_url_permitida( $i['imagem'] ?? '', DSI_A2UI_HOSTS_IMAGEM ) ? $i['imagem'] : '';
		$i['link']   = dsi_a2ui_url_permitida( $i['link'] ?? '', DSI_A2UI_HOSTS_LINK ) ? $i['link'] : '';
		return $i;
	}, array_slice( $itens, 0, DSI_HOJE_MAX_CARDS ) ) );
	$formato  = isset( DSI_HOJE_FORMATOS[ $topo['formato'] ?? '' ] ) ? $topo['formato'] : 'destaque';
	$destaque = $formato === 'destaque' && $itens;
	$lista    = $destaque ? array_slice( $itens, 1 ) : $itens;
	$comp   = [];
	$raiz   = [];
	// Mesmo card nos dois lugares; muda o prefixo dos ids, o caminho dos dados e o tamanho.
	$card   = function ( string $id, string $base, string $variante ) use ( &$comp, $p ): void {
		$grande = $variante === 'destaque';
		$compara = $variante === 'comparar';
		$comp[] = [ 'id' => $id, 'component' => 'Card', 'variant' => $variante, 'child' => $id . '_corpo' ];
		$comp[] = [ 'id' => $id . '_corpo', 'component' => $grande ? 'Row' : 'Column', 'children' => [ $id . '_img', $id . '_txt' ] ];
		$comp[] = [ 'id' => $id . '_img', 'component' => 'Image', 'url' => $p( $base . 'imagem' ), 'description' => $p( $base . 'titulo' ), 'fit' => 'cover' ];
		$comp[] = [ 'id' => $id . '_txt', 'component' => 'Column', 'children' => array_merge( [ $id . '_titulo', $id . '_meta', $id . '_motivo' ], $compara ? [ $id . '_sim', $id . '_nao' ] : [ $id . '_tags', $id . '_veredito' ], [ $id . '_onde', $id . '_botoes' ] ) ];
		$comp[] = [ 'id' => $id . '_titulo', 'component' => 'Text', 'text' => $p( $base . 'titulo' ), 'variant' => 'h3' ];
		$comp[] = [ 'id' => $id . '_meta', 'component' => 'Text', 'text' => $p( $base . 'meta' ), 'variant' => 'caption' ];
		$comp[] = [ 'id' => $id . '_motivo', 'component' => 'Text', 'text' => $p( $base . 'motivo' ), 'variant' => 'body' ];
		if ( $compara ) {
			$comp[] = [ 'id' => $id . '_sim', 'component' => 'Text', 'text' => $p( $base . 'sim' ), 'variant' => 'sim' ];
			$comp[] = [ 'id' => $id . '_nao', 'component' => 'Text', 'text' => $p( $base . 'nao' ), 'variant' => 'nao' ];
		} else {
			$comp[] = [ 'id' => $id . '_tags', 'component' => 'Tags', 'items' => $p( $base . 'tags' ) ];
			$comp[] = [ 'id' => $id . '_veredito', 'component' => 'Text', 'text' => $p( $base . 'veredito' ), 'variant' => 'quote' ];
		}
		$comp[] = [ 'id' => $id . '_onde', 'component' => 'Text', 'text' => $p( $base . 'onde' ), 'variant' => 'caption' ];
		$comp[] = [ 'id' => $id . '_botoes', 'component' => 'Row', 'children' => [ $id . '_ler', $id . '_mais', $id . '_gostei' ] ];
		$comp[] = [ 'id' => $id . '_ler', 'component' => 'Button', 'child' => $id . '_ler_t', 'variant' => 'primary',
			'action' => [ 'functionCall' => [ 'call' => 'openUrl', 'args' => [ 'url' => $p( $base . 'link' ) ] ] ] ];
		$comp[] = [ 'id' => $id . '_ler_t', 'component' => 'Text', 'text' => 'Ler a crítica' ];
		$comp[] = [ 'id' => $id . '_mais', 'component' => 'Button', 'child' => $id . '_mais_t',
			'action' => [ 'event' => [ 'name' => 'mais_parecidos', 'context' => [ 'id' => $p( $base . 'id' ), 'titulo' => $p( $base . 'titulo' ) ] ] ] ];
		$comp[] = [ 'id' => $id . '_mais_t', 'component' => 'Text', 'text' => 'Mais como este' ];
		// Coração: a pessoa marca que gostou da recomendação. Só o navegador trata o clique (sem nova rodada).
		$comp[] = [ 'id' => $id . '_gostei', 'component' => 'Button', 'child' => $id . '_gostei_t', 'variant' => 'gostei',
			'action' => [ 'event' => [ 'name' => 'gostei', 'context' => [ 'id' => $p( $base . 'id' ), 'titulo' => $p( $base . 'titulo' ) ] ] ] ];
		$comp[] = [ 'id' => $id . '_gostei_t', 'component' => 'Text', 'text' => '♡ Gostei' ];
	};

	$comp[] = [ 'id' => 'abertura', 'component' => 'Text', 'text' => $p( '/abertura' ), 'variant' => 'h2' ];
	$raiz[] = 'abertura';
	if ( ( $topo['aviso'] ?? '' ) !== '' ) {
		$comp[] = [ 'id' => 'aviso', 'component' => 'Text', 'text' => $p( '/aviso' ), 'variant' => 'caption' ];
		$raiz[] = 'aviso';
	}
	// A pergunta vem junto da fala, antes dos cards: e ela que conduz a conversa e precisa estar sempre a vista.
	if ( ( $topo['pergunta'] ?? '' ) !== '' ) {
		$comp[] = [ 'id' => 'pergunta', 'component' => 'Text', 'text' => $p( '/pergunta' ), 'variant' => 'pergunta' ];
		$raiz[] = 'pergunta';
	}
	if ( $refinos ) {
		$comp[] = [ 'id' => 'refino', 'component' => 'Button', 'child' => 'refino_t', 'variant' => 'chip',
			'action' => [ 'event' => [ 'name' => 'refinar', 'context' => [ 'texto' => $p( 'texto' ) ] ] ] ];
		$comp[] = [ 'id' => 'refino_t', 'component' => 'Text', 'text' => $p( 'texto' ) ];
		$comp[] = [ 'id' => 'refinos', 'component' => 'Row', 'children' => [ 'path' => '/refinos', 'componentId' => 'refino' ] ];
		$raiz[] = 'refinos';
	}
	if ( $destaque ) {
		$card( 'destaque', '/destaque/', 'destaque' );
		$raiz[] = 'destaque';
	}
	if ( $lista ) {
		$card( 'filme', '', $formato === 'comparacao' ? 'comparar' : 'grade' );
		$comp[] = [ 'id' => 'grade', 'component' => 'Grid', 'children' => [ 'path' => '/filmes', 'componentId' => 'filme' ] ];
		$raiz[] = 'grade';
	}
	$comp[] = [ 'id' => 'root', 'component' => 'Column', 'children' => $raiz ];

	return [
		[ 'version' => DSI_A2UI_VERSAO, 'createSurface' => [ 'surfaceId' => $surface_id, 'catalogId' => DSI_HOJE_CATALOGO ] ],
		[ 'version' => DSI_A2UI_VERSAO, 'updateComponents' => [ 'surfaceId' => $surface_id, 'components' => $comp ] ],
		[ 'version' => DSI_A2UI_VERSAO, 'updateDataModel' => [ 'surfaceId' => $surface_id, 'path' => '/', 'value' => [
			'abertura' => (string) ( $topo['abertura'] ?? '' ),
			'aviso'    => (string) ( $topo['aviso'] ?? '' ),
			'pergunta' => (string) ( $topo['pergunta'] ?? '' ),
			'destaque' => $destaque ? $itens[0] : null,
			'filmes'   => $lista,
			'refinos'  => array_map( fn( string $r ): array => [ 'texto' => $r ], array_values( $refinos ) ),
		] ] ],
	];
}

/**
 * Superficie -> HTML no servidor. Mesma arvore e mesmas classes do desenhador do navegador
 * (assets/js/agente-hoje.js): a pagina abre com os cards no codigo-fonte, sem esperar script.
 * Mudou um componente la, mude aqui.
 */
function dsi_hoje_html( array $mensagens ): string {
	$porId = array_column( $mensagens[1]['updateComponents']['components'] ?? [], null, 'id' );
	$dados = $mensagens[2]['updateDataModel']['value'] ?? [];
	$e     = fn( $s ): string => htmlspecialchars( (string) $s, ENT_QUOTES, 'UTF-8' );
	$valor = function ( $v, $escopo ) use ( $dados ) {
		if ( ! is_array( $v ) || ! isset( $v['path'] ) ) {
			return $v;
		}
		$atual = $v['path'] !== '' && $v['path'][0] === '/' ? $dados : $escopo;
		foreach ( array_filter( explode( '/', $v['path'] ), 'strlen' ) as $parte ) {
			$atual = is_array( $atual ) ? ( $atual[ $parte ] ?? null ) : null;
		}
		return $atual;
	};
	$desenhar = function ( string $id, $escopo ) use ( &$desenhar, $porId, $valor, $e ): string {
		$c      = $porId[ $id ] ?? null;
		$filhos = function () use ( &$desenhar, $c, $valor, $escopo ): string {
			$ch = $c['children'] ?? [];
			if ( isset( $ch['componentId'] ) ) {
				return implode( '', array_map( fn( $item ): string => $desenhar( $ch['componentId'], $item ), (array) $valor( [ 'path' => $ch['path'] ], $escopo ) ) );
			}
			return implode( '', array_map( fn( string $f ): string => $desenhar( $f, $escopo ), $ch ) );
		};
		switch ( $c['component'] ?? '' ) {
			case 'Card':
				return '<article class="a2-card a2-card--' . $e( $c['variant'] ?? 'grade' ) . '">' . $desenhar( $c['child'], $escopo ) . '</article>';
			case 'Column':
			case 'Row':
			case 'Grid':
				return '<div class="a2-' . strtolower( $c['component'] ) . '">' . $filhos() . '</div>';
			case 'Image':
				$url = (string) $valor( $c['url'], $escopo );
				return $url === '' ? '' : '<img class="a2-img" src="' . $e( $url ) . '" alt="' . $e( $valor( $c['description'] ?? '', $escopo ) ) . '" loading="' . ( strpos( $id, 'destaque' ) === 0 ? 'eager" fetchpriority="high' : 'lazy' ) . '">';
			case 'Text':
				$t   = (string) $valor( $c['text'], $escopo );
				$v   = $c['variant'] ?? 'body';
				$tag = in_array( $v, [ 'h2', 'h3' ], true ) ? $v : 'p';
				return $t === '' ? '' : "<{$tag} class=\"a2-text a2-text--{$v}\">" . $e( $t ) . "</{$tag}>";
			case 'Tags':
				$tags = (array) $valor( $c['items'], $escopo );
				return $tags ? '<ul class="a2-tags"><li>' . implode( '</li><li>', array_map( $e, $tags ) ) . '</li></ul>' : '';
			case 'Button':
				$rotulo = $e( $valor( $porId[ $c['child'] ]['text'] ?? '', $escopo ) );
				$classe = 'a2-btn' . ( isset( $c['variant'] ) ? ' a2-btn--' . $e( $c['variant'] ) : '' );
				if ( isset( $c['action']['functionCall'] ) ) {
					$url = (string) $valor( $c['action']['functionCall']['args']['url'] ?? '', $escopo );
					return $url === '' ? '' : '<a class="' . $classe . '" href="' . $e( $url ) . '">' . $rotulo . '</a>';
				}
				$ev  = $c['action']['event'];
				$ctx = array_map( fn( $v ) => $valor( $v, $escopo ), $ev['context'] ?? [] );
				return '<button type="button" class="' . $classe . '" data-a2ui-evento="' . $e( json_encode( [ 'name' => $ev['name'], 'context' => $ctx ], JSON_UNESCAPED_UNICODE ) ) . '">' . $rotulo . '</button>';
		}
		return '';
	};
	return $desenhar( 'root', $dados );
}
