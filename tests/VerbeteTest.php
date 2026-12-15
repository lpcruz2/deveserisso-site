<?php
/**
 * Bloco do verbete (dsi-magazine/inc/verbete.php), 2026-12-15.
 */

use PHPUnit\Framework\TestCase;

final class VerbeteTest extends TestCase {

	private function cru( array $troca = [] ): array {
		return array_merge( [
			'veredito'        => 'Vale pela tensão.',
			'discordancia'    => '',
			'tom'             => [ 'Eletrizante', 'Tenso' ],
			'ocasiao'         => [ 'Com amigos' ],
			'para_quem_e'     => 'Quem gosta de ação.',
			'para_quem_nao_e' => 'Quem prefere calma.',
			'onde_assistir'   => [ 'assinatura' => [ 'Disney+' ], 'aluguel_ou_compra' => [], 'conferido_em' => '2026-12-15' ],
			'classificacao'   => '12',
			'parecidos'       => [ [ 'id' => 7, 'titulo' => 'Incontrolável', 'motivo' => 'troca o ônibus por um trem.' ] ],
		], $troca );
	}

	/** Normaliza e preenche os enderecos, como dsi_verbete_do_post() faz no site. */
	private function verbete( array $troca = [] ): ?array {
		$v = dsi_verbete_normalizar( $this->cru( $troca ) );
		if ( $v !== null ) {
			foreach ( $v['parecidos'] as $i => $p ) {
				$v['parecidos'][ $i ]['url'] = 'https://exemplo.test/' . $p['id'] . '/';
			}
		}
		return $v;
	}

	public function test_post_sem_verbete_nao_gera_nada(): void {
		foreach ( [ '', false, null, [], 'texto', [ 'tom' => [ 'Leve' ] ] ] as $cru ) {
			$this->assertNull( dsi_verbete_normalizar( $cru ) );
		}
		$this->assertSame( '', dsi_verbete_html( null ) );
		$this->assertSame( '', dsi_verbete_markdown( null ) );
	}

	public function test_valor_fora_do_vocabulario_nao_vai_ao_ar(): void {
		$v = $this->verbete( [ 'tom' => [ 'Engraçado', 'Leve' ], 'ocasiao' => [ 'No trem', 'Sozinho' ], 'classificacao' => '13' ] );
		$this->assertSame( [ 'Leve' ], $v['tom'] );
		$this->assertSame( [ 'Sozinho' ], $v['ocasiao'] );
		$this->assertSame( '', $v['classificacao'] );
		$this->assertNull( $this->verbete( [ 'tom' => [ 'Engraçado' ] ] ) );
	}

	public function test_classificacao_livre_e_por_idade(): void {
		$this->assertSame( '12 anos', $this->verbete()['classificacao'] );
		$this->assertSame( 'Livre', $this->verbete( [ 'classificacao' => 'L' ] )['classificacao'] );
	}

	public function test_html_traz_os_campos_e_nao_cria_titulo_de_secao(): void {
		$html = dsi_verbete_html( $this->verbete() );
		foreach ( [ 'Vale pela tensão.', '<li>Eletrizante</li>', '<li>Com amigos</li>', '<b>Na assinatura:</b> Disney+.', 'Conferido em 15/12/2026', '12 anos', 'href="https://exemplo.test/7/"', 'data-eng-modulo="verbete"' ] as $trecho ) {
			$this->assertStringContainsString( $trecho, $html );
		}
		$this->assertStringNotContainsString( 'Aluguel ou compra', $html );
		$this->assertDoesNotMatchRegularExpression( '/<h[1-6]/', $html ); // single.php conta os <h2>
	}

	public function test_html_escapa_o_texto(): void {
		$html = dsi_verbete_html( $this->verbete( [ 'veredito' => 'A <script>x</script> & "B"' ] ) );
		$this->assertStringNotContainsString( '<script>', $html );
		$this->assertStringContainsString( '&lt;script&gt;', $html );
	}

	public function test_onde_assistir_sem_data_some_e_sem_servico_avisa(): void {
		$sem_data = [ 'assinatura' => [ 'Netflix' ], 'aluguel_ou_compra' => [], 'conferido_em' => '2026-02-31' ];
		$this->assertStringNotContainsString( 'Onde assistir', dsi_verbete_html( $this->verbete( [ 'onde_assistir' => $sem_data ] ) ) );

		$vazio = [ 'assinatura' => [], 'aluguel_ou_compra' => [], 'conferido_em' => '2026-12-15' ];
		$this->assertStringContainsString( 'Não encontramos em nenhum serviço no Brasil.', dsi_verbete_html( $this->verbete( [ 'onde_assistir' => $vazio ] ) ) );
	}

	public function test_markdown_usa_rotulos_fixos(): void {
		$md = dsi_verbete_markdown( $this->verbete() );
		$this->assertStringContainsString( "- **Veredito:** Vale pela tensão.\n", $md );
		$this->assertStringContainsString( "- **Tom:** Eletrizante, Tenso\n", $md );
		$this->assertStringContainsString( '- **Onde assistir:** Na assinatura: Disney+. Conferido em 15/12/2026', $md );
		$this->assertStringContainsString( "- [Incontrolável](https://exemplo.test/7/): troca o ônibus por um trem\n", $md );
	}
}
