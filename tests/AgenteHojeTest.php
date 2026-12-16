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

	public function test_plataforma_vira_filtro_so_com_criticas_suficientes(): void {
		$netflix = [ 'pl' => [ 'netflix' ] ];
		$i = self::indice( [ self::linha( 1, $netflix ), self::linha( 2, $netflix ), self::linha( 3, $netflix ), self::linha( 4 ) ] );
		$c = dsi_hoje_criterios( [ 'plataformas' => [ 'Netflix' ] ] );
		$r = dsi_hoje_escolher( $i, $c );
		$this->assertNotContains( 4, self::ids( $r ) );
		$this->assertSame( [], $r['afrouxou'] );
		$r = dsi_hoje_escolher( array_slice( $i, 1, null, true ), $c );
		$this->assertSame( [ 'plataformas' ], $r['afrouxou'] );
		$this->assertSame( 4, array_slice( self::ids( $r ), -1 )[0] );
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
		$r = dsi_hoje_interpretar_curadoria( [ 'abertura' => 'Veja em https://x.com', 'escolhas' => [ [ 'n' => 2, 'motivo' => 'Bom' ], [ 'n' => 2 ], [ 'n' => 40 ], [ 'n' => 'x' ] ], 'refinos' => [ 'Só séries', 'Só séries', 5 ] ], 4 );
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
	}

	public function test_superficie_sem_cards_ainda_desenha(): void {
		$html = dsi_hoje_html( dsi_hoje_superficie( 'hoje-2', [ 'abertura' => 'Nada', 'aviso' => '' ], [], [ 'Quero rir' ] ) );
		$this->assertStringContainsString( 'Nada', $html );
		$this->assertStringNotContainsString( '<article', $html );
	}
}
