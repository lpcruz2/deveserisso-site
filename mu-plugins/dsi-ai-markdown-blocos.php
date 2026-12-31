<?php
/**
 * Plugin Name: DSI — Markdown: tabelas e categorias
 * Description: Funções puras usadas pelo dsi-ai-markdown.php (sem WordPress, testadas em tests/).
 */

defined( 'ABSPATH' ) || defined( 'DSI_AGENTMD_TESTE' ) || exit;

/**
 * <table> em tabela Markdown. A primeira linha vira o cabeçalho.
 *
 * @param callable $conteudo recebe a célula (DOMElement) e devolve o texto em Markdown.
 */
function dsi_agentmd_table_to_markdown( DOMElement $table, callable $conteudo ): string {
	$linhas = [];
	foreach ( $table->getElementsByTagName( 'tr' ) as $tr ) {
		$celulas = [];
		foreach ( $tr->childNodes as $cel ) {
			if ( $cel->nodeType !== XML_ELEMENT_NODE || ! in_array( strtolower( $cel->nodeName ), [ 'td', 'th' ], true ) ) {
				continue;
			}
			$texto     = trim( preg_replace( '/\s+/', ' ', (string) $conteudo( $cel ) ) );
			$celulas[] = str_replace( '|', '\\|', $texto );
		}
		if ( $celulas ) {
			$linhas[] = $celulas;
		}
	}

	if ( ! $linhas ) {
		return '';
	}

	$colunas = max( array_map( 'count', $linhas ) );
	$saida   = [];
	foreach ( $linhas as $i => $celulas ) {
		$saida[] = '| ' . implode( ' | ', array_pad( $celulas, $colunas, '' ) ) . ' |';
		if ( $i === 0 ) {
			$saida[] = '|' . str_repeat( ' --- |', $colunas );
		}
	}

	return implode( "\n", $saida );
}

/**
 * Markdown de uma página de categoria.
 *
 * @param array $cat ['nome','url','descricao','total',
 *                    'subcategorias' => [['nome','url'], ...],
 *                    'posts'         => [['titulo','url','data','resumo'], ...]]
 */
function dsi_agentmd_categoria_markdown( array $cat ): string {
	$yaml = static fn( string $t ): string => '"' . str_replace( [ '\\', '"' ], [ '\\\\', '\\"' ], $t ) . '"';

	$md  = "---\n";
	$md .= 'title: ' . $yaml( $cat['nome'] ) . "\n";
	$md .= 'url: ' . $cat['url'] . "\n";
	$md .= "---\n\n";
	$md .= '# ' . $cat['nome'] . "\n\n";

	if ( $cat['descricao'] !== '' ) {
		$md .= $cat['descricao'] . "\n\n";
	}

	if ( $cat['subcategorias'] ) {
		$md .= "## Subcategorias\n\n";
		foreach ( $cat['subcategorias'] as $sub ) {
			$md .= '- [' . $sub['nome'] . '](' . $sub['url'] . ")\n";
		}
		$md .= "\n";
	}

	$md .= "## Publicações mais recentes\n\n";
	foreach ( $cat['posts'] as $p ) {
		$md .= '- [' . str_replace( [ '[', ']' ], [ '(', ')' ], $p['titulo'] ) . '](' . $p['url'] . ') — ' . $p['data'];
		if ( $p['resumo'] !== '' ) {
			$md .= ': ' . $p['resumo'];
		}
		$md .= "\n";
	}

	$mostrados = count( $cat['posts'] );
	if ( $cat['total'] > $mostrados ) {
		$md .= "\nEsta lista traz " . $mostrados . ' de ' . $cat['total'] . ' publicações. As demais estão em ' . $cat['url'] . "page/2/\n";
	}

	return $md;
}
