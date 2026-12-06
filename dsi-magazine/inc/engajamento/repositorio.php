<?php
/**
 * Engajamento -- acesso a dados (2026-12-06). So PDO, sem $wpdb (mesmo molde do
 * perfil de gosto). Datas em UTC, 'Y-m-d H:i:s'.
 */

require_once __DIR__ . '/regras.php';
require_once __DIR__ . '/esquema.php';

final class DSI_Eng_Repositorio {

	private PDO $db;
	private string $p;
	/** @var callable():string */
	private $relogio;

	public function __construct( PDO $db, string $prefixo, ?callable $relogio = null ) {
		$db->setAttribute( PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION );
		$db->setAttribute( PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC );
		$this->db      = $db;
		$this->p       = $prefixo;
		$this->relogio = $relogio ?? fn() => gmdate( 'Y-m-d H:i:s' );
	}

	private function agora(): string {
		return ( $this->relogio )();
	}

	private function todos( string $sql, array $args = [] ): array {
		$st = $this->db->prepare( $sql );
		$st->execute( $args );
		return $st->fetchAll();
	}

	public function criarEsquema( string $dialeto ): void {
		foreach ( dsi_eng_esquema_sql( $this->p, $dialeto ) as $sql ) {
			$this->db->exec( $sql );
		}
	}

	/**
	 * Grava os eventos ja validados (dsi_eng_validar_lote). Uma transacao por
	 * chamada. Devolve quantos entraram.
	 *
	 * @param array<int,array<string,mixed>> $eventos
	 */
	public function gravar( array $eventos, bool $bot ): int {
		if ( ! $eventos ) {
			return 0;
		}
		$sql = "INSERT INTO {$this->p}ev
			(ts, visitante, sessao, tipo, modulo, post_id, tmdb_id, filme, plataforma, destino, posicao, variante, pagina, bot)
			VALUES (:ts, :visitante, :sessao, :tipo, :modulo, :post_id, :tmdb_id, :filme, :plataforma, :destino, :posicao, :variante, :pagina, :bot)";
		$ts = $this->agora();
		$this->db->beginTransaction();
		try {
			$st = $this->db->prepare( $sql );
			foreach ( $eventos as $e ) {
				$st->execute( [
					':ts'         => $ts,
					':visitante'  => $e['visitante'],
					':sessao'     => $e['sessao'],
					':tipo'       => $e['tipo'],
					':modulo'     => $e['modulo'],
					':post_id'    => $e['post_id'],
					':tmdb_id'    => $e['tmdb_id'],
					':filme'      => $e['filme'],
					':plataforma' => $e['plataforma'],
					':destino'    => $e['destino'],
					':posicao'    => $e['posicao'],
					':variante'   => $e['variante'],
					':pagina'     => $e['pagina'],
					':bot'        => $bot ? 1 : 0,
				] );
			}
			$this->db->commit();
		} catch ( Throwable $ex ) {
			$this->db->rollBack();
			throw $ex;
		}
		return count( $eventos );
	}

	/**
	 * Filmes mais clicados pra assistir (cliques de saida, sem robo), com a
	 * plataforma que mais atraiu. $plataforma '' = todas.
	 *
	 * @return array<int,array{filme:string,plataforma:string,cliques:int}>
	 */
	public function topSaidas( string $desde, string $plataforma = '', int $limite = 20 ): array {
		$args = [ ':desde' => $desde ];
		$and  = '';
		if ( $plataforma !== '' ) {
			$and             = ' AND plataforma = :plat';
			$args[':plat'] = $plataforma;
		}
		$limite = max( 1, min( 200, $limite ) );
		$sql    = "SELECT filme, plataforma, COUNT(*) AS cliques
			FROM {$this->p}ev
			WHERE tipo = 'clique_saida' AND bot = 0 AND filme <> '' AND ts >= :desde{$and}
			GROUP BY filme, plataforma
			ORDER BY cliques DESC, filme ASC
			LIMIT {$limite}";
		return array_map(
			fn( $l ) => [ 'filme' => $l['filme'], 'plataforma' => $l['plataforma'], 'cliques' => (int) $l['cliques'] ],
			$this->todos( $sql, $args )
		);
	}

	/**
	 * Cliques por modulo e plataforma (sem robo). Base do relatorio de modulos;
	 * exibicoes entram na fase 2.
	 *
	 * @return array<int,array{modulo:string,tipo:string,eventos:int}>
	 */
	public function porModulo( string $desde ): array {
		$sql = "SELECT modulo, tipo, COUNT(*) AS eventos
			FROM {$this->p}ev
			WHERE bot = 0 AND ts >= :desde
			GROUP BY modulo, tipo
			ORDER BY eventos DESC";
		return array_map(
			fn( $l ) => [ 'modulo' => $l['modulo'], 'tipo' => $l['tipo'], 'eventos' => (int) $l['eventos'] ],
			$this->todos( $sql, [ ':desde' => $desde ] )
		);
	}

	/** Apaga o registro bruto anterior a $antes. Devolve quantas linhas. */
	public function apagarAntes( string $antes ): int {
		$st = $this->db->prepare( "DELETE FROM {$this->p}ev WHERE ts < :antes" );
		$st->execute( [ ':antes' => $antes ] );
		return $st->rowCount();
	}
}
