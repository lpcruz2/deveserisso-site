<?php
/**
 * Testes do modulo de engajamento (dsi-magazine/inc/engajamento/): regras puras
 * e repositorio em SQLite em memoria (pulado se pdo_sqlite nao existir).
 */

use PHPUnit\Framework\TestCase;

final class EngajamentoTest extends TestCase {

	// ------------------------------------------------------------- plataforma

	public function test_plataforma_pelo_host(): void {
		$this->assertSame( 'netflix', dsi_eng_plataforma_do_host( 'www.netflix.com' ) );
		$this->assertSame( 'netflix', dsi_eng_plataforma_do_host( 'help.netflix.com' ) );
		$this->assertSame( 'prime', dsi_eng_plataforma_do_host( 'primevideo.com' ) );
		$this->assertSame( 'globoplay', dsi_eng_plataforma_do_host( 'globoplay.globo.com' ) );
		$this->assertSame( 'youtube', dsi_eng_plataforma_do_host( 'youtu.be' ) );
		$this->assertSame( 'amazon', dsi_eng_plataforma_do_host( 'AMZN.to' ) );
	}

	public function test_host_desconhecido_ou_parecido_nao_casa(): void {
		$this->assertSame( '', dsi_eng_plataforma_do_host( 'exemplo.com.br' ) );
		$this->assertSame( '', dsi_eng_plataforma_do_host( '' ) );
		// Sufixo precisa ser dominio inteiro: "fakenetflix.com" nao e a Netflix.
		$this->assertSame( '', dsi_eng_plataforma_do_host( 'fakenetflix.com' ) );
		$this->assertSame( '', dsi_eng_plataforma_do_host( 'netflix.com.golpe.biz' ) );
	}

	// ------------------------------------------------------------------ robo

	public function test_robo_pelo_user_agent(): void {
		$this->assertTrue( dsi_eng_e_robo( '' ) );
		$this->assertTrue( dsi_eng_e_robo( 'Mozilla/5.0 (compatible; Googlebot/2.1)' ) );
		$this->assertTrue( dsi_eng_e_robo( 'python-requests/2.31' ) );
		$this->assertTrue( dsi_eng_e_robo( 'Mozilla/5.0 HeadlessChrome/120' ) );
		$this->assertFalse( dsi_eng_e_robo( 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' ) );
		$this->assertFalse( dsi_eng_e_robo( 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' ) );
	}

	// -------------------------------------------------------------- validacao

	public function test_clique_de_saida_valido(): void {
		$e = dsi_eng_validar_evento( [
			'tipo' => 'clique_saida', 'modulo' => 'curador_logos', 'posicao' => 2,
			'filme' => '  Duro de Matar ', 'host' => 'www.netflix.com',
			'post_id' => 123, 'pagina' => '/duro-de-matar/?utm=x',
		] );
		$this->assertNotNull( $e );
		$this->assertSame( 'clique_saida', $e['tipo'] );
		$this->assertSame( 'netflix', $e['plataforma'] );
		$this->assertSame( 'www.netflix.com', $e['destino'] );
		$this->assertSame( 'Duro de Matar', $e['filme'] );
		$this->assertSame( 2, $e['posicao'] );
		$this->assertSame( 123, $e['post_id'] );
		$this->assertSame( '/duro-de-matar/', $e['pagina'], 'query sai do caminho' );
	}

	public function test_interno_guarda_o_caminho_do_link_e_botao_o_rotulo(): void {
		$e = dsi_eng_validar_evento( [ 'tipo' => 'clique_interno', 'modulo' => 'box_netflix_critica', 'alvo' => '/vikings/?utm=x' ] );
		$this->assertSame( '/vikings/', $e['destino'] );
		$b = dsi_eng_validar_evento( [ 'tipo' => 'acao', 'modulo' => 'avaliacao', 'alvo' => 'Gostei?' ] );
		$this->assertSame( 'Gostei?', $b['destino'] );
		$s = dsi_eng_validar_evento( [ 'tipo' => 'clique_saida', 'host' => 'netflix.com', 'alvo' => '/x/' ] );
		$this->assertSame( 'netflix.com', $s['destino'], 'saida ignora o alvo' );
	}

	public function test_leitura_guarda_a_marca_e_o_intertitulo(): void {
		$m = dsi_eng_validar_evento( [ 'tipo' => 'exibicao', 'modulo' => 'leitura', 'alvo' => '0', 'posicao' => 2 ] );
		$this->assertSame( '0', $m['destino'], 'a marca zero nao pode sumir' );
		$s = dsi_eng_validar_evento( [ 'tipo' => 'exibicao', 'modulo' => 'secao', 'alvo' => 'Onde assistir?', 'posicao' => 3 ] );
		$this->assertSame( 'Onde assistir?', $s['destino'] );
		$this->assertSame( 3, $s['posicao'] );
	}

	public function test_saida_sem_host_e_descartada(): void {
		$this->assertNull( dsi_eng_validar_evento( [ 'tipo' => 'clique_saida', 'filme' => 'X' ] ) );
	}

	public function test_tipo_desconhecido_e_forma_errada_sao_descartados(): void {
		$this->assertNull( dsi_eng_validar_evento( [ 'tipo' => 'hack' ] ) );
		$this->assertNull( dsi_eng_validar_evento( 'texto' ) );
		$this->assertNull( dsi_eng_validar_evento( null ) );
	}

	public function test_entrada_e_higienizada(): void {
		$e = dsi_eng_validar_evento( [
			'tipo'    => 'clique_interno',
			'modulo'  => 'Modulo Ruim!',          // slug invalido vira vazio
			'filme'   => '<b>Filme</b>' . str_repeat( 'a', 300 ),
			'posicao' => 5000,                    // fora da faixa vira nulo
			'pagina'  => 'http://externo.com/x',  // so caminho local
			'host'    => 'evil host/..',          // host invalido vira vazio
		] );
		$this->assertNotNull( $e );
		$this->assertSame( '', $e['modulo'] );
		$this->assertSame( 160, mb_strlen( $e['filme'] ) );
		$this->assertStringStartsWith( 'Filme', $e['filme'] );
		$this->assertNull( $e['posicao'] );
		$this->assertSame( '', $e['pagina'] );
		$this->assertSame( '', $e['destino'] );
	}

	public function test_lote_respeita_o_teto_e_descarta_invalidos(): void {
		$bom    = [ 'tipo' => 'clique_saida', 'host' => 'netflix.com', 'filme' => 'A' ];
		$corpo  = [ 'eventos' => array_merge( [ [ 'tipo' => 'x' ] ], array_fill( 0, 30, $bom ) ) ];
		$lote   = dsi_eng_validar_lote( $corpo, 20 );
		$this->assertLessThanOrEqual( 20, count( $lote ) );
		$this->assertCount( 19, $lote, 'o invalido ocupa uma vaga do teto e sai' );
		$this->assertSame( [], dsi_eng_validar_lote( 'lixo' ) );
		$this->assertSame( [], dsi_eng_validar_lote( [ 'eventos' => 'x' ] ) );
	}

	// ------------------------------------------------------------ repositorio

	private function repo( string &$relogio ): DSI_Eng_Repositorio {
		if ( ! extension_loaded( 'pdo_sqlite' ) ) {
			$this->markTestSkipped( 'pdo_sqlite indisponivel' );
		}
		$repo = new DSI_Eng_Repositorio( new PDO( 'sqlite::memory:' ), 'eng_', function () use ( &$relogio ) {
			return $relogio;
		} );
		$repo->criarEsquema( 'sqlite' );
		return $repo;
	}

	private function saida( string $filme, string $host ): array {
		return dsi_eng_validar_evento( [ 'tipo' => 'clique_saida', 'filme' => $filme, 'host' => $host, 'modulo' => 'teste' ] );
	}

	public function test_esquema_e_idempotente(): void {
		$rel  = '2026-12-06 10:00:00';
		$repo = $this->repo( $rel );
		$repo->criarEsquema( 'sqlite' ); // segunda vez nao pode falhar
		$this->assertSame( 0, $repo->gravar( [], false ) );
	}

	public function test_ranking_de_saidas_ignora_robo_e_agrupa(): void {
		$rel  = '2026-12-06 10:00:00';
		$repo = $this->repo( $rel );
		$repo->gravar( [ $this->saida( 'Garota Exemplar', 'netflix.com' ), $this->saida( 'Garota Exemplar', 'netflix.com' ), $this->saida( 'Parasita', 'globoplay.globo.com' ) ], false );
		$repo->gravar( [ $this->saida( 'Garota Exemplar', 'netflix.com' ), $this->saida( 'Garota Exemplar', 'netflix.com' ) ], true ); // robo
		$rank = $repo->topSaidas( '2026-12-01 00:00:00' );
		$this->assertSame( [ 'filme' => 'Garota Exemplar', 'plataforma' => 'netflix', 'cliques' => 2 ], $rank[0] );
		$this->assertSame( 'Parasita', $rank[1]['filme'] );
		$this->assertCount( 2, $rank );
	}

	public function test_ranking_filtra_plataforma_e_periodo(): void {
		$rel  = '2026-11-01 10:00:00';
		$repo = $this->repo( $rel );
		$repo->gravar( [ $this->saida( 'Antigo', 'netflix.com' ) ], false );
		$rel = '2026-12-05 10:00:00';
		$repo->gravar( [ $this->saida( 'Novo', 'netflix.com' ), $this->saida( 'Outro', 'primevideo.com' ) ], false );
		$rank = $repo->topSaidas( '2026-12-01 00:00:00', 'netflix' );
		$this->assertCount( 1, $rank );
		$this->assertSame( 'Novo', $rank[0]['filme'] );
	}

	public function test_apagar_antes_remove_so_o_antigo(): void {
		$rel  = '2026-08-01 10:00:00';
		$repo = $this->repo( $rel );
		$repo->gravar( [ $this->saida( 'Velho', 'netflix.com' ) ], false );
		$rel = '2026-12-05 10:00:00';
		$repo->gravar( [ $this->saida( 'Recente', 'netflix.com' ) ], false );
		$this->assertSame( 1, $repo->apagarAntes( '2026-09-01 00:00:00' ) );
		$this->assertSame( 'Recente', $repo->topSaidas( '2026-01-01 00:00:00' )[0]['filme'] );
	}
}
