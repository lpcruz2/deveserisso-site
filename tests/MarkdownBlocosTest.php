<?php
use PHPUnit\Framework\TestCase;

/** Tabelas e categorias da versão Markdown (mu-plugins/dsi-ai-markdown-blocos.php). */
final class MarkdownBlocosTest extends TestCase {

	private static function tabela( string $html ): string {
		$doc = new DOMDocument();
		libxml_use_internal_errors( true );
		$doc->loadHTML( '<?xml encoding="utf-8" ?>' . $html );
		libxml_clear_errors();
		return dsi_agentmd_table_to_markdown(
			$doc->getElementsByTagName( 'table' )->item( 0 ),
			static fn( DOMElement $c ): string => $c->textContent
		);
	}

	public function test_cada_linha_da_tabela_vira_uma_linha(): void {
		$md = self::tabela( '<table><thead><tr><th>Horário</th><th>Programa</th></tr></thead><tbody> <tr><td>06:00</td> <td>Bom Dia São Paulo</td></tr><tr><td>07:30</td><td>Corrida | SP</td></tr></tbody></table>' );
		$this->assertSame(
			"| Horário | Programa |\n| --- | --- |\n| 06:00 | Bom Dia São Paulo |\n| 07:30 | Corrida \\| SP |",
			$md
		);
	}

	public function test_linha_curta_e_completada(): void {
		$this->assertSame( "| a | b |\n| --- | --- |\n| c |  |", self::tabela( '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>' ) );
	}

	public function test_categoria_lista_posts_e_avisa_quando_ha_mais(): void {
		$md = dsi_agentmd_categoria_markdown( [
			'nome'          => 'Filmes',
			'url'           => 'https://exemplo.test/filmes/',
			'descricao'     => '',
			'total'         => 40,
			'subcategorias' => [],
			'posts'         => [ [ 'titulo' => 'Luca [crítica]', 'url' => 'https://exemplo.test/luca.md', 'data' => '2026-12-31', 'resumo' => '' ] ],
		] );
		$this->assertStringContainsString( '- [Luca (crítica)](https://exemplo.test/luca.md) — 2026-12-31', $md );
		$this->assertStringContainsString( 'traz 1 de 40', $md );
		$this->assertStringNotContainsString( '## Subcategorias', $md );
	}
}
