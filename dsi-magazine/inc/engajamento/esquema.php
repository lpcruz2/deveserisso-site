<?php
/**
 * Engajamento -- esquema das tabelas (base propria de cliques, 2026-12-06).
 *
 * Mesmo molde do perfil de gosto: SQL comum, sem dbDelta, dois dialetos
 * (mysql em producao, sqlite nos testes), idempotente. PHP puro: a base pode
 * sair do WordPress sem reescrita.
 *
 * Uma tabela so na fase 1 (registro bruto, so de insercao). O resumo diario e
 * a pontuacao de interesse por filme entram nas fases seguintes.
 */

const DSI_ENG_ESQUEMA_VERSAO = '1.0';

function dsi_eng_esquema_tabelas(): array {
	return [
		// Um evento por linha. Sem IP e sem texto livre da pessoa. "visitante"
		// fica nulo ate a fase de retorno (identificador anonimo no navegador).
		'ev' => [
			'colunas' => [
				'id {id}',
				'ts DATETIME NOT NULL',
				'visitante VARCHAR(32) NULL',
				'sessao VARCHAR(32) NULL',
				'tipo VARCHAR(16) NOT NULL',
				"modulo VARCHAR(40) NOT NULL DEFAULT ''",
				'post_id {big} NULL',
				'tmdb_id {big} NULL',
				"filme VARCHAR(160) NOT NULL DEFAULT ''",
				"plataforma VARCHAR(24) NOT NULL DEFAULT ''",
				"destino VARCHAR(80) NOT NULL DEFAULT ''",
				'posicao SMALLINT NULL',
				"variante VARCHAR(24) NOT NULL DEFAULT ''",
				"pagina VARCHAR(190) NOT NULL DEFAULT ''",
				'bot TINYINT NOT NULL DEFAULT 0',
			],
			'indices' => [
				'quando'  => 'ts',
				'saida'   => 'tipo, plataforma, ts',
				'filme'   => 'filme, ts',
				'modulo'  => 'modulo, ts',
			],
		],
	];
}

/** @return string[] comandos, na ordem, idempotentes */
function dsi_eng_esquema_sql( string $prefixo, string $dialeto = 'mysql' ): array {
	$mysql = $dialeto === 'mysql';
	$troca = [
		'{id}'  => $mysql ? 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT',
		'{big}' => $mysql ? 'BIGINT UNSIGNED' : 'INTEGER',
	];
	$sql = [];
	foreach ( dsi_eng_esquema_tabelas() as $nome => $def ) {
		$tabela  = $prefixo . $nome;
		$colunas = array_map( fn( $c ) => strtr( $c, $troca ), $def['colunas'] );
		if ( $mysql ) {
			foreach ( $def['indices'] as $idx => $cols ) {
				$colunas[] = "KEY {$idx} ({$cols})";
			}
		}
		$sql[] = "CREATE TABLE IF NOT EXISTS {$tabela} (\n\t" . implode( ",\n\t", $colunas ) . "\n)"
			. ( $mysql ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci' : '' );
		if ( ! $mysql ) {
			foreach ( $def['indices'] as $idx => $cols ) {
				$sql[] = "CREATE INDEX IF NOT EXISTS {$tabela}_{$idx} ON {$tabela} ({$cols})";
			}
		}
	}
	return $sql;
}

/** Nomes das tabelas, pra exclusao em testes e migracao. */
function dsi_eng_tabelas( string $prefixo ): array {
	return array_map( fn( $t ) => $prefixo . $t, array_keys( dsi_eng_esquema_tabelas() ) );
}
