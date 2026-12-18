<?php
use PHPUnit\Framework\TestCase;

/** Parte pura do agente de /o-que-assistir-hoje/ (inc/agente-hoje.php). */
final class AgenteHojeTest extends TestCase {

	private static function linha( int $id, array $muda = [] ): array {
		return array_merge( [
			'id' => $id, 't' => 'Filme ' . $id, 'to' => '', 'ano' => 2010, 'tipo' => 'filme', 'g' => [ 'Drama' ], 'tm' => [], 'el' => [], 'dir' => [],
			'emo' => [], 'tom' => [], 'oc' => [], 'pl' => [], 'cl' => null, 'pa' => [], 'min' => 0, 'par' => [], 'nota' => 7.0, 'verb' => false,
		], $muda );
	}

	private static function indice( array $linhas ): array {
		return array_column( $linhas, null, 'id' );
	}

	private static function ids( array $r ): array {
		return array_column( $r['linhas'], 'id' );
	}

	public function test_criterio_fora_do_vocabulario_cai_fora(): void {
		$c = dsi_hoje_criterios( [ 'intencao' => 'apagar', 'generos' => [ 'Terror', 'Pornô' ], 'tons' => [ 'Leve', 'Fofo' ], 'plataformas' => [ 'Amazon Prime Video', 'Xyz' ], 'ano_min' => 99999, 'idade_max' => 13 ] );
		$this->assertSame( 'recomendar', $c['intencao'] );
		$this->assertSame( [ 'Terror' ], $c['generos'] );
		$this->assertSame( [ 'Leve' ], $c['tons'] );
		$this->assertSame( [ 'amazon-prime' ], $c['plataformas'] );
		$this->assertNull( $c['ano_min'] );
		$this->assertNull( $c['idade_max'] );
	}

	public function test_reserva_por_palavras_entende_negacao_e_mantem_o_anterior(): void {
		$c = dsi_hoje_criterios_por_palavras( 'uma série leve na netflix, sem terror' );
		$this->assertSame( 'serie', $c['tipo'] );
		$this->assertContains( 'Leve', $c['tons'] );
		$this->assertSame( [ 'netflix' ], $c['plataformas'] );
		$this->assertContains( 'Terror', $c['sem_generos'] );
		$this->assertNotContains( 'Terror', $c['generos'] );
		$d = dsi_hoje_criterios_por_palavras( 'agora filme', $c );
		$this->assertSame( 'filme', $d['tipo'] );
		$this->assertSame( [ 'netflix' ], $d['plataformas'] );
	}

	public function test_o_que_a_pessoa_nao_quer_nunca_volta(): void {
		$i = self::indice( [ self::linha( 1, [ 'g' => [ 'Terror' ] ] ), self::linha( 2 ), self::linha( 3, [ 'tom' => [ 'Sombrio' ] ] ) ] );
		$r = dsi_hoje_escolher( $i, dsi_hoje_criterios( [ 'sem_generos' => [ 'Terror' ], 'sem_tons' => [ 'Sombrio' ] ] ) );
		$this->assertSame( [ 2 ], self::ids( $r ) );
	}

	public function test_com_crianca_so_entra_classificacao_conhecida(): void {
		$i = self::indice( [ self::linha( 1, [ 'cl' => 16 ] ), self::linha( 2 ), self::linha( 3, [ 'cl' => 0 ] ), self::linha( 4, [ 'cl' => 10 ] ) ] );
		$r = dsi_hoje_escolher( $i, dsi_hoje_criterios( [ 'idade_max' => 10 ] ) );
		$ids = self::ids( $r );
		sort( $ids );
		$this->assertSame( [ 3, 4 ], $ids );
	}

	public function test_plataforma_so_se_solta_sem_nenhuma_critica(): void {
		$netflix = [ 'pl' => [ 'netflix' ] ];
		$i = self::indice( [ self::linha( 1, $netflix ), self::linha( 2, $netflix ), self::linha( 3, $netflix ), self::linha( 4 ) ] );
		$c = dsi_hoje_criterios( [ 'plataformas' => [ 'Netflix' ] ] );
		$r = dsi_hoje_escolher( $i, $c );
		$this->assertNotContains( 4, self::ids( $r ) );
		$this->assertSame( [], $r['afrouxou'] );
		$r = dsi_hoje_escolher( array_slice( $i, 2, null, true ), $c );
		$this->assertSame( [ 3 ], self::ids( $r ) );
		$r = dsi_hoje_escolher( array_slice( $i, 3, null, true ), $c );
		$this->assertSame( [ 'plataformas' ], $r['afrouxou'] );
		$this->assertSame( [ 4 ], self::ids( $r ) );
		$this->assertStringContainsString( 'Netflix', dsi_hoje_aviso( $r['afrouxou'], $c ) );
	}

	public function test_parecido_escolhido_a_mao_vem_primeiro_e_a_referencia_nao_volta(): void {
		$i = self::indice( [ self::linha( 1, [ 't' => 'Ilha do Medo', 'par' => [ 3 ], 'tom' => [ 'Tenso' ] ] ), self::linha( 2, [ 'tom' => [ 'Tenso' ] ] ), self::linha( 3 ), self::linha( 4 ) ] );
		$r = dsi_hoje_escolher( $i, dsi_hoje_criterios( [ 'referencia' => 'ilha do medo' ] ) );
		$this->assertSame( 3, self::ids( $r )[0] );
		$this->assertNotContains( 1, self::ids( $r ) );
	}

	public function test_pessoa_casa_nome_inteiro(): void {
		$l = self::linha( 1, [ 'el' => [ 'Keanu Reeves' ], 'dir' => [ 'Christopher Nolan' ] ] );
		$this->assertTrue( dsi_hoje_tem_pessoa( $l, [ 'nolan' ] ) );
		$this->assertTrue( dsi_hoje_tem_pessoa( $l, [ 'Keanu Reeves' ] ) );
		$this->assertFalse( dsi_hoje_tem_pessoa( $l, [ 'Keanu Nolan' ] ) );
	}

	public function test_animacao_so_quando_pedida(): void {
		$i = self::indice( [ self::linha( 1, [ 'g' => [ 'Animação' ] ] ), self::linha( 2 ) ] );
		$this->assertSame( [ 2 ], self::ids( dsi_hoje_escolher( $i, dsi_hoje_criterios( [] ) ) ) );
		$this->assertContains( 1, self::ids( dsi_hoje_escolher( $i, dsi_hoje_criterios( [ 'generos' => [ 'Animação' ] ] ) ) ) );
	}

	public function test_letra_filtra_pelo_comeco_do_titulo(): void {
		$z = fn( int $n ): array => self::linha( $n, [ 't' => 'Zona ' . $n ] );
		$r = dsi_hoje_escolher( self::indice( [ $z( 1 ), $z( 2 ), $z( 3 ), self::linha( 4, [ 't' => 'Velozes' ] ) ] ), dsi_hoje_criterios( [ 'letra' => 'Z' ] ) );
		$this->assertCount( 3, $r['linhas'] );
		$this->assertNotContains( 4, self::ids( $r ) );
	}

	public function test_pais_e_duracao_filtram_com_dado_conhecido(): void {
		$i = self::indice( [ self::linha( 1, [ 'pa' => [ 'KR' ], 'min' => 130 ] ), self::linha( 2, [ 'min' => 95 ] ), self::linha( 3, [ 'min' => 80 ] ), self::linha( 4, [ 'min' => 88 ] ), self::linha( 5 ) ] );
		$this->assertSame( [ 1 ], self::ids( dsi_hoje_escolher( $i, dsi_hoje_criterios( [ 'pais' => 'kr' ] ) ) ) );
		$ids = self::ids( dsi_hoje_escolher( $i, dsi_hoje_criterios( [ 'duracao_max' => 100 ] ) ) );
		sort( $ids );
		$this->assertSame( [ 2, 3, 4 ], $ids );
	}

	public function test_tom_romantico_vale_como_genero_romance(): void {
		$r = [ 'tom' => [ 'Romântico' ] ];
		$i = self::indice( [ self::linha( 1, $r ), self::linha( 2, $r ), self::linha( 3, [ 'g' => [ 'Romance' ] ] ), self::linha( 4 ) ] );
		$this->assertNotContains( 4, self::ids( dsi_hoje_escolher( $i, dsi_hoje_criterios( [ 'generos' => [ 'Romance' ] ] ) ) ) );
	}

	public function test_pedido_sem_dado_vira_aviso(): void {
		$this->assertStringContainsString( 'Não consigo garantir “sem morte de cachorro”', dsi_hoje_aviso( [], dsi_hoje_criterios( [ 'sem_dado' => 'sem morte de cachorro' ] ) ) );
		$this->assertSame( '', dsi_hoje_aviso( [], dsi_hoje_criterios( [] ) ) );
	}

	public function test_curadoria_ignora_numero_inventado_repetido_e_link(): void {
		$r = dsi_hoje_interpretar_curadoria( [ 'abertura' => 'Veja em https://x.com', 'escolhas' => [ [ 'n' => 2, 'motivo' => 'Bom' ], [ 'n' => 2 ], [ 'n' => 40 ], [ 'n' => 'x' ] ], 'opcoes' => [ 'Só séries', 'Só séries', 5 ] ], 4 );
		$this->assertSame( '', $r['abertura'] );
		$this->assertSame( 1, array_key_first( $r['escolhas'] ) );
		$this->assertCount( 3, $r['escolhas'] );
		$this->assertSame( [ 'Só séries' ], $r['refinos'] );
	}

	public function test_superficie_e_html_usam_so_dados_do_site(): void {
		$item = [ 'id' => 9, 'titulo' => 'Tom & <b>Jerry</b>', 'meta' => 'Filme', 'motivo' => 'Porque sim', 'veredito' => '', 'tags' => [ 'Leve' ], 'onde' => '', 'link' => 'https://deveserisso.com.br/x/', 'imagem' => 'https://mal.example/x.jpg' ];
		$s    = dsi_hoje_superficie( 'hoje-1', [ 'abertura' => 'Oi', 'aviso' => '' ], [ $item, $item ], [ 'Só séries' ] );
		$this->assertSame( DSI_HOJE_CATALOGO, $s[0]['createSurface']['catalogId'] );
		$ids  = array_column( $s[1]['updateComponents']['components'], 'id' );
		$this->assertSame( count( $ids ), count( array_unique( $ids ) ) );
		$html = dsi_hoje_html( $s );
		$this->assertSame( 2, substr_count( $html, '<article' ) );
		$this->assertStringContainsString( 'Tom &amp; &lt;b&gt;Jerry', $html );
		$this->assertStringNotContainsString( 'mal.example', $html );
		$this->assertStringContainsString( 'href="https://deveserisso.com.br/x/"', $html );
		$this->assertStringContainsString( 'mais_parecidos', $html );
		// Um coração por card, no mesmo formato dos outros botões de evento.
		$this->assertSame( 2, substr_count( $html, '&quot;name&quot;:&quot;gostei&quot;' ) );
		$this->assertSame( 2, substr_count( $html, '♡ Gostei' ) );
	}

	public function test_formato_muda_a_composicao(): void {
		$item  = [ 'id' => 9, 'titulo' => 'X', 'meta' => '', 'motivo' => 'm', 'veredito' => 'v', 'tags' => [], 'onde' => '', 'link' => '', 'imagem' => '', 'sim' => 'Quem gosta', 'nao' => 'Quem foge' ];
		$faz   = fn( string $f ): string => dsi_hoje_html( dsi_hoje_superficie( 'h', [ 'abertura' => 'a', 'formato' => $f, 'pergunta' => 'Com quem?' ], [ $item, $item ], [ 'A dois' ] ) );
		$this->assertStringContainsString( 'a2-card--destaque', $faz( 'destaque' ) );
		$this->assertStringNotContainsString( 'a2-card--destaque', $faz( 'grade' ) );
		$this->assertStringContainsString( 'Quem foge', $faz( 'comparacao' ) );
		$this->assertStringContainsString( 'Com quem?', $faz( 'grade' ) );
	}

	public function test_pergunta_segue_o_que_falta_e_nao_se_repete(): void {
		[ $pistas, $p ] = dsi_hoje_falta( dsi_hoje_criterios( [] ) );
		$this->assertCount( 4, $pistas );
		$this->assertSame( 'Vai ver com quem?', $p );
		$this->assertSame( 'Prefere filme ou série?', dsi_hoje_falta( dsi_hoje_criterios( [] ), [ 'Curador: Vai ver com quem?' ] )[1] );
		$this->assertSame( [], dsi_hoje_falta( dsi_hoje_criterios( [ 'ocasioes' => [ 'A dois' ], 'tipo' => 'filme', 'tons' => [ 'Leve' ], 'plataformas' => [ 'Netflix' ] ] ) )[0] );
	}

	public function test_numeros_da_tela_viram_ids(): void {
		$this->assertSame( [ 70 ], dsi_hoje_numeros( [ 2, 2, 9, 'x' ], [ 60, 70 ] ) );
		$this->assertSame( [], dsi_hoje_numeros( null, [ 60 ] ) );
	}

	public function test_quem_pede_um_ator_so_recebe_filme_com_ele(): void {
		$indice = [ 1 => self::linha( 1, [ 'el' => [ 'Jackie Chan' ] ] ), 2 => self::linha( 2, [ 'el' => [ 'Jackie Chan' ] ] ) ];
		for ( $i = 3; $i < 9; $i++ ) {
			$indice[ $i ] = self::linha( $i, [ 'nota' => 9.0, 'verb' => true ] );
		}
		$c = dsi_hoje_criterios( [ 'pessoas' => [ 'Jackie Chan' ] ] );
		$r = dsi_hoje_escolher( $indice, $c );
		$this->assertCount( 2, $r['linhas'] );
		$this->assertSame( [], $r['afrouxou'] );
		$r = dsi_hoje_escolher( $indice, $c, [ 1, 2 ] );
		$this->assertSame( [ 'pessoas' ], $r['afrouxou'] );
	}

	public function test_detalhar_um_titulo_mantem_a_lista(): void {
		$this->assertSame( [ 60, 70, 80 ], dsi_hoje_lista_ativa( [ 70 ], [ 60, 70, 80 ] ) );
		$this->assertSame( [ 60, 70 ], dsi_hoje_lista_ativa( [], [ 60, 70 ] ) );
		$this->assertSame( [ 70, 90 ], dsi_hoje_lista_ativa( [ 70, 90 ], [ 60, 70 ] ) );
	}

	public function test_opcao_com_numero_interno_cai_fora(): void {
		$r = dsi_hoje_interpretar_curadoria( [ 'escolhas' => [], 'pergunta' => 'Qual?', 'opcoes' => [ 'O 7', 'Com amigos', 'Ver outras opções' ] ], 3 );
		$this->assertSame( [ 'Com amigos' ], $r['refinos'] );
	}

	public function test_fala_longa_termina_em_frase_inteira(): void {
		$frase = 'Uma minissérie britânica de 2021 sobre um golpista real.';
		$this->assertSame( $frase, dsi_hoje_texto( $frase . ' ' . str_repeat( 'palavra ', 20 ), 120 ) );
		$this->assertStringContainsString( '…', dsi_hoje_texto( str_repeat( 'palavra ', 20 ), 60 ) );
	}

	public function test_abertura_tem_um_de_cada_genero_e_troca_todo_dia(): void {
		$i = [];
		foreach ( DSI_HOJE_GENEROS_DO_DIA as $n => $g ) {
			for ( $k = 1; $k <= 3; $k++ ) {
				$id       = $n * 10 + $k;
				$i[ $id ] = self::linha( $id, [ 'g' => [ $g ], 'verb' => true, 'nota' => 7.5 ] );
			}
		}
		$hoje   = dsi_hoje_do_dia( $i, '2026-12-16' );
		$amanha = dsi_hoje_do_dia( $i, '2026-12-17' );
		$generos = array_map( fn( array $l ): string => $l['g'][0], $hoje );
		$this->assertCount( 7, array_unique( $generos ) );
		$this->assertSame( [], array_intersect( array_column( $hoje, 'id' ), array_column( $amanha, 'id' ) ) );
		$this->assertTrue( $hoje[0]['g'][0] !== $amanha[0]['g'][0] );
		$this->assertNotContains( $hoje[0]['id'], array_column( dsi_hoje_do_dia( $i, '2026-12-16', [ $hoje[0]['id'] ] ), 'id' ) );
	}

	public function test_com_poucas_opcoes_so_oferece_botao_que_traz_filme_novo(): void {
		$i = self::indice( [ self::linha( 1, [ 'pa' => [ 'JP' ] ] ), self::linha( 2 ), self::linha( 3 ), self::linha( 4 ), self::linha( 5, [ 'tipo' => 'serie' ] ) ] );
		$c = dsi_hoje_criterios( [ 'tipo' => 'filme', 'pais' => 'JP', 'temas' => [ 'cotidiano' ] ] );
		$this->assertSame( [ 1 ], self::ids( dsi_hoje_escolher( $i, $c ) ) );
		$this->assertSame( [ 'De qualquer país' ], dsi_hoje_aberturas( $i, $c ) );
		$solto = dsi_hoje_soltar( $c, 'De qualquer país' );
		$this->assertSame( '', $solto['pais'] );
		$this->assertSame( 'filme', $solto['tipo'] );
		$this->assertNull( dsi_hoje_soltar( $c, 'Sozinho' ) );
	}

	public function test_pais_de_coproducao_segue_o_idioma_original(): void {
		$this->assertSame( [ 'ES' ], dsi_hoje_paises( [ 'ES', 'JP' ], 'es' ) );
		$this->assertSame( [ 'CN', 'HK', 'US' ], dsi_hoje_paises( [ 'CN', 'HK', 'US' ], 'zh' ) );
		$this->assertSame( [ 'JP' ], dsi_hoje_paises( [ 'JP' ], 'en' ) );
		$this->assertSame( [ 'FR', 'BE' ], dsi_hoje_paises( [ 'FR', 'BE' ], '' ) );
	}

	public function test_superficie_sem_cards_ainda_desenha(): void {
		$html = dsi_hoje_html( dsi_hoje_superficie( 'hoje-2', [ 'abertura' => 'Nada', 'aviso' => '' ], [], [ 'Quero rir' ] ) );
		$this->assertStringContainsString( 'Nada', $html );
		$this->assertStringNotContainsString( '<article', $html );
	}
}
